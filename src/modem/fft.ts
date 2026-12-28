/** In-place radix-2 complex FFT with precomputed tables. */
export class FFT {
  readonly size: number
  private readonly cos: Float64Array
  private readonly sin: Float64Array
  private readonly rev: Uint32Array

  constructor(size: number) {
    if (size < 2 || (size & (size - 1)) !== 0) throw new Error('FFT size must be a power of two')
    this.size = size
    this.cos = new Float64Array(size / 2)
    this.sin = new Float64Array(size / 2)
    for (let i = 0; i < size / 2; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / size)
      this.sin[i] = Math.sin((2 * Math.PI * i) / size)
    }
    const bits = Math.log2(size)
    this.rev = new Uint32Array(size)
    for (let i = 0; i < size; i++) this.rev[i] = (this.rev[i >> 1] >> 1) | ((i & 1) << (bits - 1))
  }

  /** Forward transform, e^(-j2πkn/N), unscaled. */
  forward(re: Float64Array, im: Float64Array): void {
    const { size, cos, sin, rev } = this
    for (let i = 0; i < size; i++) {
      const j = rev[i]
      if (j > i) {
        const tr = re[i]; re[i] = re[j]; re[j] = tr
        const ti = im[i]; im[i] = im[j]; im[j] = ti
      }
    }
    for (let len = 2; len <= size; len <<= 1) {
      const half = len >> 1
      const step = size / len
      for (let i = 0; i < size; i += len) {
        for (let j = 0, k = 0; j < half; j++, k += step) {
          const a = i + j
          const b = a + half
          const xr = re[b] * cos[k] + im[b] * sin[k]
          const xi = im[b] * cos[k] - re[b] * sin[k]
          re[b] = re[a] - xr
          im[b] = im[a] - xi
          re[a] += xr
          im[a] += xi
        }
      }
    }
  }

  /** Inverse transform, e^(+j2πkn/N), unscaled (divide by size for a round trip). */
  inverse(re: Float64Array, im: Float64Array): void {
    this.forward(im, re)
  }
}
