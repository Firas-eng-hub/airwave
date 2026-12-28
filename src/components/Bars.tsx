import { useEffect, useRef } from 'react'
import type { AudioEngine } from '../audio/engine.ts'
import { BAND_HIGH, BAND_LOW, SAMPLE_RATE } from '../modem/params.ts'

const COUNT = 64

/** The real sound in Airwave's band, lowest pitch on the left. */
export function Bars({ engine, live }: { engine: AudioEngine; live: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const el = canvas.current!
    const pen = el.getContext('2d')!
    let frame = 0
    const draw = () => {
      const scale = window.devicePixelRatio || 1
      const width = Math.round(el.clientWidth * scale)
      const height = Math.round(el.clientHeight * scale)
      if (el.width !== width || el.height !== height) {
        el.width = width
        el.height = height
      }
      pen.clearRect(0, 0, width, height)
      pen.fillStyle = getComputedStyle(el).color
      const analyser = live ? engine.analyser : null
      const levels = analyser && new Float32Array(analyser.frequencyBinCount)
      if (analyser && levels) analyser.getFloatFrequencyData(levels)
      const slot = width / COUNT
      for (let i = 0; i < COUNT; i++) {
        let peak = -Infinity
        if (levels) {
          const hz = (bar: number) => Math.round(((BAND_LOW + (bar * (BAND_HIGH - BAND_LOW)) / COUNT) / SAMPLE_RATE) * 2048)
          for (let k = hz(i); k < hz(i + 1); k++) peak = Math.max(peak, levels[k])
        }
        const level = Math.max(0, Math.min(1, (peak + 95) / 65))
        const tall = Math.max(3 * scale, level * height)
        pen.fillRect(i * slot + slot * 0.18, height - tall, slot * 0.64, tall)
      }
      if (live) frame = requestAnimationFrame(draw)
    }
    draw()
    const resize = new ResizeObserver(() => { if (!live) draw() })
    resize.observe(el)
    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
    }
  }, [engine, live])

  return <canvas ref={canvas} className="bars" aria-hidden="true" />
}
