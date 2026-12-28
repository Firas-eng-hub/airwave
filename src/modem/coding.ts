/** Error handling: CRCs to detect, a K=7 rate-1/2 convolutional code to repair. */
const G0 = 0o171
const G1 = 0o133
const TAIL = 6

function parity(x: number): number {
  x ^= x >> 4
  x ^= x >> 2
  x ^= x >> 1
  return x & 1
}

const OUT0 = Uint8Array.from({ length: 128 }, (_, r) => parity(r & G0))
const OUT1 = Uint8Array.from({ length: 128 }, (_, r) => parity(r & G1))

export function codedLength(byteCount: number): number {
  return 2 * (byteCount * 8 + TAIL)
}

export function encode(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(codedLength(bytes.length))
  let state = 0
  let o = 0
  for (let i = 0; i < bytes.length * 8 + TAIL; i++) {
    const bit = i < bytes.length * 8 ? (bytes[i >> 3] >> (7 - (i & 7))) & 1 : 0
    const reg = (bit << 6) | state
    out[o++] = OUT0[reg]
    out[o++] = OUT1[reg]
    state = reg >> 1
  }
  return out
}

/** Soft-decision Viterbi. A positive value means "probably 0"; size is confidence. */
export function decode(soft: Float64Array, byteCount: number): Uint8Array {
  const steps = byteCount * 8 + TAIL
  let metric = new Float64Array(64).fill(-1e18)
  let next = new Float64Array(64)
  metric[0] = 0
  const choice = new Uint8Array(steps * 64)
  for (let t = 0; t < steps; t++) {
    const l0 = soft[2 * t]
    const l1 = soft[2 * t + 1]
    for (let s = 0; s < 64; s++) {
      const r0 = s << 1
      const r1 = r0 | 1
      const m0 = metric[r0 & 63] + (OUT0[r0] ? -l0 : l0) + (OUT1[r0] ? -l1 : l1)
      const m1 = metric[r1 & 63] + (OUT0[r1] ? -l0 : l0) + (OUT1[r1] ? -l1 : l1)
      if (m1 > m0) {
        next[s] = m1
        choice[t * 64 + s] = 1
      } else next[s] = m0
    }
    const swap = metric; metric = next; next = swap
  }
  const bytes = new Uint8Array(byteCount)
  let s = 0
  for (let t = steps - 1; t >= 0; t--) {
    if (t < byteCount * 8 && s >> 5) bytes[t >> 3] |= 1 << (7 - (t & 7))
    s = ((s << 1) | choice[t * 64 + s]) & 63
  }
  return bytes
}

export function crc16(bytes: Uint8Array): number {
  let crc = 0xffff
  for (const b of bytes) {
    crc ^= b << 8
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff
  }
  return crc
}

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (const b of bytes) {
    crc ^= b
    for (let i = 0; i < 8; i++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1
  }
  return ~crc >>> 0
}
