/** Everything both ends must agree on. Changing any value here breaks compatibility. */
export const SAMPLE_RATE = 48000
export const FFT_SIZE = 1024
/** 128 carriers, 46.875 Hz apart: 1500 Hz to 7453 Hz. */
export const FIRST_BIN = 32
export const CARRIERS = 128
export const BAND_LOW = 1500
export const BAND_HIGH = 7500
export const CHIRP_LENGTH = 4096
export const CHIRP_GAP = 512
export const MAX_PAYLOAD = 2048
/** Loudest sample we emit, leaving a little headroom for the phone's DAC. */
export const PEAK = 0.9

export type ModeId = 'fast' | 'steady' | 'robust'

export interface Mode {
  id: ModeId
  /** Chirp direction announces the mode before a single bit is read. */
  chirpUp: boolean
  /** Cyclic prefix: echoes shorter than this do no harm. */
  prefix: number
  /** How far inside the prefix the FFT window opens, to tolerate early paths. */
  backoff: number
  trainings: number
  /** One pilot carrier every pilotStep carriers. */
  pilotStep: number
  /** Payload bits per carrier: 1 = BPSK, 2 = QPSK. */
  bits: 1 | 2
  /** How many carriers repeat each payload bit. */
  spread: number
  headerSpread: number
  /** A training symbol is re-sent after this many payload symbols. */
  retrain: number
  /** Peak clipping, as a multiple of RMS. Lower is louder but dirtier. */
  clip: number
  /** Pilot memory from one symbol to the next (0 = none). */
  smoothing: number
}

const ROBUST: Mode = {
  id: 'robust', chirpUp: false, prefix: 1024, backoff: 256, trainings: 4, pilotStep: 4,
  bits: 1, spread: 8, headerSpread: 8, retrain: 12, clip: 1.6, smoothing: 0.7,
}

/** Steady opens exactly like robust; its header then announces lighter repetition. */
export const MODES: Record<ModeId, Mode> = {
  fast: {
    id: 'fast', chirpUp: true, prefix: 512, backoff: 96, trainings: 2, pilotStep: 8,
    bits: 2, spread: 1, headerSpread: 2, retrain: 10, clip: 2.2, smoothing: 0.3,
  },
  steady: { ...ROBUST, id: 'steady', spread: 2 },
  robust: ROBUST,
}

export interface Layout {
  symbolLength: number
  pilots: number[]
  data: number[]
}

export function layout(mode: Mode): Layout {
  const pilots: number[] = []
  const data: number[] = []
  for (let c = 0; c < CARRIERS; c++) (c % mode.pilotStep === mode.pilotStep / 2 ? pilots : data).push(c)
  return { symbolLength: FFT_SIZE + mode.prefix, pilots, data }
}
