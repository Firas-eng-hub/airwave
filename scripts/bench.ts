/** Success rate against noise in several rooms. Run: npm run bench -- [trials] [mode] */
import type { ModeId } from '../src/modem/params.ts'
import { Receiver } from '../src/modem/receive.ts'
import { room, type RoomOptions } from '../src/modem/room.ts'
import { airTime, modulate } from '../src/modem/transmit.ts'

const TRIALS = Number(process.argv[2] ?? 20)
const ONLY = process.argv[3]
const rooms: Record<string, RoomOptions> = {
  'open air': {},
  'phone speaker, bedroom': { phone: true, rt60: 0.35, echoDb: -6, driftPpm: 40 },
  'phone speaker, living room': { phone: true, rt60: 0.5, echoDb: 0, driftPpm: 60 },
  'far side of a hard room': { phone: true, rt60: 0.7, echoDb: 5, driftPpm: -60 },
  'people talking': { phone: true, rt60: 0.4, echoDb: -4, driftPpm: 40, noise: 'voices' },
  'moving hand (0.3 m/s)': { phone: true, rt60: 0.35, echoDb: -6, speed: 0.3 },
}
const text = new TextEncoder().encode('Meet me at the old lighthouse at nine, bring the map. 🌊')

for (const mode of ['fast', 'steady', 'robust'] as ModeId[]) {
  if (ONLY && mode !== ONLY) continue
  console.log(`\n${mode}: ${text.length} bytes in ${airTime(text.length, mode).toFixed(2)} s, 500 bytes in ${airTime(500, mode).toFixed(1)} s`)
  const levels = mode === 'fast' ? [20, 15, 12, 9, 6, 3] : [15, 9, 6, 3, 0, -3]
  console.log('SNR dB'.padEnd(30) + levels.map((l) => String(l).padStart(6)).join(''))
  for (const [name, options] of Object.entries(rooms)) {
    const row = levels.map((snrDb) => {
      let ok = 0
      for (let seed = 1; seed <= TRIALS; seed++) {
        const heard = room(modulate(text, mode), { ...options, snrDb, seed: seed * 101 })
        const rx = new Receiver((e) => { if (e.type === 'message') ok++ })
        for (let i = 0; i < heard.length; i += 2048) rx.push(heard.subarray(i, i + 2048))
      }
      return `${Math.round((100 * ok) / TRIALS)}%`.padStart(6)
    })
    console.log(name.padEnd(30) + row.join(''))
  }
}
