import { CARRIERS, CHIRP_LENGTH, SAMPLE_RATE, BAND_HIGH, BAND_LOW } from './params.ts'
import { permutation, rng } from './rng.ts'

/** Known training symbol. Quadratic phases keep its waveform flat, so it can be loud. */
export const TRAINING_RE = new Float64Array(CARRIERS)
export const TRAINING_IM = new Float64Array(CARRIERS)
for (let c = 0; c < CARRIERS; c++) {
  const phase = (-Math.PI * c * c) / CARRIERS
  TRAINING_RE[c] = Math.cos(phase)
  TRAINING_IM[c] = Math.sin(phase)
}

const rotations: Uint8Array[] = []

/** Pseudo-random quarter turns per carrier, so no message can build a loud spike. */
export function rotation(symbol: number): Uint8Array {
  let r = rotations[symbol]
  if (!r) {
    const next = rng(0xa17 + symbol * 7919)
    r = Uint8Array.from({ length: CARRIERS }, () => Math.floor(next() * 4))
    rotations[symbol] = r
  }
  return r
}

export const QUARTER_RE = [1, 0, -1, 0]
export const QUARTER_IM = [0, 1, 0, -1]

/** Scatters neighbouring bits across time and pitch, so one bang can't kill a word. */
export function interleaver(slots: number): Uint32Array {
  return permutation(slots, 0x5eed ^ slots)
}

export function chirp(up: boolean): Float64Array {
  const out = new Float64Array(CHIRP_LENGTH)
  const seconds = CHIRP_LENGTH / SAMPLE_RATE
  const from = up ? BAND_LOW : BAND_HIGH
  const to = up ? BAND_HIGH : BAND_LOW
  const fade = 128
  for (let n = 0; n < CHIRP_LENGTH; n++) {
    const t = n / SAMPLE_RATE
    const edge = Math.min(1, (n + 0.5) / fade, (CHIRP_LENGTH - n - 0.5) / fade)
    out[n] = Math.sin(2 * Math.PI * (from * t + ((to - from) * t * t) / (2 * seconds))) * Math.sin((Math.PI / 2) * edge)
  }
  return out
}
