import { useCallback, useEffect, useRef, useState } from 'react'
import { AudioEngine } from './audio/engine.ts'
import { seal, tidyPassword, unseal } from './crypto.ts'
import { LOCKED_TEXT, TEXT } from './modem/frame.ts'
import type { ModeId } from './modem/params.ts'
import type { Reception, ReceiverEvent } from './modem/receive.ts'

export interface Message extends Reception {
  id: number
  /** null while the message is still locked. */
  text: string | null
  /** Encrypted bytes, for messages that were sent with a password. */
  sealed: Uint8Array | null
  at: Date
}

const decodeText = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

export type Listening = 'off' | 'starting' | 'on'
export interface Incoming { done: number; total: number; length: number; mode: ModeId }
export interface Outgoing { text: string; seconds: number; simulated: boolean }

const MIC_PROBLEMS: Record<string, string> = {
  NotAllowedError: 'Airwave needs the microphone to hear messages. Allow it in your browser’s site settings, then try again.',
  NotFoundError: 'No microphone found on this device. You can still send.',
  NotReadableError: 'Another app is using the microphone. Close it, then try again.',
  NotSupportedError: 'This page can’t reach the microphone. Open it over https in Chrome.',
}

export function useAirwave() {
  const engineRef = useRef<AudioEngine | null>(null)
  engineRef.current ??= new AudioEngine()
  const engine = engineRef.current
  const [listening, setListening] = useState<Listening>('off')
  const [incoming, setIncoming] = useState<Incoming | null>(null)
  const [outgoing, setOutgoing] = useState<Outgoing | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [locking, setLocking] = useState(false)
  const [password, setPasswordState] = useState('')
  /** The same password, readable from the audio callbacks. Kept in memory only. */
  const secret = useRef('')
  const [problem, setProblem] = useState<string | null>(null)
  const points = useRef<Float32Array>(new Float32Array(0))
  const log = useRef<string[]>([])
  const nextId = useRef(1)

  const setPassword = useCallback((value: string) => {
    secret.current = value
    setPasswordState(value)
  }, [])

  useEffect(() => {
    const receive = async (event: Extract<ReceiverEvent, { type: 'message' }>) => {
      const at = new Date()
      const sealed = event.content === LOCKED_TEXT ? event.payload : null
      const plain = sealed ? await unseal(sealed, secret.current).catch(() => null) : event.payload
      setIncoming(null)
      setMessages((all) => [{ ...event, id: nextId.current++, text: plain && decodeText(plain), sealed, at }, ...all])
      navigator.vibrate?.(60)
    }
    const note = (line: string) => {
      log.current = [...log.current.slice(-39), `${new Date().toISOString().slice(11, 23)} ${line}`]
    }
    const facts = (e: Reception) =>
      `${e.mode} snr=${e.snrDb.toFixed(1)}dB drift=${e.driftPpm.toFixed(0)}ppm repaired=${e.repaired}/${e.codedBits}`
    engine.onEvent = (event: ReceiverEvent) => {
      switch (event.type) {
        case 'detected':
          note(`chirp ${event.mode} score=${event.score.toFixed(2)}`)
          break
        case 'incoming':
          note(`header ${event.mode} ${event.length} bytes`)
          setProblem(null)
          setIncoming({ done: 0, total: 1, length: event.length, mode: event.mode })
          break
        case 'progress':
          points.current = event.points
          setIncoming((now) => now && { ...now, done: event.done, total: event.total })
          break
        case 'message':
          note(`message type=${event.content} ${facts(event)}`)
          if (event.content !== TEXT && event.content !== LOCKED_TEXT) {
            setIncoming(null)
            setProblem('That message needs a newer Airwave. Connect to the internet once and reload to update.')
          } else void receive(event)
          break
        case 'failed':
          note(`failed ${event.reason} ${facts(event)}`)
          setIncoming(null)
          setProblem(event.reason === 'lost'
            ? 'The sound stopped before the message ended. Ask them to send it again.'
            : 'A message arrived too damaged to read. Move the phones closer, or send it again with Far.')
          break
        case 'rejected':
          note('header unreadable')
      }
    }
    engine.onMicLost = () => {
      setListening('off')
      setIncoming(null)
      setProblem('The microphone was disconnected. Start listening again when it’s back.')
    }
    const wake = () => { if (document.visibilityState === 'visible') engine.wake() }
    document.addEventListener('visibilitychange', wake)
    return () => document.removeEventListener('visibilitychange', wake)
  }, [engine])

  // Keep the screen on while listening: a locked phone hears nothing.
  useEffect(() => {
    if (listening !== 'on' || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null
    let over = false
    const hold = async () => {
      if (document.visibilityState !== 'visible') return
      try {
        lock = await navigator.wakeLock.request('screen')
        if (over) await lock.release()
      } catch { /* low battery can refuse this; listening still works */ }
    }
    void hold()
    document.addEventListener('visibilitychange', hold)
    return () => {
      over = true
      document.removeEventListener('visibilitychange', hold)
      void lock?.release()
    }
  }, [listening])

  const listen = useCallback(async () => {
    setProblem(null)
    setListening('starting')
    try {
      await engine.listen()
      setListening('on')
    } catch (error) {
      setListening('off')
      setProblem(MIC_PROBLEMS[(error as Error).name] ?? `The microphone didn’t start: ${(error as Error).message}`)
    }
  }, [engine])

  const stop = useCallback(() => {
    engine.stopListening()
    setListening('off')
    setIncoming(null)
  }, [engine])

  const send = useCallback(async (text: string, mode: ModeId, simulated: boolean) => {
    setProblem(null)
    const plain = new TextEncoder().encode(text)
    const locked = tidyPassword(secret.current) !== ''
    const begin = (seconds: number) => setOutgoing({ text, seconds, simulated })
    try {
      const ready = engine.prepare()
      if (locked) setLocking(true)
      const [payload] = await Promise.all([locked ? seal(plain, secret.current) : plain, ready])
      setLocking(false)
      const type = locked ? LOCKED_TEXT : TEXT
      await (simulated ? engine.simulate(payload, type, mode, begin) : engine.send(payload, type, mode, begin))
    } catch (error) {
      setProblem(`The sound didn’t play: ${(error as Error).message}`)
    } finally {
      setLocking(false)
      setOutgoing(null)
    }
  }, [engine])

  /** Tries a password on a locked message. Resolves false when it doesn't fit. */
  const unlock = useCallback(async (message: Message, attempt: string) => {
    const plain = message.sealed && await unseal(message.sealed, attempt)
    if (!plain) return false
    setMessages((all) => all.map((m) => (m.id === message.id ? { ...m, text: decodeText(plain) } : m)))
    // Replies should be locked too, unless another password is already in use.
    if (!tidyPassword(secret.current)) setPassword(attempt)
    return true
  }, [setPassword])

  const report = useCallback(() => JSON.stringify({
    browser: navigator.userAgent, sampleRate: engine.sampleRate, microphone: engine.micSettings, log: log.current,
  }, null, 2), [engine])

  return {
    engine, listening, incoming, outgoing, locking, messages, problem, points, password, setPassword,
    listen, stop, send, unlock, report,
    cancel: () => engine.stopPlaying(),
  }
}
