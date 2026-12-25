import { useCallback, useEffect, useRef, useState } from 'react'
import type { User } from 'firebase/auth'
import { supabase } from '../lib/supabase'
import { firebaseAuthErrorMessage } from '../lib/firebase'
import GoogleSignInButton from '../components/GoogleSignInButton'
import './ChukaCity.css'

const GAME_URL = `${import.meta.env.BASE_URL}chuka-city/index.html`

type Props = { user: User | null; authChecked: boolean; onSignIn: () => Promise<void> }
type PaymentResponse = { has_access?: boolean; access?: { paid_at?: string }; authorization_url?: string; error?: string }

export default function ChukaCity({ user, authChecked, onSignIn }: Props) {
  const frameRef = useRef<HTMLIFrameElement>(null)
  const [checking, setChecking] = useState(false)
  const [hasAccess, setHasAccess] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const invoke = useCallback(async (action: string, reference?: string) => {
    if (!supabase || !user) throw new Error('Chuka City payment service is unavailable. Please refresh and try again.')
    const { data, error: invokeError } = await supabase.functions.invoke('chuka-city-access', {
      body: { action, ...(reference ? { reference } : {}) },
    })
    if (invokeError) throw new Error(data?.error || invokeError.message || 'Could not contact the payment service.')
    if (data?.error) throw new Error(data.error)
    return data as PaymentResponse
  }, [user])

  useEffect(() => {
    if (!user) { setHasAccess(false); return }
    const callbackQuery = window.location.hash.split('?')[1] || ''
    const callbackParams = new URLSearchParams(callbackQuery)
    const callbackReference = callbackParams.get('reference') || callbackParams.get('trxref')
    if (callbackReference?.startsWith('chuka-city-')) { setChecking(false); return }
    let active = true
    setChecking(true)
    setError('')
    void invoke('status').then(data => {
      if (active) setHasAccess(Boolean(data.has_access))
    }).catch(cause => {
      if (active) setError(cause instanceof Error ? cause.message : 'Could not check Chuka City access.')
    }).finally(() => { if (active) setChecking(false) })
    return () => { active = false }
  }, [user, invoke])

  useEffect(() => {
    if (!user) return
    const query = window.location.hash.split('?')[1] || ''
    const params = new URLSearchParams(query)
    const reference = params.get('reference') || params.get('trxref')
    if (!reference || !reference.startsWith('chuka-city-')) return
    let active = true
    setBusy(true)
    setNotice('Confirming your KSh 50 payment…')
    void invoke('verify', reference).then(data => {
      if (!active) return
      if (data.has_access) {
        setHasAccess(true)
        setNotice('Payment confirmed. Chuka City is unlocked on your account.')
        window.history.replaceState(null, '', window.location.pathname + window.location.search + '#/chuka-city')
      }
    }).catch(cause => {
      if (active) setError(cause instanceof Error ? cause.message : 'Payment confirmation is pending. Try again.')
    }).finally(() => { if (active) setBusy(false) })
    return () => { active = false }
  }, [user, hasAccess, invoke])

  const sendIdentity = useCallback(() => {
    if (!user || !frameRef.current?.contentWindow) return
    const gameOrigin = new URL(GAME_URL, window.location.href).origin
    void user.getIdToken().then(idToken => {
      frameRef.current?.contentWindow?.postMessage({
        type: 'CHUKA_CITY_IDENTITY',
        uid: user.uid,
        accountName: user.displayName || user.email?.split('@')[0] || 'Comrade',
        idToken,
        supabaseAnonKey: import.meta.env.VITE_SUPABASE_ANON_KEY,
      }, gameOrigin)
    }).catch(() => setError('Could not verify your Google session. Please refresh and sign in again.'))
  }, [user])

  async function startPayment() {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const data = await invoke('initialize')
      if (data.has_access) { setHasAccess(true); return }
      if (!data.authorization_url) throw new Error('Paystack did not return a checkout link.')
      window.location.assign(data.authorization_url)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not start payment.')
      setBusy(false)
    }
  }

  async function handleGoogleSignIn() {
    setError('')
    try { await onSignIn() }
    catch (cause) { setError(firebaseAuthErrorMessage(cause)) }
  }

  if (!authChecked) return <main className="city-access-page" aria-live="polite">Loading your Chuka account…</main>

  if (!user) return (
    <main className="city-access-page">
      <section className="city-access-card">
        <div className="city-access-kicker">CHUKA COMRADES PRESENTS</div>
        <h1>CHUKA CITY <span>001</span></h1>
        <p>Sign in with Google to claim your player identity, unlock your game access and save your progress to your Chuka account.</p>
        <GoogleSignInButton onClick={() => void handleGoogleSignIn()} />
        {error && <p className="city-error" role="alert">{error}</p>}
        <a href={`${import.meta.env.BASE_URL}#home`}>Back to Chuka Comrades</a>
      </section>
    </main>
  )

  if (checking) return <main className="city-access-page" aria-live="polite">Checking your Chuka City access…</main>

  if (!hasAccess) return (
    <main className="city-access-page">
      <section className="city-access-card">
        <div className="city-access-kicker">YOUR CAMPUS. YOUR WORLD.</div>
        <h1>CHUKA CITY <span>001</span></h1>
        <div className="city-price">KSh 50 <small>one-time access</small></div>
        <p>Unlock Chuka City with one payment linked to your Google account. Pay once and return to the game whenever you want using the same account.</p>
        <button className="city-pay-button" type="button" onClick={() => void startPayment()} disabled={busy}>
          {busy ? 'Connecting to Paystack…' : 'Unlock Chuka City · KSh 50'}
        </button>
        <p className="city-payment-note">Secure checkout powered by Paystack. Access activates only after payment is verified.</p>
        {notice && <p className="city-notice" role="status">{notice}</p>}
        {error && <p className="city-error" role="alert">{error}</p>}
        <a href={`${import.meta.env.BASE_URL}#home`}>Back to Chuka Comrades</a>
      </section>
    </main>
  )

  return (
    <main className="city-game-page">
      <iframe ref={frameRef} className="city-game-frame" src={GAME_URL} title="Chuka City 001"
        onLoad={sendIdentity} allow="fullscreen; autoplay; gamepad" allowFullScreen />
    </main>
  )
}
