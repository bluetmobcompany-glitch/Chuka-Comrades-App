import { useCallback, useEffect, useState } from 'react'
import { onAuthStateChanged, signInWithPopup, signInWithRedirect, type User } from 'firebase/auth'
import Landing from './pages/Landing'
import Soko from './pages/Soko'
import ChukaCity from './pages/ChukaCity'
import LandlordPortal from './pages/LandlordPortal'
import AccommodationManager from './pages/AccommodationManager'
import StudentHostel from './pages/StudentHostel'
import Events from './pages/Events'
import EventDetail from './pages/EventDetail'
import Clubs from './pages/Clubs'
import ClubManager from './pages/ClubManager'
import ClubProfile from './pages/ClubProfile'
import EventOrganiser from './pages/EventOrganiser'
import EventScanner from './pages/EventScanner'
import Preloader from './components/Preloader'
import { auth, googleProvider } from './lib/firebase'
import { supabase } from './lib/supabase'

export default function App() {
  const [user, setUser] = useState<User | null>(null)
  const [authReady, setAuthReady] = useState(!auth)
  const [showPreloader, setShowPreloader] = useState(true)
  const [hash, setHash] = useState(window.location.hash)
  const [accountGate, setAccountGate] = useState<'checking' | 'student' | 'landlord' | 'manager' | 'blocked'>(auth ? 'checking' : 'student')

  useEffect(() => {
    const onHashChange = () => setHash(window.location.hash)
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  useEffect(() => {
    if (!auth) return
    return onAuthStateChanged(auth, nextUser => {
      setUser(nextUser)
      setAccountGate(nextUser ? 'checking' : 'student')
      setAuthReady(true)
    })
  }, [])

  const finishPreloader = useCallback(() => setShowPreloader(false), [])
  useEffect(() => {
    if (!authReady || !user) {
      if (!user) setAccountGate('student')
      return
    }
    let active = true
    async function checkAccountType() {
      if (!supabase) { if (active) setAccountGate('blocked'); return }
      const { data, error } = await supabase.functions.invoke('landlord-onboarding', { body: { action: 'account-check' } })
      if (!active) return
      if (error || data?.error) { setAccountGate('blocked'); return }
      if (data?.account_type === 'manager') {
        setAccountGate('manager')
        if (!window.location.hash.startsWith('#/hostel/manager') && !window.location.hash.startsWith('#/events') && !window.location.hash.startsWith('#/clubs')) window.location.hash = '#/hostel/manager'
      } else if (data?.is_landlord) {
        if (!data.account_matches_user) { setAccountGate('blocked'); return }
        setAccountGate('landlord')
        if (!window.location.hash.startsWith('#/hostel/landlord') && !window.location.hash.startsWith('#/events') && !window.location.hash.startsWith('#/clubs')) window.location.hash = '#/hostel/landlord'
      } else setAccountGate('student')
    }
    void checkAccountType()
    return () => { active = false }
  }, [authReady, user])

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

  if (showPreloader || !authReady || (user && accountGate === 'checking')) {
    return <Preloader ready={authReady} onDone={finishPreloader} />
  }
  if (user && accountGate === 'blocked') return <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24, textAlign: 'center' }}><section><h1>Account access restricted</h1><p>We could not verify this account type, or this landlord email is linked to a different Google account. Student access is disabled. Sign in with the original Google account or contact support.</p><button onClick={() => { void auth?.signOut() }}>Sign out</button></section></main>
  // Events and clubs are open to every authenticated account type, including landlords and managers.
  if (hash.startsWith('#/events/scan')) return <EventScanner user={user} />
  if (hash.startsWith('#/events/view/')) return <EventDetail eventId={hash.slice('#/events/view/'.length).split('?')[0]} />
  if (hash.startsWith('#/events/manage')) return <EventOrganiser user={user} />
  if (hash.startsWith('#/clubs/manage/')) return <ClubManager user={user} clubId={hash.slice('#/clubs/manage/'.length).split('?')[0]} />
  if (hash.startsWith('#/clubs/view/')) return <ClubProfile user={user} slug={hash.slice('#/clubs/view/'.length).split('?')[0]} />
  if (hash.startsWith('#/clubs')) return <Clubs user={user} />
  if (hash.startsWith('#/events')) return <Events user={user} />
  if (hash.startsWith('#/hostel/manager')) {
    if (user && accountGate === 'manager') return <AccommodationManager user={user} onSignIn={signInToChukaCity} />
    if (!user) return <AccommodationManager user={null} onSignIn={signInToChukaCity} />
    return <main style={{minHeight:'100vh',display:'grid',placeItems:'center',padding:24,textAlign:'center'}}><section><h1>Access restricted</h1><p>This profile is available only to the authorised accommodation manager.</p><button onClick={() => { void auth?.signOut(); window.location.hash = '' }}>Sign out</button></section></main>
  }
  if (user && accountGate === 'manager') return <AccommodationManager user={user} onSignIn={signInToChukaCity} />
  if (hash.startsWith('#/hostel/landlord') || (user && accountGate === 'landlord')) {
    return <LandlordPortal user={user} onSignIn={signInToChukaCity} />
  }
  if (hash === '#/hostel' || hash.startsWith('#/hostel/')) return user ? <StudentHostel user={user} /> : <Landing user={null} />
  if (hash.startsWith('#/soko')) return <Soko user={user} />
  if (hash.startsWith('#/chuka-city')) {
    return <ChukaCity user={user} authChecked={authReady} onSignIn={signInToChukaCity} />
  }
  return <Landing user={user} />
}
