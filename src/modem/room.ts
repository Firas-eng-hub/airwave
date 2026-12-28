import { FFT } from './fft.ts'
import { SAMPLE_RATE } from './params.ts'
import { rng } from './rng.ts'
import { BandPass } from './sync.ts'

export interface RoomOptions {
  /** Signal against noise inside our band, in dB. */
  snrDb?: number
  noise?: 'white' | 'voices'
  /** Reverb time in seconds (0 = open field). */
  rt60?: number
  /** Echo energy against the direct sound, in dB. */
  echoDb?: number
  /** Clock mismatch between the two devices. */
  driftPpm?: number
  /** Speed of a hand moving towards the receiver, in m/s. */
  speed?: number
  /** Small-speaker frequency response. */
  phone?: boolean
  /** Silence before and after, in samples. */
  before?: number
  after?: number
  seed?: number
}

function gaussian(next: () => number): number {
  return Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next())
}

function rms(x: Float32Array, from = 0, to = x.length): number {
  let sum = 0
  for (let n = from; n < to; n++) sum += x[n] * x[n]
  return Math.sqrt(sum / Math.max(1, to - from))
}

/** Windowed-sinc resampling: ratio above 1 squeezes the sound, as an approaching phone does. */
function resample(x: Float32Array, ratio: number): Float32Array {
  const out = new Float32Array(Math.floor(x.length / ratio))
  for (let n = 0; n < out.length; n++) {
    const t = n * ratio
    const i0 = Math.floor(t)
    let sum = 0
    for (let i = i0 - 11; i <= i0 + 12; i++) {
      if (i < 0 || i >= x.length) continue
      const d = t - i
      const sinc = d === 0 ? 1 : Math.sin(Math.PI * d) / (Math.PI * d)
      sum += x[i] * sinc * (0.5 + 0.5 * Math.cos((Math.PI * d) / 12.5))
    }
    out[n] = sum
  }
  return out
}

function echoes(rt60: number, echoDb: number, next: () => number): Float32Array {
  const length = Math.max(1, Math.floor(rt60 * SAMPLE_RATE * 0.7))
  const h = new Float32Array(length)
  let energy = 0
  for (let n = 60; n < length; n++) {
    h[n] = gaussian(next) * 10 ** ((-3 * n) / (rt60 * SAMPLE_RATE))
    energy += h[n] * h[n]
  }
  const gain = Math.sqrt(10 ** (echoDb / 10) / (energy || 1))
  for (let n = 0; n < length; n++) h[n] *= gain
  h[0] = 1
  return h
}

function convolve(x: Float32Array, h: Float32Array): Float32Array {
  const length = x.length + h.length
  const fft = new FFT(2 ** Math.ceil(Math.log2(length)))
  // x rides in the real part and h in the imaginary part: x*h is half the imaginary part of (x + jh)².
  const re = new Float64Array(fft.size)
  const im = new Float64Array(fft.size)
  re.set(x)
  im.set(h)
  fft.forward(re, im)
  for (let k = 0; k < fft.size; k++) {
    const r = re[k] * re[k] - im[k] * im[k]
    im[k] = 2 * re[k] * im[k]
    re[k] = r
  }
  fft.inverse(re, im)
  return Float32Array.from({ length }, (_, n) => im[n] / (2 * fft.size))
}

/** Weak bass, a resonance near 3 kHz and a fading top, like a phone speaker. */
function phoneSpeaker(x: Float32Array): Float32Array {
  const out = new Float32Array(x.length)
  let low = 0
  let band = 0
  let smooth = 0
  const f = 2 * Math.sin((Math.PI * 3000) / SAMPLE_RATE)
  for (let n = 0; n < x.length; n++) {
    low += f * band
    band += f * (x[n] - low - 0.8 * band)
    smooth += 0.45 * (0.35 * x[n] + band - smooth)
    out[n] = smooth
  }
  return out
}

/** A few people talking: buzzing harmonics that come and go in syllables. */
function voices(length: number, next: () => number): Float32Array {
  const out = new Float32Array(length)
  for (let v = 0; v < 4; v++) {
    const pitch = 100 + next() * 130
    const pace = 2.5 + next() * 2.5
    const offset = next() * 10
    let phase = 0
    for (let n = 0; n < length; n++) {
      const t = n / SAMPLE_RATE + offset
      phase += (pitch * (1 + 0.12 * Math.sin(t * 5.1 + v))) / SAMPLE_RATE
      const syllable = Math.max(0, Math.sin(2 * Math.PI * pace * t) + 0.3 * Math.sin(t * 7.7))
      const buzz = 2 * (phase % 1) - 1
      out[n] += syllable * (buzz + 0.25 * gaussian(next))
    }
  }
  return out
}

/** Plays a burst through an imaginary room and returns what the other phone hears. */
export function room(signal: Float32Array, options: RoomOptions = {}): Float32Array {
  const { snrDb = 30, noise = 'white', rt60 = 0, echoDb = -3, driftPpm = 0, speed = 0, phone = false, before = 6000, after = 12000, seed = 1 } = options
  const next = rng(seed)
  let wave = phone ? phoneSpeaker(signal) : signal
  const ratio = 1 + driftPpm * 1e-6 + speed / 343
  if (ratio !== 1) wave = resample(wave, ratio)
  if (rt60 > 0) wave = convolve(wave, echoes(rt60, echoDb, next))
  const out = new Float32Array(before + wave.length + after)
  const hiss = noise === 'voices' ? voices(out.length, next) : Float32Array.from(out, () => gaussian(next))
  const loud = rms(new BandPass().process(wave), 0, Math.min(signal.length, wave.length))
  const quiet = rms(new BandPass().process(hiss))
  const gain = loud / quiet / 10 ** (snrDb / 20)
  for (let n = 0; n < out.length; n++) out[n] = hiss[n] * gain
  for (let n = 0; n < wave.length; n++) out[before + n] += wave[n]
  const level = 0.1 / (loud || 1)
  for (let n = 0; n < out.length; n++) out[n] *= level
  return out
}
