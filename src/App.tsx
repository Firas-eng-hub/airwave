import { useEffect } from 'react'
import { Bars } from './components/Bars.tsx'
import { Composer } from './components/Composer.tsx'
import { Details } from './components/Details.tsx'
import { Inbox } from './components/Inbox.tsx'
import { Offline } from './components/Offline.tsx'
import { useAirwave } from './useAirwave.ts'

const FIELD = { idle: '#d9e4ff', listening: '#1c3fc4', sending: '#ffc928' }

export function App() {
  const air = useAirwave()
  const { listening, incoming, outgoing, messages, problem } = air
  const state = outgoing ? 'sending' : listening === 'on' ? 'listening' : 'idle'

  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', FIELD[state])
  }, [state])

  return (
    <div className="app" data-state={state}>
      <main className="field">
        <header>
          <h1>Airwave</h1>
          <Offline />
        </header>

        <div className="stage">
          {outgoing ? (
            <>
              <h2>{outgoing.simulated ? 'Crossing a simulated room' : 'Sending'}</h2>
              <p className="words long" dir="auto">{outgoing.text}</p>
              <div className="track" key={outgoing.seconds}><i style={{ animationDuration: `${outgoing.seconds}s` }} /></div>
              <button type="button" className="secondary" onClick={air.cancel}>Stop</button>
            </>
          ) : incoming ? (
            <>
              <h2>Hearing a message</h2>
              <div className="track" role="progressbar" aria-label="Receiving" aria-valuemin={0} aria-valuemax={100}
                aria-valuenow={Math.round((100 * incoming.done) / incoming.total)}>
                <i style={{ transform: `scaleX(${incoming.done / incoming.total})` }} />
              </div>
              <p>Keep both phones still.</p>
            </>
          ) : listening === 'on' ? (
            <>
              <h2>Listening</h2>
              <p>Ask the other phone to send. Point its speaker this way.</p>
              <button type="button" className="secondary" onClick={air.stop}>Stop listening</button>
            </>
          ) : (
            <>
              <h2>Send words through the air</h2>
              <p>Open Airwave on two phones. One listens, the other sends. No internet, no Bluetooth, only sound.</p>
              <button type="button" className="primary" disabled={listening === 'starting'} onClick={() => void air.listen()}>
                {listening === 'starting' ? 'Waiting for the microphone' : 'Start listening'}
              </button>
            </>
          )}
          {problem && <p className="problem" role="alert">{problem}</p>}
        </div>

        <Inbox messages={messages} onUnlock={air.unlock} />
        <Bars engine={air.engine} live={state !== 'idle'} />
      </main>

      <section className="desk" aria-label="Send a message">
        <Composer
          busy={!!outgoing || !!incoming || air.locking} locking={air.locking}
          password={air.password} onPassword={air.setPassword} onSend={air.send}
        />
        <Details last={messages[0]} points={air.points} version={incoming?.done ?? messages.length} report={air.report} />
      </section>
    </div>
  )
}
