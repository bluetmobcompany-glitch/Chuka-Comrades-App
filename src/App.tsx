import { useEffect, useState } from 'react'
import { onAuthStateChanged, type User } from 'firebase/auth'
import Landing from './pages/Landing'
import { auth } from './lib/firebase'

export default function App() {
  const [user, setUser] = useState<User | null>(null)
  useEffect(() => {
    if (!auth) return
    return onAuthStateChanged(auth, setUser)
  }, [])
  return <Landing user={user} />
}
