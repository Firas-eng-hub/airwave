import { useState, type FormEvent } from 'react'
import { MAX_PAYLOAD, type ModeId } from '../modem/params.ts'
import { SEAL_OVERHEAD, tidyPassword } from '../crypto.ts'
import { airTime } from '../modem/transmit.ts'
import { PasswordField } from './PasswordField.tsx'

const PACES: { id: ModeId; name: string; hint: string }[] = [
  { id: 'fast', name: 'Quick', hint: 'phones side by side' },
  { id: 'steady', name: 'Steady', hint: 'same table' },
  { id: 'robust', name: 'Far', hint: 'across the room' },
]

const seconds = (s: number) => (s < 10 ? `${s.toFixed(1)} s` : s < 90 ? `${Math.round(s)} s` : `${Math.round(s / 60)} min`)

interface Props {
  busy: boolean
  locking: boolean
  password: string
  onPassword: (value: string) => void
  onSend: (text: string, mode: ModeId, simulated: boolean) => Promise<void>
}

/** Below this length, someone with a recording could plausibly guess it. */
const SHORT = 12

export function Composer({ busy, locking, password, onPassword, onSend }: Props) {
  const [text, setText] = useState('')
  const [mode, setMode] = useState<ModeId>('steady')
  const message = text.trim()
  const secret = tidyPassword(password)
  const words = new TextEncoder().encode(message).length
  const size = words && words + (secret ? SEAL_OVERHEAD : 0)
  const over = size - MAX_PAYLOAD
  const ready = size > 0 && over <= 0 && !busy

  const start = (simulated: boolean) => {
    if (!ready) return
    // On a phone the keyboard and the form would hide the sending screen.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    window.scrollTo({ top: 0 })
    void onSend(message, mode, simulated)
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    start(false)
  }

  return (
    <form className="composer" onSubmit={submit}>
      <label className="write">
        <span>Your message</span>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} dir="auto" placeholder="Meet me by the window" />
      </label>
      {over > 0 && <p className="warning" role="alert">Too long by about {over} characters. Split it into two messages.</p>}
      <PasswordField label="Shared password (optional)" value={password} onChange={onPassword}>
        {!secret
          ? 'Without one, anyone nearby running Airwave can read your message.'
          : secret.length < SHORT
            ? 'Easy to guess for someone who records the sound. Three or four random words are much stronger.'
            : 'Messages are locked. Type the same password on the other phone. It is forgotten when you close Airwave.'}
      </PasswordField>
      <fieldset className="paces">
        <legend>How far is the other phone?</legend>
        {PACES.map((pace) => (
          <label key={pace.id}>
            <input type="radio" name="pace" value={pace.id} checked={mode === pace.id} onChange={() => setMode(pace.id)} />
            <strong>{pace.name}</strong>
            <span>{pace.hint}</span>
          </label>
        ))}
      </fieldset>
      <button className="primary" disabled={!ready}>
        {locking ? 'Locking the message' : ready ? `${secret ? 'Lock and send' : 'Send with sound'}, ${seconds(airTime(size, mode))}` : 'Send with sound'}
      </button>
      <p className="hint">
        Turn this phone’s media volume all the way up. No second phone?{' '}
        <button type="button" className="link" disabled={!ready} onClick={() => start(true)}>
          Send it through a simulated room
        </button>
      </p>
    </form>
  )
}
