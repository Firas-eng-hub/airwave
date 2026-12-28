import { useState, type FormEvent } from 'react'
import type { ModeId } from '../modem/params.ts'
import type { Message } from '../useAirwave.ts'
import { PasswordField } from './PasswordField.tsx'

export const PACE_NAMES: Record<ModeId, string> = { fast: 'Quick', steady: 'Steady', robust: 'Far' }

type Unlock = (message: Message, password: string) => Promise<boolean>

function Locked({ message, onUnlock }: { message: Message; onUnlock: Unlock }) {
  const [attempt, setAttempt] = useState('')
  const [state, setState] = useState<'idle' | 'trying' | 'wrong'>('idle')
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!attempt.trim() || state === 'trying') return
    setState('trying')
    const opened = await onUnlock(message, attempt).catch(() => false)
    if (!opened) setState('wrong')
  }
  return (
    <form className="locked" onSubmit={(e) => void submit(e)}>
      <p className="words">Locked message</p>
      <PasswordField label="Password from the sender" value={attempt} onChange={(value) => { setAttempt(value); setState('idle') }} />
      {state === 'wrong' && <p className="problem" role="alert">That password doesn’t open this message. Check it with the sender, letter by letter.</p>}
      <button className="secondary" disabled={!attempt.trim() || state === 'trying'}>{state === 'trying' ? 'Unlocking' : 'Unlock'}</button>
    </form>
  )
}

function Entry({ message, onUnlock }: { message: Message; onUnlock: Unlock }) {
  const [copied, setCopied] = useState(false)
  const { text } = message
  const copy = async () => {
    await navigator.clipboard.writeText(text!)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  return (
    <li>
      {text === null
        ? <Locked message={message} onUnlock={onUnlock} />
        : <p className={text.length > 90 ? 'words long' : 'words'} dir="auto">{text}</p>}
      <p className="facts">
        {message.at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}, sent with {PACE_NAMES[message.mode]}.{' '}
        {message.sealed ? (text === null ? '' : 'Opened with the password. ') : 'Not locked. '}
        {message.repaired === 0 ? 'Every bit arrived intact.' : `${message.repaired} of ${message.codedBits} bits repaired.`}{' '}
        {text !== null && <button type="button" className="link" onClick={() => void copy()}>{copied ? 'Copied' : 'Copy'}</button>}
      </p>
    </li>
  )
}

export function Inbox({ messages, onUnlock }: { messages: Message[]; onUnlock: Unlock }) {
  return (
    <ol className="inbox" aria-live="polite" aria-label="Received messages">
      {messages.map((message) => <Entry key={message.id} message={message} onUnlock={onUnlock} />)}
    </ol>
  )
}
