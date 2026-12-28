import { FFT } from './fft.ts'
import { BAND_HIGH, BAND_LOW, CHIRP_LENGTH, SAMPLE_RATE } from './params.ts'
import { chirp } from './symbols.ts'

const BLOCK = CHIRP_LENGTH * 2
export const SCAN_HOP = CHIRP_LENGTH
export const SCAN_NEEDS = BLOCK

/** Compares incoming audio with both chirps at every offset, in the frequency domain. */
export class ChirpScanner {
  private readonly fft = new FFT(BLOCK)
  private readonly energy: number
  private readonly specs: { re: Float64Array; im: Float64Array }[]

  constructor() {
    let energy = 0
    this.specs = [true, false].map((up) => {
      const re = new Float64Array(BLOCK)
      const im = new Float64Array(BLOCK)
      re.set(chirp(up))
      energy = re.reduce((sum, x) => sum + x * x, 0)
      this.fft.forward(re, im)
      return { re, im }
    })
    this.energy = energy
  }

  /** Scores from 0 (nothing alike) to 1 (a perfect chirp) for SCAN_HOP offsets. */
  scan(samples: Float32Array): { up: Float64Array; down: Float64Array } {
    const re = new Float64Array(BLOCK)
    const im = new Float64Array(BLOCK)
    re.set(samples.subarray(0, BLOCK))
    this.fft.forward(re, im)
    // Both correlations are real, so one inverse transform carries the two of them.
    const [u, d] = this.specs
    for (let k = 0; k < BLOCK; k++) {
      const ar = re[k] * u.re[k] + im[k] * u.im[k]
      const ai = im[k] * u.re[k] - re[k] * u.im[k]
      const br = re[k] * d.re[k] + im[k] * d.im[k]
      const bi = im[k] * d.re[k] - re[k] * d.im[k]
      re[k] = ar - bi
      im[k] = ai + br
    }
    this.fft.inverse(re, im)
    const up = new Float64Array(SCAN_HOP)
    const down = new Float64Array(SCAN_HOP)
    let window = 0
    for (let n = 0; n < CHIRP_LENGTH; n++) window += samples[n] ** 2
    for (let n = 0; n < SCAN_HOP; n++) {
      const scale = 1 / (BLOCK * BLOCK * this.energy * (window + 1e-7))
      up[n] = re[n] * re[n] * scale
      down[n] = im[n] * im[n] * scale
      window = Math.max(0, window + samples[n + CHIRP_LENGTH] ** 2 - samples[n] ** 2)
    }
    return { up, down }
  }
}

/** Streaming band-pass, so rumble and hiss outside our band never count against us. */
export class BandPass {
  private readonly taps: Float64Array
  private history: Float32Array

  constructor(length = 129) {
    const mid = (length - 1) / 2
    const lo = (BAND_LOW - 250) / SAMPLE_RATE
    const hi = (BAND_HIGH + 250) / SAMPLE_RATE
    this.taps = Float64Array.from({ length }, (_, i) => {
      const n = i - mid
      const ideal = n === 0 ? 2 * (hi - lo) : (Math.sin(2 * Math.PI * hi * n) - Math.sin(2 * Math.PI * lo * n)) / (Math.PI * n)
      return ideal * (0.54 + 0.46 * Math.cos((Math.PI * n) / mid))
    })
    this.history = new Float32Array(length - 1)
  }

  process(input: Float32Array): Float32Array {
    const { taps, history } = this
    const joined = new Float32Array(history.length + input.length)
    joined.set(history)
    joined.set(input, history.length)
    const out = new Float32Array(input.length)
    const last = taps.length - 1
    const mid = last / 2
    for (let n = 0; n < out.length; n++) {
      // The taps are symmetric, so each multiplication serves two samples.
      let sum = taps[mid] * joined[n + mid]
      for (let i = 0; i < mid; i++) sum += taps[i] * (joined[n + i] + joined[n + last - i])
      out[n] = sum
    }
    this.history = joined.slice(joined.length - history.length)
    return out
  }
}
