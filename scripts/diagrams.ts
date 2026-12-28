/** Draws the README's figures from the real modem output. Run: npm run diagrams */
import { writeFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'
import { FFT } from '../src/modem/fft.ts'
import { modulate } from '../src/modem/transmit.ts'

const INK = '#0b1640'
const COBALT = '#1c3fc4'
const YELLOW = '#ffc928'
const SKY = '#d9e4ff'

const svg = (width: number, height: number, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" font-family="Archivo, Helvetica, Arial, sans-serif" font-size="15" fill="${INK}"><path fill="#fff" d="M0 0h${width}v${height}H0z"/>${body}</svg>\n`
const text = (x: number, y: number, s: string, more = '') => `<text x="${x}" y="${y}" ${more}>${s}</text>`
const box = (x: number, y: number, w: number, h: number, fill: string, more = '') =>
  `<rect x="${x.toFixed(1)}" y="${y}" width="${w.toFixed(1)}" height="${h}" fill="${fill}" ${more}/>`

function png(width: number, height: number, rgb: Uint8Array): Buffer {
  const chunk = (type: string, data: Uint8Array) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  head.set([8, 2, 0, 0, 0], 8)
  const rows = Buffer.alloc(height * (width * 3 + 1))
  for (let y = 0; y < height; y++) rows.set(rgb.subarray(y * width * 3, (y + 1) * width * 3), y * (width * 3 + 1) + 1)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', new Uint8Array(0))])
}

/** A spectrogram of "hello" in Steady mode, with each part labelled to scale. */
function burst(): string {
  const wave = modulate(new TextEncoder().encode('hello'), 'steady')
  const size = 1024
  const hop = 96
  const bins = 192
  const fft = new FFT(size)
  const columns = Math.floor(wave.length / hop)
  const level = new Float64Array(columns * bins)
  let top = 0
  for (let c = 0; c < columns; c++) {
    const re = new Float64Array(size)
    const im = new Float64Array(size)
    for (let n = 0; n < size; n++) re[n] = (wave[c * hop + n - size / 2] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * n) / size))
    fft.forward(re, im)
    for (let k = 0; k < bins; k++) top = Math.max(top, (level[c * bins + k] = Math.hypot(re[k], im[k])))
  }
  const rgb = new Uint8Array(columns * bins * 3)
  const from = [11, 22, 64]
  const to = [255, 201, 40]
  for (let c = 0; c < columns; c++) {
    for (let k = 0; k < bins; k++) {
      const db = 20 * Math.log10(level[c * bins + k] / top + 1e-9)
      const v = Math.max(0, Math.min(1, (db + 42) / 36))
      for (let i = 0; i < 3; i++) rgb[((bins - 1 - k) * columns + c) * 3 + i] = from[i] + (to[i] - from[i]) * v
    }
  }
  const left = 70
  const wide = 900
  const tall = 300
  const y0 = 60
  const x = (ms: number) => left + (ms / ((columns * hop) / 48)) * wide
  const hz = (k: number) => y0 + tall - (k / 9) * tall
  const chirp = 4096 / 48
  const start = chirp + 512 / 48
  const symbol = 2048 / 48
  const parts: [string, string, number, number, string][] = [
    ['Chirp', '85 ms', 0, chirp, YELLOW],
    ['Training', '4 symbols', start, start + 4 * symbol, SKY],
    ['Header', '8 symbols', start + 4 * symbol, start + 12 * symbol, COBALT],
    ['“hello”', '4 symbols', start + 12 * symbol, start + 16 * symbol, YELLOW],
  ]
  let out = text(left, 32, 'The word “hello” as sound (Steady mode)', 'font-size="19" font-weight="700"')
  out += `<image x="${left}" y="${y0}" width="${wide}" height="${tall}" preserveAspectRatio="none" href="data:image/png;base64,${png(columns, bins, rgb).toString('base64')}"/>`
  for (const k of [0, 1.5, 7.5]) out += text(left - 10, hz(k) + 5, k ? `${k} kHz` : '0', 'text-anchor="end" font-size="13"')
  for (const [name, size, a, b, fill] of parts) {
    out += box(x(a) + 1, y0 + tall + 12, x(b) - x(a) - 2, 44, fill)
    const more = `text-anchor="middle" fill="${fill === COBALT ? '#fff' : INK}"`
    out += text((x(a) + x(b)) / 2, y0 + tall + 31, name, `${more} font-weight="700"`)
    out += text((x(a) + x(b)) / 2, y0 + tall + 48, size, `${more} font-size="12"`)
  }
  for (const ms of [0, 200, 400, 600]) out += text(x(ms), y0 + tall + 78, `${ms} ms`, 'font-size="13"')
  out += text(left + wide, y0 + tall + 78, '779 ms', 'font-size="13" text-anchor="end"')
  return svg(1000, 455, out)
}

