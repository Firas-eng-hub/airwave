import { CARRIERS, FFT_SIZE, FIRST_BIN } from './params.ts'

const MIDDLE = (CARRIERS - 1) / 2
const CENTRE_BIN = FIRST_BIN + MIDDLE
const PER_SAMPLE = (2 * Math.PI) / FFT_SIZE
/** Largest timing jump, in samples, looked for between two symbols. */
const REACH = 2.5

/**
 * Follows the slow slide between two phones' clocks (and hands that move).
 * A late signal turns each carrier in proportion to its pitch: slope is the
 * delay, turn is what is left over.
 */
export class Tracker {
  slope = 0
  turn = 0
  /** Whole samples the FFT window has been moved so far. */
  shift = 0
  /** Drift in samples per symbol. */
  rate = 0
  /** 0 = pilots disagree completely, 1 = they line up perfectly. */
  coherence = 1
  private readonly smoothing: number
  private readonly re = new Float64Array(CARRIERS)
  private readonly im = new Float64Array(CARRIERS)

  constructor(smoothing: number) {
    this.smoothing = smoothing
  }

  /** Total slide since the start of the burst, in samples. */
  get delay(): number {
    return this.shift - this.slope / PER_SAMPLE
  }

  /** Correction phase for one carrier. */
  phase(carrier: number): number {
    return this.slope * (carrier - MIDDLE) + this.turn
  }

  /** Feed known carriers, already multiplied by the conjugate of what we expected. */
  update(carriers: ArrayLike<number>, vr: Float64Array, vi: Float64Array, fresh: boolean): void {
    this.slope -= this.rate * PER_SAMPLE
    this.turn -= this.rate * PER_SAMPLE * CENTRE_BIN
    const keep = fresh ? 0 : this.smoothing
    const { re, im } = this
    if (fresh) {
      re.fill(0)
      im.fill(0)
    }
    let total = 0
    for (let i = 0; i < carriers.length; i++) {
      const c = carriers[i]
      const p = this.phase(c)
      const cos = Math.cos(p)
      const sin = Math.sin(p)
      re[c] = re[c] * keep + vr[c] * cos + vi[c] * sin
      im[c] = im[c] * keep + vi[c] * cos - vr[c] * sin
      total += Math.hypot(re[c], im[c])
    }
    let best = -1
    let slope = 0
    let turn = 0
    const steps = 25
    const trial = (s: number) => {
      let sr = 0
      let si = 0
      for (let i = 0; i < carriers.length; i++) {
        const c = carriers[i]
        const cos = Math.cos(s * (c - MIDDLE))
        const sin = Math.sin(s * (c - MIDDLE))
        sr += re[c] * cos + im[c] * sin
        si += im[c] * cos - re[c] * sin
      }
      const size = Math.hypot(sr, si)
      if (size > best) {
        best = size
        slope = s
        turn = Math.atan2(si, sr)
      }
    }
    const grid = (REACH * PER_SAMPLE) / ((steps - 1) / 2)
    for (let i = 0; i < steps; i++) trial((i - (steps - 1) / 2) * grid)
    const coarse = slope
    for (let i = -4; i <= 4; i++) trial(coarse + (i * grid) / 5)

    this.coherence = total > 0 ? best / total : 0
    this.slope += slope
    this.turn += turn
    this.rate -= (0.15 * turn) / (PER_SAMPLE * CENTRE_BIN)
    for (let i = 0; i < carriers.length; i++) {
      const c = carriers[i]
      const p = slope * (c - MIDDLE) + turn
      const cos = Math.cos(p)
      const sin = Math.sin(p)
      const r = re[c] * cos + im[c] * sin
      im[c] = im[c] * cos - re[c] * sin
      re[c] = r
    }
  }

  /** Once the delay grows past a few samples, move the FFT window instead. */
  recentre(): void {
    const late = -this.slope / PER_SAMPLE
    if (Math.abs(late) < 6) return
    const move = Math.round(late)
    this.shift += move
    this.slope += move * PER_SAMPLE
    this.turn += move * PER_SAMPLE * CENTRE_BIN
  }
}
