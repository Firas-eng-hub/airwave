/**
 * Locks messages with a shared password.
 *
 * Every message carries 16 random bytes. PBKDF2 mixes them with the password,
 * slowly on purpose, into a key used for that one message. AES-256-GCM then
 * encrypts the text and adds a 16-byte tag that exposes a wrong password or
 * any change to the message.
 *
 * Sealed layout: salt (16) | ciphertext (same length as the text) | tag (16)
 */
const SALT_BYTES = 16
const TAG_BYTES = 16
/** Changing this makes old and new versions unable to read each other. */
const ROUNDS = 600_000
/** Authenticated alongside the text, so sealed bytes can't be reused for another purpose. */
const LABEL = new TextEncoder().encode('airwave text v1')

export const SEAL_OVERHEAD = SALT_BYTES + TAG_BYTES

/** Phone keyboards add stray spaces and encode accents differently; both are ironed out. */
export function tidyPassword(password: string): string {
  return password.normalize('NFKC').trim()
}

async function messageKey(password: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const secret = new TextEncoder().encode(tidyPassword(password))
  const base = await crypto.subtle.importKey('raw', secret, 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ROUNDS },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  )
}

/** The key is never used twice, so the nonce can come from the salt and cost no air time. */
const cipher = (salt: Uint8Array<ArrayBuffer>): AesGcmParams =>
  ({ name: 'AES-GCM', iv: salt.slice(0, 12), additionalData: LABEL, tagLength: TAG_BYTES * 8 })

export async function seal(text: Uint8Array<ArrayBuffer>, password: string): Promise<Uint8Array<ArrayBuffer>> {
  if (!tidyPassword(password)) throw new Error('The password is empty')
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES))
  const locked = new Uint8Array(await crypto.subtle.encrypt(cipher(salt), await messageKey(password, salt), text))
  const out = new Uint8Array(SALT_BYTES + locked.length)
  out.set(salt)
  out.set(locked, SALT_BYTES)
  return out
}

/** Returns the text, or null when the password is wrong or the message was altered. */
export async function unseal(sealed: Uint8Array, password: string): Promise<Uint8Array | null> {
  if (sealed.length <= SEAL_OVERHEAD || !tidyPassword(password)) return null
  const salt = new Uint8Array(sealed.slice(0, SALT_BYTES))
  const key = await messageKey(password, salt)
  try {
    return new Uint8Array(await crypto.subtle.decrypt(cipher(salt), key, new Uint8Array(sealed.slice(SALT_BYTES))))
  } catch (error) {
    if (error instanceof DOMException && error.name === 'OperationError') return null
    throw error
  }
}
