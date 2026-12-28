import { describe, expect, it } from 'vitest'
import { SEAL_OVERHEAD, seal, unseal } from '../src/crypto.ts'
import { LOCKED_TEXT } from '../src/modem/frame.ts'
import { MODES, type ModeId } from '../src/modem/params.ts'
import { Receiver, type ReceiverEvent } from '../src/modem/receive.ts'
import { room } from '../src/modem/room.ts'
import { modulate } from '../src/modem/transmit.ts'

const bytes = (s: string) => new TextEncoder().encode(s)
const text = (b: Uint8Array | null) => b && new TextDecoder().decode(b)
const PASSWORD = 'violet harbour lantern'

describe('shared password', () => {
  it('opens with the same password', async () => {
    const words = 'مرحبا, meet at six 🌊'
    const sealed = await seal(bytes(words), PASSWORD)
    expect(sealed.length).toBe(bytes(words).length + SEAL_OVERHEAD)
    expect(text(await unseal(sealed, PASSWORD))).toBe(words)
  })

  it('stays shut for a wrong or empty password', async () => {
    const sealed = await seal(bytes('secret'), PASSWORD)
    for (const wrong of ['Violet harbour lantern', 'violet harbour', '', '   ']) expect(await unseal(sealed, wrong)).toBeNull()
  })

  it('forgives stray spaces and different accent encodings', async () => {
    const composed = 'café du port'.normalize('NFC')
    const separate = composed.normalize('NFD')
    expect(separate).not.toBe(composed)
    const sealed = await seal(bytes('secret'), separate + ' ')
    expect(text(await unseal(sealed, ' ' + composed))).toBe('secret')
  })

  it('refuses a message changed anywhere', async () => {
    const sealed = await seal(bytes('pay 10'), PASSWORD)
    for (const at of [0, 15, 16, 20, sealed.length - 1]) {
      const altered = sealed.slice()
      altered[at] ^= 1
      expect(await unseal(altered, PASSWORD)).toBeNull()
    }
  })

  it('never produces the same bytes twice, nor shows the text', async () => {
    const [a, b] = await Promise.all([seal(bytes('same words'), PASSWORD), seal(bytes('same words'), PASSWORD)])
    expect(a).not.toEqual(b)
    expect(text(a)).not.toContain('same words')
  })

  it('will not lock with an empty password', async () => {
    await expect(seal(bytes('x'), '  ')).rejects.toThrow()
  })

  it.each(Object.keys(MODES) as ModeId[])('crosses the air in %s mode', async (mode) => {
    const events: ReceiverEvent[] = []
    const rx = new Receiver((e) => events.push(e))
    rx.push(room(modulate(await seal(bytes('hello'), PASSWORD), mode, LOCKED_TEXT), { phone: true, rt60: 0.3, echoDb: -8, driftPpm: 40, snrDb: 20 }))
    const message = events.find((e) => e.type === 'message')
    expect(message?.content).toBe(LOCKED_TEXT)
    expect(text(await unseal(message!.payload, PASSWORD))).toBe('hello')
  })
})
