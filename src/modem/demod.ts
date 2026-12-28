import { codedLength, decode, encode } from './coding.ts'
import { FFT } from './fft.ts'
import { HEADER_BYTES, headerSymbols, openPayload, parseHeader, payloadSchedule, payloadSymbols, type SymbolKind } from './frame.ts'
import { CARRIERS, FFT_SIZE, FIRST_BIN, MODES, type Layout, type Mode, layout } from './params.ts'
import { QUARTER_IM, QUARTER_RE, TRAINING_IM, TRAINING_RE, interleaver, rotation } from './symbols.ts'
import { Tracker } from './tracker.ts'

const fft = new FFT(FFT_SIZE)

export type Step =
  | { kind: 'wait' }
  | { kind: 'busy' }
  | { kind: 'reject' }
  | { kind: 'header'; length: number; type: number }
  | { kind: 'lost' }
  | { kind: 'done'; payload: Uint8Array | null; repaired: number; codedBits: number }

/** Reads one burst, symbol by symbol, once its chirp has been located. */
export class FrameDemod {
  mode: Mode
  snrDb = 0
  /** Latest equalised data carriers as x, y pairs, for drawing. */
  points = new Float32Array(0)
  /** Payload type, once the header has been read. */
  type = 0
  symbolsDone = 0
  symbolsTotal = 0
  private readonly map: Layout
  private readonly start: number
  private readonly tracker: Tracker
  private readonly hr = new Float64Array(CARRIERS)
  private readonly hi = new Float64Array(CARRIERS)
  private readonly noise = new Float64Array(CARRIERS)
  private trained = 0
  private index = 0
  private dataIndex = 0
  private plan: SymbolKind[]
  private soft: number[] = []
  private length = 0
  private weakTrainings = 0

  constructor(mode: Mode, start: number) {
    this.mode = mode
    this.start = start
    this.map = layout(mode)
    this.tracker = new Tracker(mode.smoothing)
    this.plan = [
      ...Array<SymbolKind>(mode.trainings).fill('training'),
      ...Array<SymbolKind>(headerSymbols(mode)).fill('header'),
    ]
  }

  /** Clock difference between the two devices, in parts per million. */
  get driftPpm(): number {
    return (this.tracker.delay / Math.max(1, this.index * this.map.symbolLength)) * 1e6
  }

  /** First sample after the burst, as far as is known. */
  get end(): number {
    return this.start + this.plan.length * this.map.symbolLength + this.tracker.shift
  }

  step(read: (from: number, count: number) => Float32Array | null): Step {
    const { mode } = this
    const at = this.start + this.index * this.map.symbolLength + mode.prefix - mode.backoff + this.tracker.shift
    const window = read(at, FFT_SIZE)
    if (!window) return { kind: 'wait' }
    const re = Float64Array.from(window)
    const im = new Float64Array(FFT_SIZE)
    fft.forward(re, im)
    const yr = re.subarray(FIRST_BIN, FIRST_BIN + CARRIERS)
    const yi = im.subarray(FIRST_BIN, FIRST_BIN + CARRIERS)
    const kind = this.plan[this.index++]
    this.symbolsDone = this.index
    if (kind === 'training') {
      if (!this.train(yr, yi)) return { kind: 'lost' }
    } else this.read(yr, yi, kind)
    this.tracker.recentre()
    if (this.index < this.plan.length) return { kind: 'busy' }
    return kind === 'header' ? this.finishHeader() : this.finishPayload()
  }

  private train(yr: Float64Array, yi: Float64Array): boolean {
    const { hr, hi, noise, tracker, mode } = this
    const zr = new Float64Array(CARRIERS)
    const zi = new Float64Array(CARRIERS)
    const vr = new Float64Array(CARRIERS)
    const vi = new Float64Array(CARRIERS)
    for (let c = 0; c < CARRIERS; c++) {
      zr[c] = yr[c] * TRAINING_RE[c] + yi[c] * TRAINING_IM[c]
      zi[c] = yi[c] * TRAINING_RE[c] - yr[c] * TRAINING_IM[c]
      vr[c] = zr[c] * hr[c] + zi[c] * hi[c]
      vi[c] = zi[c] * hr[c] - zr[c] * hi[c]
    }
    this.trained++
    if (this.trained === 1) {
      hr.set(zr)
      hi.set(zi)
      return true
    }
    tracker.update(ALL, vr, vi, true)
    const first = this.trained <= mode.trainings
    if (!first) {
      this.weakTrainings = tracker.coherence < 0.22 ? this.weakTrainings + 1 : 0
      if (this.weakTrainings >= 2) return false
      if (this.weakTrainings) return true
    }
    // Early trainings are averaged evenly; later ones nudge the picture of the room.
    const weight = first ? 1 / this.trained : mode.id === 'fast' ? 0.6 : 0.3
    const spread = first ? 1 + 1 / (this.trained - 1) : 0
    for (let c = 0; c < CARRIERS; c++) {
      const p = tracker.phase(c)
      const cos = Math.cos(p)
      const sin = Math.sin(p)
      const r = zr[c] * cos + zi[c] * sin
      const i = zi[c] * cos - zr[c] * sin
      if (first) noise[c] += ((r - hr[c]) ** 2 + (i - hi[c]) ** 2) / spread / (mode.trainings - 1)
      hr[c] += (r - hr[c]) * weight
      hi[c] += (i - hi[c]) * weight
    }
    if (this.trained === mode.trainings) this.settleNoise()
    return true
  }

