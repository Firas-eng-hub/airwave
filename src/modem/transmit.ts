import { encode } from './coding.ts'
import { FFT } from './fft.ts'
import { TEXT, buildHeader, headerSymbols, payloadSchedule, payloadSymbols, sealPayload } from './frame.ts'
import {
  CARRIERS, CHIRP_GAP, CHIRP_LENGTH, FFT_SIZE, FIRST_BIN, MAX_PAYLOAD, MODES, PEAK, SAMPLE_RATE,
  layout, type Mode, type ModeId,
} from './params.ts'
import { QUARTER_IM, QUARTER_RE, TRAINING_IM, TRAINING_RE, chirp, interleaver, rotation } from './symbols.ts'

const fft = new FFT(FFT_SIZE)
/** Neighbouring symbols cross-fade over this many samples, which avoids clicks. */
const TAPER = 32

function symbolCount(mode: Mode, length: number): number {
  return mode.trainings + headerSymbols(mode) + payloadSchedule(mode, payloadSymbols(mode, length)).length
}

/** Air time in seconds for a payload of `length` bytes. */
export function airTime(length: number, id: ModeId): number {
  const mode = MODES[id]
  return (CHIRP_LENGTH + CHIRP_GAP + symbolCount(mode, length) * layout(mode).symbolLength) / SAMPLE_RATE
}

/** Turns carrier values into one symbol of sound: prefix, body, and a short tail to fade. */
function synthesize(re: Float64Array, im: Float64Array, mode: Mode): Float64Array {
  const a = new Float64Array(FFT_SIZE)
  const b = new Float64Array(FFT_SIZE)
  for (let c = 0; c < CARRIERS; c++) {
    a[FIRST_BIN + c] = re[c]
    b[FIRST_BIN + c] = im[c]
  }
  fft.inverse(a, b)
  const gain = 1 / Math.sqrt(CARRIERS / 2)
  const out = new Float64Array(mode.prefix + FFT_SIZE + TAPER)
  for (let n = 0; n < out.length; n++) {
    const x = a[(n - mode.prefix + FFT_SIZE * 2) % FFT_SIZE] * gain
    out[n] = (Math.max(-mode.clip, Math.min(mode.clip, x)) * PEAK) / mode.clip
  }
  return out
}

/** Spreads coded bits over as many data symbols as `symbols` allows. */
function mapBits(coded: Uint8Array, symbols: number, mode: Mode, bits: 1 | 2, spread: number, firstIndex: number) {
  const { data, pilots } = layout(mode)
  const group = data.length / spread
  const perSymbol = group * bits
  const order = interleaver(symbols * perSymbol)
  const amp = 1 / Math.sqrt(bits)
  const out: { re: Float64Array; im: Float64Array }[] = []
  for (let s = 0; s < symbols; s++) {
    const re = new Float64Array(CARRIERS)
    const im = new Float64Array(CARRIERS)
    const turn = rotation(firstIndex + s)
    for (const c of pilots) {
      re[c] = QUARTER_RE[turn[c]]
      im[c] = QUARTER_IM[turn[c]]
    }
    for (let i = 0; i < data.length; i++) {
      const slot = s * perSymbol + (i % group) * bits
      const x = coded[order[slot] % coded.length] ? -amp : amp
      const y = bits === 2 ? (coded[order[slot + 1] % coded.length] ? -amp : amp) : 0
      const c = data[i]
      const qr = QUARTER_RE[turn[c]]
      const qi = QUARTER_IM[turn[c]]
      re[c] = x * qr - y * qi
      im[c] = x * qi + y * qr
    }
    out.push({ re, im })
  }
  return out
}

/** Encodes a payload as a complete burst of audio samples at 48 kHz. */
export function modulate(payload: Uint8Array, id: ModeId, type = TEXT): Float32Array {
  if (payload.length < 1 || payload.length > MAX_PAYLOAD) throw new Error(`Payload must be 1 to ${MAX_PAYLOAD} bytes`)
  const mode = MODES[id]
  const { symbolLength } = layout(mode)
  const training = synthesize(TRAINING_RE, TRAINING_IM, mode)
  const headerCount = headerSymbols(mode)
  const header = mapBits(encode(buildHeader(payload.length, id === 'steady', type)), headerCount, mode, 1, mode.headerSpread, 0)
  const bodyCount = payloadSymbols(mode, payload.length)
  const body = mapBits(encode(sealPayload(payload)), bodyCount, mode, mode.bits, mode.spread, headerCount)

  const out = new Float32Array(CHIRP_LENGTH + CHIRP_GAP + symbolCount(mode, payload.length) * symbolLength + TAPER)
  const sweep = chirp(mode.chirpUp)
  for (let n = 0; n < CHIRP_LENGTH; n++) out[n] = sweep[n] * PEAK

  let at = CHIRP_LENGTH + CHIRP_GAP
  const add = (wave: Float64Array) => {
    for (let n = 0; n < wave.length; n++) {
      const fade = Math.min(1, (n + 0.5) / TAPER, (wave.length - n - 0.5) / TAPER)
      out[at + n] += wave[n] * fade
    }
    at += symbolLength
  }
  for (let i = 0; i < mode.trainings; i++) add(training)
  for (const s of header) add(synthesize(s.re, s.im, mode))
  let next = 0
  for (const kind of payloadSchedule(mode, bodyCount)) {
    if (kind === 'training') add(training)
    else {
      const s = body[next++]
      add(synthesize(s.re, s.im, mode))
    }
  }
  return out
}
