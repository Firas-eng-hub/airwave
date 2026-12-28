import { useState } from 'react'
import type { ModeId } from '../modem/params.ts'
import type { Message } from '../useAirwave.ts'

export const PACE_NAMES: Record<ModeId, string> = { fast: 'Quick', steady: 'Steady', robust: 'Far' }

function Entry({ message }: { message: Message }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    await navigator.clipboard.writeText(message.text)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  return (
    <li>
      <p className={message.text.length > 90 ? 'words long' : 'words'} dir="auto">{message.text}</p>
      <p className="facts">
        {message.at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}, sent with {PACE_NAMES[message.mode]}.{' '}
        {message.repaired === 0 ? 'Every bit arrived intact.' : `${message.repaired} of ${message.codedBits} bits repaired.`}{' '}
        <button type="button" className="link" onClick={() => void copy()}>{copied ? 'Copied' : 'Copy'}</button>
      </p>
    </li>
  )
}

export function Inbox({ messages }: { messages: Message[] }) {
  return (
    <ol className="inbox" aria-live="polite" aria-label="Received messages">
      {messages.map((message) => <Entry key={message.id} message={message} />)}
    </ol>
  )
}
