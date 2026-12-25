import { useEffect, useState } from 'react'
import { onAuthStateChanged, type User } from 'firebase/auth'
import Landing from './pages/Landing'
import Soko from './pages/Soko'
import { auth } from './lib/firebase'

export default function App() {
  const [user, setUser] = useState<User | null>(null)
  const [authReady, setAuthReady] = useState(!auth)
  const [hash, setHash] = useState(window.location.hash)

  useEffect(() => {
    const onHashChange = () => setHash(window.location.hash)
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  useEffect(() => {
    if (!auth) return
    return onAuthStateChanged(auth, nextUser => {
      setUser(nextUser)
      setAuthReady(true)
    })
  }, [])

  if (!authReady) return <div className="app-loading" role="status">Loading Chuka Comrades…</div>
  if (hash.startsWith('#/soko')) return <Soko user={user} />
  return <Landing user={user} />
}