/** How one tone carries one bit, and what the receiver plots. */
function phase(): string {
  const sine = (x: number, y: number, sign: number) => {
    let d = ''
    for (let i = 0; i <= 200; i++) d += `${i ? 'L' : 'M'}${(x + i * 1.3).toFixed(1)} ${(y - sign * 38 * Math.sin((i / 200) * 6 * Math.PI)).toFixed(1)}`
    return `<path d="${d}" fill="none" stroke="${COBALT}" stroke-width="4" stroke-linejoin="round"/>`
  }
  const wave = (x: number, sign: number, title: string) =>
    text(x, 40, title, 'font-size="19" font-weight="700"') +
    `<path d="M${x} 120h260" stroke="${INK}" stroke-opacity=".25" stroke-width="2"/>` + sine(x, 120, sign) +
    text(x, 200, sign > 0 ? 'The wave starts by going up' : 'Same tone, flipped upside down')
  let out = wave(40, 1, 'Bit 0') + wave(360, -1, 'Bit 1')
  out += text(700, 40, 'What the receiver plots', 'font-size="19" font-weight="700"')
  out += `<path d="M700 125h240M820 60v130" stroke="${INK}" stroke-opacity=".3" stroke-width="2"/>`
  const dots = [[-3, 6], [9, -8], [-11, -4], [5, 13], [14, 3], [-7, -14], [1, -2], [-14, 9]]
  for (const [dx, dy] of dots) {
    out += `<circle cx="${760 + dx}" cy="${125 + dy}" r="5" fill="${COBALT}"/><circle cx="${880 - dx}" cy="${125 - dy}" r="5" fill="${COBALT}"/>`
  }
  out += text(760, 175, '1', 'text-anchor="middle" font-weight="700"') + text(880, 175, '0', 'text-anchor="middle" font-weight="700"')
  out += text(700, 215, 'One dot per tone. Noise spreads them.', 'font-size="14"')
  return svg(1000, 235, out)
}

/** Why the guard interval keeps echoes harmless. */
function echo(): string {
  const left = 170
  const guard = 165
  const read = 165
  const row = (y: number, label: string, delay: number, faint: boolean) => {
    let out = text(left - 16, y + 32, label, 'text-anchor="end" font-weight="700"')
    ;['Symbol 1', 'Symbol 2'].forEach((name, i) => {
      const x = left + delay + i * (guard + read)
      const fill = i ? YELLOW : SKY
      out += box(x + 1, y, guard + read - 2, 52, fill, faint ? 'opacity=".55"' : '')
      out += text(x + (faint ? 100 : 18), y + 32, name)
    })
    return out
  }
  const second = left + guard + read
  let out = text(left, 34, 'The receiver waits for echoes of symbol 1 to end before it reads symbol 2', 'font-size="19" font-weight="700"')
  out += row(75, 'Direct sound', 0, false) + row(145, 'Echo off a wall', 95, true)
  out += box(second + 1, 215, guard - 2, 46, '#fff', `stroke="${INK}" stroke-width="2" stroke-dasharray="6 5"`)
  out += text(second + guard / 2, 243, 'Guard, ignored', 'text-anchor="middle"')
  out += box(second + guard + 1, 215, read - 2, 46, COBALT)
  out += text(second + guard + read / 2, 243, 'Read here', 'text-anchor="middle" fill="#fff" font-weight="700"')
  out += text(left - 16, 243, 'Receiver', 'text-anchor="end" font-weight="700"')
  out += `<path d="M${second + guard} 62V215" stroke="${COBALT}" stroke-width="2" stroke-dasharray="5 5"/>`
  out += text(second, 290, '21.3 ms', 'font-size="13"') + text(second + guard, 290, '21.3 ms', 'font-size="13"')
  return svg(1000, 310, out)
}

for (const [name, draw] of Object.entries({ burst, phase, echo })) {
  writeFileSync(new URL(`../docs/${name}.svg`, import.meta.url), draw())
}
