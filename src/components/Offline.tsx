import { useEffect, useState } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'

/** Says when it is safe to switch on airplane mode. */
export function Offline() {
  const [saved, setSaved] = useState(false)
  const { needRefresh: [updateReady], updateServiceWorker } = useRegisterSW()

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    // "ready" resolves once a worker is active, which is after every file is stored.
    void navigator.serviceWorker.ready.then(() => setSaved(true))
  }, [])

  if (updateReady) {
    return <button type="button" className="link" onClick={() => void updateServiceWorker(true)}>Update ready, reload</button>
  }
  return <span role="status">{saved ? 'Saved, works offline' : ''}</span>
}
