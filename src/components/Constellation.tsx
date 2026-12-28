import { useEffect, useRef, type RefObject } from 'react'

/** Each dot is one tone as decoded. Tight clusters mean a clean signal. */
export function Constellation({ points, version }: { points: RefObject<Float32Array>; version: unknown }) {
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const el = canvas.current!
    const pen = el.getContext('2d')!
    const size = 320
    el.width = size
    el.height = size
    const style = getComputedStyle(el)
    pen.strokeStyle = style.borderColor
    pen.lineWidth = 2
    pen.beginPath()
    pen.moveTo(size / 2, 0)
    pen.lineTo(size / 2, size)
    pen.moveTo(0, size / 2)
    pen.lineTo(size, size / 2)
    pen.stroke()
    pen.fillStyle = style.color
    const dots = points.current
    for (let i = 0; i < dots.length; i += 2) {
      const x = size / 2 + Math.max(-1.9, Math.min(1.9, dots[i])) * (size / 4)
      const y = size / 2 - Math.max(-1.9, Math.min(1.9, dots[i + 1])) * (size / 4)
      pen.beginPath()
      pen.arc(x, y, 4, 0, 2 * Math.PI)
      pen.fill()
    }
  }, [points, version])

  return <canvas ref={canvas} className="constellation" role="img" aria-label="Decoded tones of the last symbol received" />
}
