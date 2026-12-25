import { useEffect, useState } from 'react'
import { onAuthStateChanged, type User } from 'firebase/auth'
import Landing from './pages/Landing'
import MyClass from './pages/MyClass'
import { auth } from './lib/firebase'

export default function App() {
  const [user, setUser] = useState<User | null>(null)
  const [hash, setHash] = useState(window.location.hash)
  useEffect(() => {
    if (!auth) return
    return onAuthStateChanged(auth, setUser)
  }, [])
  useEffect(() => {
    const update = () => setHash(window.location.hash)
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])
  if (hash.startsWith('#/my-class')) {
    return <MyClass user={user} onBack={() => { window.location.hash = '#home' }} onEditClass={() => { window.location.hash = '#/edit-profile' }} />
  }
  return <Landing user={user} />
}
