import { useCallback, useEffect, useState } from 'react'
import { onAuthStateChanged, signInWithPopup, signInWithRedirect, type User } from 'firebase/auth'
import Landing from './pages/Landing'
import Soko from './pages/Soko'
import ChukaCity from './pages/ChukaCity'
import LandlordPortal from './pages/LandlordPortal'
import Preloader from './components/Preloader'
import { auth, googleProvider } from './lib/firebase'

export default function App() {
  const [user, setUser] = useState<User | null>(null)
  const [authReady, setAuthReady] = useState(!auth)
  const [showPreloader, setShowPreloader] = useState(true)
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

  const finishPreloader = useCallback(() => setShowPreloader(false), [])

  async function signInToChukaCity() {
    if (!auth) throw new Error('Google sign-in is not configured. Please contact the Chuka Comrades team.')
    try {
      await signInWithPopup(auth, googleProvider)
    } catch (cause) {
      if ((cause as { code?: string }).code === 'auth/popup-blocked') {
        await signInWithRedirect(auth, googleProvider)
        return
      }
      throw cause
    }
  }

  if (showPreloader || !authReady) {
    return <Preloader ready={authReady} onDone={finishPreloader} />
  }
  if (hash.startsWith('#/hostel/landlord')) {
    return <LandlordPortal user={user} onSignIn={signInToChukaCity} />
  }
  if (hash.startsWith('#/soko')) return <Soko user={user} />
  if (hash.startsWith('#/chuka-city')) {
    return <ChukaCity user={user} authChecked={authReady} onSignIn={signInToChukaCity} />
  }
  return <Landing user={user} />
}