  private settleNoise(): void {
    const raw = this.noise.slice()
    let signal = 0
    let total = 0
    for (let c = 0; c < CARRIERS; c++) signal += (this.hr[c] ** 2 + this.hi[c] ** 2) / CARRIERS
    for (let c = 0; c < CARRIERS; c++) {
      let sum = 0
      let n = 0
      for (let k = Math.max(0, c - 6); k <= Math.min(CARRIERS - 1, c + 6); k++, n++) sum += raw[k]
      this.noise[c] = sum / n + signal * 1e-3 + 1e-20
      total += this.noise[c] / CARRIERS
    }
    this.snrDb = 10 * Math.log10(Math.max(signal - total / this.mode.trainings, 1e-20) / total)
  }

  private read(yr: Float64Array, yi: Float64Array, kind: 'header' | 'payload'): void {
    const { hr, hi, tracker, mode, map } = this
    const turn = rotation(this.dataIndex++)
    const vr = new Float64Array(CARRIERS)
    const vi = new Float64Array(CARRIERS)
    for (let c = 0; c < CARRIERS; c++) {
      const qr = QUARTER_RE[turn[c]]
      const qi = QUARTER_IM[turn[c]]
      const r = yr[c] * qr + yi[c] * qi
      const i = yi[c] * qr - yr[c] * qi
      vr[c] = r * hr[c] + i * hi[c]
      vi[c] = i * hr[c] - r * hi[c]
    }
    tracker.update(map.pilots, vr, vi, false)
    const bits = kind === 'header' ? 1 : mode.bits
    const group = map.data.length / (kind === 'header' ? mode.headerSpread : mode.spread)
    const soft = new Float64Array(group * bits)
    this.points = new Float32Array(map.data.length * 2)
    map.data.forEach((c, n) => {
      const p = tracker.phase(c)
      const x = vr[c] * Math.cos(p) + vi[c] * Math.sin(p)
      const y = vi[c] * Math.cos(p) - vr[c] * Math.sin(p)
      const power = hr[c] ** 2 + hi[c] ** 2 + 1e-20
      this.points[2 * n] = x / power
      this.points[2 * n + 1] = y / power
      const slot = (n % group) * bits
      soft[slot] += x / this.noise[c]
      if (bits === 2) soft[slot + 1] += y / this.noise[c]
    })
    for (const v of soft) this.soft.push(v)
  }

  /** Undoes the interleaving, adding up every copy of each coded bit. */
  private collect(byteCount: number): { bytes: Uint8Array; repaired: number; slots: number } {
    const coded = codedLength(byteCount)
    const order = interleaver(this.soft.length)
    const sums = new Float64Array(coded)
    this.soft.forEach((v, slot) => { sums[order[slot] % coded] += v })
    const bytes = decode(sums, byteCount)
    const truth = encode(bytes)
    let repaired = 0
    this.soft.forEach((v, slot) => { if ((v < 0 ? 1 : 0) !== truth[order[slot] % coded]) repaired++ })
    const slots = this.soft.length
    this.soft = []
    return { bytes, repaired, slots }
  }

  private finishHeader(): Step {
    const header = parseHeader(this.collect(HEADER_BYTES).bytes)
    if (!header) return { kind: 'reject' }
    this.length = header.length
    if (header.steady) this.mode = MODES.steady
    this.plan = this.plan.concat(payloadSchedule(this.mode, payloadSymbols(this.mode, header.length)))
    this.symbolsTotal = this.plan.length
    this.type = header.type
    return { kind: 'header', length: header.length, type: header.type }
  }

  private finishPayload(): Step {
    const { bytes, repaired, slots } = this.collect(this.length + 4)
    return { kind: 'done', payload: openPayload(bytes), repaired, codedBits: slots }
  }
}

const ALL = Array.from({ length: CARRIERS }, (_, c) => c)
