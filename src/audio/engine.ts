import { SAMPLE_RATE, type ModeId } from '../modem/params.ts'
import type { ReceiverEvent } from '../modem/receive.ts'
import { room } from '../modem/room.ts'
import { modulate } from '../modem/transmit.ts'

/** Phone speakers often swallow the first moments of playback after a silence. */
const LEAD_IN = 0.2
/** Keep ignoring the microphone this long after we stop playing. */
const RING_OUT = 0.25

/** Owns the microphone, the speaker and the decoding worker. */
export class AudioEngine {
  onEvent: (event: ReceiverEvent) => void = () => {}
  onMicLost: () => void = () => {}
  /** What the bars draw: everything heard, and everything played. */
  analyser: AnalyserNode | null = null
  micSettings: MediaTrackSettings | null = null
  private context: AudioContext | null = null
  private opening: Promise<AudioContext> | null = null
  private tap: AudioWorkletNode | null = null
  private worker: Worker | null = null
  private mic: { stream: MediaStream; source: MediaStreamAudioSourceNode } | null = null
  private playing: AudioBufferSourceNode | null = null
  private deafUntil = 0

  get sampleRate(): number | undefined {
    return this.context?.sampleRate
  }

  private open(): Promise<AudioContext> {
    this.opening ??= this.build().catch((error) => {
      this.opening = null
      throw error
    })
    return this.opening.then(async (context) => {
      if (context.state !== 'running') await context.resume()
      return context
    })
  }

  private async build(): Promise<AudioContext> {
    const context = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: 'playback' })
    await context.audioWorklet.addModule('/tap.js')
    this.worker = new Worker(new URL('./receiver.worker.ts', import.meta.url), { type: 'module' })
    this.worker.onmessage = (e: MessageEvent<ReceiverEvent>) => this.onEvent(e.data)
    this.tap = new AudioWorkletNode(context, 'tap', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' })
    this.tap.port.onmessage = (e: MessageEvent<Float32Array>) => {
      if (context.currentTime >= this.deafUntil) this.worker?.postMessage(e.data, [e.data.buffer])
    }
    this.analyser = context.createAnalyser()
    this.analyser.fftSize = 2048
    this.analyser.smoothingTimeConstant = 0.55
    // The tap outputs silence; connecting it keeps the browser running it.
    this.tap.connect(context.destination)
    this.context = context
    return context
  }

  async listen(): Promise<void> {
    if (this.mic) return
    if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('No microphone access', 'NotSupportedError')
    const context = await this.open()
    // Voice processing would "clean up" our signal until nothing is left of it.
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
    })
    const track = stream.getAudioTracks()[0]
    track.onended = () => {
      this.stopListening()
      this.onMicLost()
    }
    this.micSettings = track.getSettings()
    const source = context.createMediaStreamSource(stream)
    source.connect(this.tap!)
    source.connect(this.analyser!)
    this.mic = { stream, source }
  }

  stopListening(): void {
    this.mic?.source.disconnect()
    this.mic?.stream.getTracks().forEach((track) => { track.onended = null; track.stop() })
    this.mic = null
  }

  /** Unlocks audio. Call it straight from a tap, before any slow work. */
  async prepare(): Promise<void> {
    await this.open()
  }

  /** Plays a message out loud. Resolves when the sound has finished. */
  async send(payload: Uint8Array, type: number, mode: ModeId, onStart: (seconds: number) => void): Promise<void> {
    const context = await this.open()
    const wave = modulate(payload, mode, type)
    const padded = new Float32Array(wave.length + Math.round(LEAD_IN * SAMPLE_RATE))
    padded.set(wave, padded.length - wave.length)
    this.deafUntil = Infinity
    try {
      await this.play(context, padded, [context.destination, this.analyser!], onStart)
    } finally {
      this.deafUntil = context.currentTime + RING_OUT
    }
  }

  /** Runs a message through an imaginary room into our own receiver, in silence. */
  async simulate(payload: Uint8Array, type: number, mode: ModeId, onStart: (seconds: number) => void): Promise<void> {
    const context = await this.open()
    const heard = room(modulate(payload, mode, type), {
      phone: true, rt60: 0.35, echoDb: -8, driftPpm: 40, snrDb: 18, before: 4800, after: 14400, seed: Date.now() & 0xffff,
    })
    await this.play(context, heard, [this.tap!, this.analyser!], onStart)
  }

  stopPlaying(): void {
    this.playing?.stop()
  }

  /** Browsers pause audio in the background; pick up again on return. */
  wake(): void {
    if (this.context && this.context.state !== 'running') void this.context.resume()
  }

  private play(context: AudioContext, wave: Float32Array, to: AudioNode[], onStart: (seconds: number) => void): Promise<void> {
    const buffer = context.createBuffer(1, wave.length, SAMPLE_RATE)
    buffer.getChannelData(0).set(wave)
    const source = context.createBufferSource()
    source.buffer = buffer
    to.forEach((node) => source.connect(node))
    this.playing = source
    return new Promise((resolve) => {
      source.onended = () => {
        source.disconnect()
        this.playing = null
        resolve()
      }
      source.start()
      onStart(buffer.duration)
    })
  }
}
