import { useId, useState, type ReactNode } from 'react'

interface Props {
  label: string
  value: string
  onChange: (value: string) => void
  children?: ReactNode
}

/** A password box with a Show button: both people have to type exactly the same thing. */
export function PasswordField({ label, value, onChange, children }: Props) {
  const id = useId()
  const [shown, setShown] = useState(false)
  return (
    <div className="secret">
      <label htmlFor={id}>{label}</label>
      <div className="secret-box">
        <input
          id={id} type={shown ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)}
          autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-describedby={children ? `${id}-hint` : undefined}
        />
        <button type="button" className="link" aria-pressed={shown} onClick={() => setShown(!shown)}>{shown ? 'Hide' : 'Show'}</button>
      </div>
      {children && <p id={`${id}-hint`} className="hint">{children}</p>}
    </div>
  )
}
