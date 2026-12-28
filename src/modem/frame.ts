import { codedLength, crc16, crc32 } from './coding.ts'
import { MAX_PAYLOAD, type Mode, layout } from './params.ts'

export const HEADER_BYTES = 5
/** What the payload is. Receivers must refuse types they don't know. */
export const TEXT = 0
export const LOCKED_TEXT = 1
const VERSION = 1

/** version(2) type(3) pace(3), length(16), CRC(16) */
export function buildHeader(length: number, steady: boolean, type: number): Uint8Array {
  const h = new Uint8Array(HEADER_BYTES)
  h[0] = (VERSION << 6) | (type << 3) | (steady ? 1 : 0)
  h[1] = length >> 8
  h[2] = length & 255
  const crc = crc16(h.subarray(0, 3))
  h[3] = crc >> 8
  h[4] = crc & 255
  return h
}

export function parseHeader(h: Uint8Array): { length: number; type: number; steady: boolean } | null {
  if (crc16(h.subarray(0, 3)) !== ((h[3] << 8) | h[4])) return null
  if (h[0] >> 6 !== VERSION) return null
  const length = (h[1] << 8) | h[2]
  if (length < 1 || length > MAX_PAYLOAD) return null
  return { length, type: (h[0] >> 3) & 7, steady: (h[0] & 7) === 1 }
}

export function sealPayload(payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(payload.length + 4)
  out.set(payload)
  new DataView(out.buffer).setUint32(payload.length, crc32(payload))
  return out
}

/** Returns the payload, or null when the checksum does not match. */
export function openPayload(sealed: Uint8Array): Uint8Array | null {
  const payload = sealed.slice(0, sealed.length - 4)
  const expected = new DataView(sealed.buffer, sealed.byteOffset).getUint32(payload.length)
  return crc32(payload) === expected ? payload : null
}

export type SymbolKind = 'training' | 'header' | 'payload'

export function headerSymbols(mode: Mode): number {
  return Math.ceil(codedLength(HEADER_BYTES) / (layout(mode).data.length / mode.headerSpread))
}

export function payloadSymbols(mode: Mode, length: number): number {
  return Math.ceil(codedLength(length + 4) / ((layout(mode).data.length * mode.bits) / mode.spread))
}

/** Payload symbols with a fresh training symbol slipped in every `retrain` symbols. */
export function payloadSchedule(mode: Mode, count: number): SymbolKind[] {
  const out: SymbolKind[] = []
  for (let i = 0; i < count; i++) {
    if (i > 0 && i % mode.retrain === 0) out.push('training')
    out.push('payload')
  }
  return out
}
