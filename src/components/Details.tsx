import { useState, type RefObject } from 'react'
import type { Message } from '../useAirwave.ts'
import { Constellation } from './Constellation.tsx'

interface Props {
  last: Message | undefined
  points: RefObject<Float32Array>
  version: unknown
  report: () => string
}

export function Details({ last, points, version, report }: Props) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    await navigator.clipboard.writeText(report())
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  return (
    <details className="hood">
      <summary>See inside the signal</summary>
      <div className="hood-body">
        <Constellation points={points} version={version} />
        <div>
          <p>
            A message is split across 128 tones between 1.5 and 7.5 kHz. Each dot is one tone as it was decoded: tight
            clusters mean a clean signal, a cloud means noise and echo.
          </p>
          {last ? (
            <dl>
              <div><dt>Signal above noise</dt><dd>{last.snrDb.toFixed(0)} dB</dd></div>
              <div><dt>Bits repaired</dt><dd>{last.repaired} of {last.codedBits}</dd></div>
              <div><dt>Clock difference</dt><dd>{Math.round(last.driftPpm)} ppm</dd></div>
            </dl>
          ) : <p>Receive a message to see its numbers here.</p>}
          <button type="button" className="link" onClick={() => void copy()}>{copied ? 'Report copied' : 'Copy a test report'}</button>
        </div>
      </div>
    </details>
  )
}
