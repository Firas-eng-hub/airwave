import { FrameDemod } from './demod.ts'
import { CHIRP_GAP, CHIRP_LENGTH, MODES, type ModeId } from './params.ts'
import { BandPass, ChirpScanner, SCAN_HOP, SCAN_NEEDS } from './sync.ts'

export interface Reception {
  mode: ModeId
  snrDb: number
  driftPpm: number
  /** Raw bits the error correction had to flip. */
  repaired: number
  codedBits: number
}

export type ReceiverEvent =
  | { type: 'detected'; mode: ModeId; score: number }
  | { type: 'incoming'; mode: ModeId; length: number; content: number }
  | { type: 'progress'; done: number; total: number; snrDb: number; points: Float32Array }
  | ({ type: 'message'; payload: Uint8Array; content: number } & Reception)
  | ({ type: 'failed'; reason: 'damaged' | 'lost' } & Reception)
  | { type: 'rejected' }

const THRESHOLD = 0.05
/** After the first hit, keep looking this long for a stronger one. */
const SETTLE = 2048

/** Push microphone samples in, in chunks of any size; events come out. */
export class Receiver {
  private readonly emit: (event: ReceiverEvent) => void
  private readonly filter = new BandPass()
  private readonly scanner = new ChirpScanner()
  private data = new Float32Array(1 << 17)
  private base = 0
  private end = 0
  private cursor = 0
  private hit: { from: number; at: number; score: number; mode: ModeId; near: Map<number, number> } | null = null
  private frame: FrameDemod | null = null

  constructor(emit: (event: ReceiverEvent) => void) {
    this.emit = emit
  }

  push(chunk: Float32Array): void {
    this.store(this.filter.process(chunk))
    while (this.frame ? this.demodulate(this.frame) : this.search());
  }

  private store(chunk: Float32Array): void {
    const keepFrom = Math.min(this.end, this.frame ? this.cursor : (this.hit?.from ?? this.cursor) - 1024)
    const used = this.end - this.base
    if (used + chunk.length > this.data.length) {
      const drop = Math.max(0, keepFrom - this.base)
      const next = new Float32Array(Math.max(this.data.length, (used - drop + chunk.length) * 2))
      next.set(this.data.subarray(drop, used))
      this.data = next
      this.base += drop
    }
    this.data.set(chunk, this.end - this.base)
    this.end += chunk.length
  }

  private read = (from: number, count: number): Float32Array | null => {
    if (from < this.base || from + count > this.end) return null
    return this.data.subarray(from - this.base, from - this.base + count)
  }

  private search(): boolean {
    const block = this.read(this.cursor, SCAN_NEEDS)
    if (!block) return false
    const { up, down } = this.scanner.scan(block)
    for (let n = 0; n < SCAN_HOP; n++) {
      const at = this.cursor + n
      const score = Math.max(up[n], down[n])
      if (!this.hit) {
        // Written this way round so that NaN never counts as a hit.
        if (!(score >= THRESHOLD)) continue
        this.hit = { from: at, at, score: 0, mode: 'fast', near: new Map() }
      }
      const hit = this.hit
      if (at > hit.from + SETTLE) {
        this.open(hit)
        return true
      }
      if (score > THRESHOLD / 4) hit.near.set(at, score)
      if (score > hit.score) {
        hit.score = score
        hit.at = at
        hit.mode = up[n] > down[n] ? 'fast' : 'robust'
      }
    }
    this.cursor += SCAN_HOP
    return true
  }

  /** The strongest path may be an echo: start from the earliest comparable one. */
  private open(hit: NonNullable<Receiver['hit']>): void {
    let start = hit.at
    for (const [at, score] of hit.near) if (at > hit.at - 400 && at < start && score > hit.score * 0.3) start = at
    this.hit = null
    this.cursor = hit.at
    this.frame = new FrameDemod(MODES[hit.mode], start + CHIRP_LENGTH + CHIRP_GAP)
    this.emit({ type: 'detected', mode: hit.mode, score: hit.score })
  }

  private demodulate(frame: FrameDemod): boolean {
    const step = frame.step(this.read)
    // Read after the step: the header may have switched robust to steady.
    const mode = frame.mode.id
    switch (step.kind) {
      case 'wait':
        return false
      case 'busy':
        break
      case 'header':
        this.emit({ type: 'incoming', mode, length: step.length, content: step.type })
        // The header is trusted now, so audio before the payload can be released.
        this.cursor = Math.max(this.cursor, frame.end - (frame.symbolsTotal - frame.symbolsDone + 1) * (1024 + frame.mode.prefix))
        break
      case 'reject':
        this.emit({ type: 'rejected' })
        this.resume(this.cursor + 512)
        return true
      default: {
        const facts = { mode, snrDb: frame.snrDb, driftPpm: frame.driftPpm }
        if (step.kind === 'done' && step.payload) {
          this.emit({ type: 'message', payload: step.payload, content: frame.type, ...facts, repaired: step.repaired, codedBits: step.codedBits })
        } else {
          const counts = step.kind === 'done' ? { repaired: step.repaired, codedBits: step.codedBits } : { repaired: 0, codedBits: 0 }
          this.emit({ type: 'failed', reason: step.kind === 'done' ? 'damaged' : 'lost', ...facts, ...counts })
        }
        const reached = frame.end - (frame.symbolsTotal - frame.symbolsDone) * (1024 + frame.mode.prefix)
        this.resume(reached - 256)
        return true
      }
    }
    if (frame.symbolsTotal) {
      this.emit({ type: 'progress', done: frame.symbolsDone, total: frame.symbolsTotal, snrDb: frame.snrDb, points: frame.points })
    }
    return true
  }

  private resume(at: number): void {
    this.frame = null
    this.hit = null
    this.cursor = Math.max(this.base, at)
  }
}
