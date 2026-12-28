import { describe, expect, it } from 'vitest'
import { crc32, decode, encode } from '../src/modem/coding.ts'
import { FFT } from '../src/modem/fft.ts'
import type { ModeId } from '../src/modem/params.ts'
import { Receiver, type ReceiverEvent } from '../src/modem/receive.ts'
import { rng } from '../src/modem/rng.ts'
import { room, type RoomOptions } from '../src/modem/room.ts'
import { airTime, modulate } from '../src/modem/transmit.ts'

const bytes = (s: string) => new TextEncoder().encode(s)
const text = (b: Uint8Array) => new TextDecoder().decode(b)

function listen(audio: Float32Array, chunk = 2048): ReceiverEvent[] {
  const events: ReceiverEvent[] = []
  const rx = new Receiver((e) => events.push(e))
  for (let i = 0; i < audio.length; i += chunk) rx.push(audio.subarray(i, i + chunk))
  return events
}
const messages = (events: ReceiverEvent[]) => events.flatMap((e) => (e.type === 'message' ? [text(e.payload)] : []))
const send = (s: string, mode: ModeId, options: RoomOptions = {}) => messages(listen(room(modulate(bytes(s), mode), options)))

describe('building blocks', () => {
  it('FFT matches a direct DFT', () => {
    const next = rng(3)
    const re = Float64Array.from({ length: 32 }, () => next() - 0.5)
    const im = Float64Array.from({ length: 32 }, () => next() - 0.5)
    const [a, b] = [re.slice(), im.slice()]
    new FFT(32).forward(a, b)
    for (let k = 0; k < 32; k++) {
      let sr = 0
      let si = 0
      for (let n = 0; n < 32; n++) {
        const p = (-2 * Math.PI * k * n) / 32
        sr += re[n] * Math.cos(p) - im[n] * Math.sin(p)
        si += re[n] * Math.sin(p) + im[n] * Math.cos(p)
      }
      expect(a[k]).toBeCloseTo(sr, 9)
      expect(b[k]).toBeCloseTo(si, 9)
    }
  })

  it('CRC-32 matches the standard check value', () => {
    expect(crc32(bytes('123456789'))).toBe(0xcbf43926)
  })

  it('Viterbi repairs scattered bit errors', () => {
    const data = bytes('error correction at work')
    const soft = Float64Array.from(encode(data), (b) => (b ? -1 : 1))
    for (let i = 5; i < soft.length; i += 17) soft[i] *= -1
    expect(text(decode(soft, data.length))).toBe(text(data))
  })
})

describe.each(['fast', 'steady', 'robust'] as ModeId[])('%s mode', (mode) => {
  it.each(['a', 'hello', 'Rendez-vous à 21h, près du café', 'مرحبا كيف حالك', '🌊📱🔊'])('carries %s', (s) => {
    expect(send(s, mode)).toEqual([s])
  })

  it('survives a phone speaker, echoes and clock drift', () => {
    for (const driftPpm of [-150, 150]) {
      expect(send('echo echo echo', mode, { phone: true, rt60: 0.4, echoDb: -4, driftPpm, snrDb: 18 })).toEqual(['echo echo echo'])
    }
  })

  it('carries a long message while the clocks drift', () => {
    const long = 'All work and no play makes Jack a dull boy. '.repeat({ fast: 40, steady: 14, robust: 6 }[mode])
    expect(send(long, mode, { phone: true, rt60: 0.3, echoDb: -6, driftPpm: 120, snrDb: 20 })).toEqual([long])
  })

  it('accepts audio in awkward chunk sizes', () => {
    const audio = room(modulate(bytes('chunky'), mode))
    for (const size of [128, 997, 100000]) expect(messages(listen(audio, size))).toEqual(['chunky'])
  })

  it('hears two messages back to back', () => {
    const a = modulate(bytes('first'), mode)
    const b = modulate(bytes('second'), mode)
    const both = new Float32Array(a.length + 2400 + b.length)
    both.set(a)
    both.set(b, a.length + 2400)
    expect(messages(listen(room(both, { rt60: 0.3, echoDb: -8 })))).toEqual(['first', 'second'])
  })

  it('reports the air time it actually uses', () => {
    expect(modulate(new Uint8Array(77), mode).length / 48000).toBeCloseTo(airTime(77, mode), 2)
  })
})

describe('trouble', () => {
  it('steady mode copes with an echoing living room', () => {
    expect(send('good evening', 'steady', { snrDb: 12, phone: true, rt60: 0.5, echoDb: 0, driftPpm: 60 })).toEqual(['good evening'])
  })

  it('robust mode reads a message with the noise as loud as the signal', () => {
    expect(send('still here', 'robust', { snrDb: 0, phone: true, rt60: 0.4, echoDb: -4, driftPpm: 40 })).toEqual(['still here'])
  })

  it('measures the clock difference between two phones', () => {
    const long = modulate(bytes('z'.repeat(400)), 'steady')
    for (const driftPpm of [-80, 80]) {
      const heard = listen(room(long, { driftPpm })).find((e) => e.type === 'message')
      expect(heard && Math.abs(heard.driftPpm + driftPpm)).toBeLessThan(10)
    }
  })

  it('never invents a message out of noise or voices', () => {
    for (const noise of ['white', 'voices'] as const) {
      const silence = new Float32Array(48000 * 20)
      silence[0] = 1e-3
      expect(messages(listen(room(silence, { noise, snrDb: -40 })))).toEqual([])
    }
  })

  it('rebuilds a message with 0.2 s cut out of the middle', () => {
    const audio = room(modulate(bytes('x'.repeat(200)), 'fast'))
    audio.fill(0, 40000, 49600)
    expect(messages(listen(audio))).toEqual(['x'.repeat(200)])
  })

  it('never shows a damaged message', () => {
    const audio = room(modulate(bytes('x'.repeat(200)), 'fast'))
    audio.fill(0, 26000, audio.length - 12000)
    const events = listen(audio)
    expect(messages(events)).toEqual([])
    expect(events.some((e) => e.type === 'failed')).toBe(true)
  })

  it('gives up when the sender stops, then hears the next message', () => {
    const cut = modulate(bytes('y'.repeat(1500)), 'fast').slice(0, 60000)
    const next = modulate(bytes('fresh start'), 'fast')
    const audio = new Float32Array(cut.length + 200000 + next.length)
    audio.set(cut)
    audio.set(next, cut.length + 200000)
    const events = listen(room(audio, { snrDb: 25 }))
    expect(events.some((e) => e.type === 'failed' && e.reason === 'lost')).toBe(true)
    expect(messages(events)).toEqual(['fresh start'])
  })
})
