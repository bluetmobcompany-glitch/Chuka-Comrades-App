import { useCallback, useState, type FormEvent } from 'react'
import { createUserWithEmailAndPassword, sendEmailVerification, sendPasswordResetEmail, signInWithEmailAndPassword, signInWithPopup, signInWithRedirect, signOut, type User } from 'firebase/auth'
import {
  BriefcaseBusiness, CalendarDays, ChevronDown, Download, Eye, EyeOff, Gamepad2, House, MapPin, MessageCircle, ShoppingBag, Trophy, UserRound,
} from 'lucide-react'
import { auth, firebaseReady, firebaseAuthErrorMessage, googleProvider, missingFirebaseConfig } from '../lib/firebase'
import { markSignedOut } from '../lib/session'
import Avatar from '../components/Avatar'
import StudentProfileEditor from '../components/StudentProfileEditor'
import GoogleSignInButton from '../components/GoogleSignInButton'
import MyClassCard from '../components/MyClassCard'
import ClassDashboard from '../components/ClassDashboard'
import ChukaHubAccess from '../components/ChukaHubAccess'
import type { StudentClassProfile } from '../lib/profile'
import { useInstall } from '../lib/install'
import './Landing.css'

const BASE = import.meta.env.BASE_URL

export default function Landing({ user }: { user: User | null }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [authOpen, setAuthOpen] = useState(false)
  const [profileEditorOpen, setProfileEditorOpen] = useState(false)
  const [communityMenuOpen, setCommunityMenuOpen] = useState(false)
  const [accountRole, setAccountRole] = useState<'Student' | 'Landlord' | 'Lecturer' | 'Accommodation officer'>('Student')
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [studentClass, setStudentClass] = useState<StudentClassProfile | null>(null)
  const [classDashboardOpen, setClassDashboardOpen] = useState(true)
  const updateStudentClass = useCallback((profile: StudentClassProfile | null) => {
    setStudentClass(profile)
    if (profile) setClassDashboardOpen(true)
  }, [])
  const { installed, canInstall, install } = useInstall()

  async function handleSignIn() {
    if (!auth || !firebaseReady) {
      setError(`Google sign-in is not configured. Missing Firebase settings: ${missingFirebaseConfig.join(', ') || 'Firebase initialization'}. Add these as GitHub Actions repository secrets and redeploy.`)
      return
    }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await signInWithPopup(auth, googleProvider)
      setAuthOpen(false)
      setPassword('')
      setConfirmPassword('')
      window.location.hash = accountRole === 'Landlord' ? '#/hostel/landlord' : '#/dashboard'
    } catch (cause) {
      const code = (cause as { code?: string }).code
      if (code === 'auth/popup-blocked') {
        try {
          await signInWithRedirect(auth, googleProvider)
          return
        } catch (redirectCause) {
          setError(firebaseAuthErrorMessage(redirectCause))
        }
      } else {
        setError(firebaseAuthErrorMessage(cause))
      }
    } finally {
      setBusy(false)
    }
  }

  async function handleEmailAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!auth) { setError('Firebase sign-in is not configured.'); return }
    if (authMode === 'signup' && password !== confirmPassword) { setError('Passwords do not match.'); return }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      if (authMode === 'signup') {
        const credential = await createUserWithEmailAndPassword(auth, email.trim(), password)
        await sendEmailVerification(credential.user)
        setPassword('')
        setConfirmPassword('')
        setAuthOpen(false)
        setNotice('Your account has been created. Please verify your email using the link we sent.')
        window.location.hash = '#/dashboard'
      } else {
        const credential = await signInWithEmailAndPassword(auth, email.trim(), password)
        await credential.user.reload()
        if (!credential.user.emailVerified) {
          await sendEmailVerification(credential.user)
          await signOut(auth)
          setNotice('Please verify your email before continuing. We have sent you a new verification link.')
          setPassword('')
          return
        }
        setAuthOpen(false)
        setPassword('')
        setConfirmPassword('')
        window.location.hash = accountRole === 'Landlord' ? '#/hostel/landlord' : '#/dashboard'
      }
    } catch (cause) {
      const code = (cause as { code?: string }).code
      setError(code === 'auth/email-already-in-use' ? 'An account already uses this email. Sign in instead.' : code === 'auth/invalid-credential' ? 'Email or password is incorrect.' : code === 'auth/weak-password' ? 'Choose a password with at least 6 characters.' : (cause as Error).message || 'Could not complete sign-in.')
    } finally { setBusy(false) }
  }

  async function handleForgotPassword() {
    if (!auth || !email.trim()) {
      setError('Enter your email address first, then choose Forgot password.')
      return
    }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await sendPasswordResetEmail(auth, email.trim())
      setNotice('If an account exists for this email, a password reset link has been sent. Check your inbox and spam folder.')
    } catch (cause) {
      setError(firebaseAuthErrorMessage(cause))
    } finally { setBusy(false) }
  }

  async function handleSignOut() {
    if (!auth) return
    setBusy(true)
    try {
      markSignedOut()
      await signOut(auth)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="landing" id="home">
      <header className="lp-header">
        <a className="lp-brand" href="#home" aria-label="Chuka Comrades home">
          <span className="lp-brand-crest"><img src={`${BASE}chukalogo.png`} alt="Chuka University crest" /></span>
          <span className="lp-brand-copy">
            <strong>Chuka Comrades</strong>
            <small>Student campus app</small>
          </span>
        </a>
        {user ? (
          <div className="lp-user-menu">
            <button className="lp-profile-avatar-trigger" type="button" onClick={() => setProfileEditorOpen(true)} aria-label="Edit your profile" title="Edit your profile"><Avatar src={user.photoURL} name={user.displayName} email={user.email} size={38} /></button>
            <div className="lp-community-menu">
              <button
                className="lp-community-trigger"
                type="button"
                aria-label="Open Chuka Comrades community menu"
                aria-expanded={communityMenuOpen}
                aria-haspopup="true"
                onClick={() => setCommunityMenuOpen((open) => !open)}
              >
                <img src="https://raw.githubusercontent.com/bluetmobcompany-glitch/Chuka-Comrades-App/main/public/communitylogo.png" alt="" />
                <ChevronDown size={14} aria-hidden="true" />
              </button>
              {communityMenuOpen && (
                <nav className="lp-community-dropdown" aria-label="Chuka Comrades services">
                  <a href="#/attachment" onClick={() => setCommunityMenuOpen(false)}>Attachment</a>
                  <a href="#/hostel" onClick={() => setCommunityMenuOpen(false)}>Hostel</a>
                  <a className="lp-community-soko-link" href="#/soko" onClick={() => setCommunityMenuOpen(false)}><img src={`${BASE}soko-logo.svg`} alt="" aria-hidden="true" /><span>Soko</span></a>
                  <a href="#/cpl" onClick={() => setCommunityMenuOpen(false)}>CPL</a>
                  <a href="#/chat" onClick={() => setCommunityMenuOpen(false)}>Chuka Chat</a>
                  <a href="#community" onClick={() => setCommunityMenuOpen(false)}>Events &amp; Clubs</a>
                  <a href="#/ozone" onClick={() => setCommunityMenuOpen(false)}>Chuka O Zone</a>
                  <a className="lp-community-city-link" href="#/chuka-city" onClick={() => setCommunityMenuOpen(false)}><img src={`${BASE}chuka-city.jpeg`} alt="" aria-hidden="true" /><span>Chuka City</span></a>
                </nav>
              )}
            </div>
            <button className="lp-btn lp-btn-soft" onClick={handleSignOut} disabled={busy}>Sign out</button>
          </div>
        ) : (
          <label className="lp-role-picker"><span className="lp-role-caption">Account type</span>
            <span className="lp-role-control"><UserRound size={16} aria-hidden="true" />
            <select aria-label="Choose account type" value={accountRole} onChange={(event) => setAccountRole(event.target.value as typeof accountRole)}>
              <option>Student</option><option>Landlord</option><option>Lecturer</option><option>Accommodation officer</option>
            </select>
            <ChevronDown size={15} aria-hidden="true" /></span>
          </label>
        )}
      </header>

      <main>
        {!user && <section id="community" className="landing-chat-logo" aria-label="Chuka community apps">
          <a href="#/chuka-city" aria-label="Open Chuka City game" title="Open Chuka City"><img src={`${BASE}chuka-city.jpeg`} alt="Chuka City" /></a>
        </section>}

        <section className={`student-section${user ? ' student-dashboard-view' : ''}`} id="campus">
          <div className="student-helper-card">
            <span className="student-helper-kicker">{user ? 'STUDENT DASHBOARD' : 'YOUR STUDENT SPACE'}</span>
            <h2>{user ? `Welcome, ${user.displayName || 'Comrade'}` : `Chuka Comrades ${accountRole}`}</h2>
            <p>{user ? studentClass ? 'Your class profile is ready. Your campus learning space starts here.' : 'Your account is ready. Complete your student details to unlock your class dashboard.' : `Sign in to set up your ${accountRole.toLowerCase()} space and get started.`}</p>
            {!user && <><GoogleSignInButton onClick={() => { setAuthMode('signin'); void handleSignIn() }} disabled={busy} label="Continue with Google" />{error && <p className="lp-error" role="alert">{error}</p>}{notice && <p className="auth-notice" role="status">{notice}</p>}<button className="student-helper-signup" type="button" onClick={() => { if (accountRole === 'Landlord') { window.location.hash = '#/hostel/landlord'; return; } setAuthMode('signup'); setError(''); setNotice(''); setAuthOpen(true); }}>Sign up as {accountRole.toLowerCase()} today</button></>}
          </div>
          {user && <ChukaHubAccess>
            <MyClassCard user={user} onSignIn={() => setAuthOpen(true)} onClassChange={updateStudentClass} onOpenClass={() => setClassDashboardOpen(true)} />
            {studentClass && classDashboardOpen && <ClassDashboard profile={studentClass} onEditProfile={() => setProfileEditorOpen(true)} />}
          </ChukaHubAccess>}
          {user && <section className="dashboard-community" aria-labelledby="dashboard-community-title">
            <div className="dashboard-community-heading">
              <div>
                <span className="dashboard-community-kicker">CHUKA COMRADES COMMUNITY</span>
                <h2 id="dashboard-community-title">Explore your campus</h2>
                <p>Everything happening around student life, all in one place.</p>
              </div>
            </div>
            <div className="dashboard-community-grid">
              <a className="dashboard-community-link" href="#/attachment">
                <span className="dashboard-community-icon"><BriefcaseBusiness size={22} /></span>
                <span><strong>Attachment</strong><small>Find and explore attachment opportunities.</small></span>
                <span className="dashboard-community-arrow">↗</span>
              </a>
              <a className="dashboard-community-link" href="#/hostel">
                <span className="dashboard-community-icon"><House size={22} /></span>
                <span><strong>Hostel</strong><small>Find student accommodation and roommates.</small></span>
                <span className="dashboard-community-arrow">↗</span>
              </a>
              <a className="dashboard-community-link" href="#/soko">
                <span className="dashboard-community-icon"><ShoppingBag size={22} /></span>
                <span><strong>Soko</strong><small>Buy, sell and discover campus deals.</small></span>
                <span className="dashboard-community-arrow">↗</span>
              </a>
              <a className="dashboard-community-link" href="#/cpl">
                <span className="dashboard-community-icon"><Trophy size={22} /></span>
                <span><strong>CPL</strong><small>Explore campus competitions and leagues.</small></span>
                <span className="dashboard-community-arrow">↗</span>
              </a>
              <a className="dashboard-community-link" href="#/chat">
                <span className="dashboard-community-icon"><MessageCircle size={22} /></span>
                <span><strong>Chuka Chat</strong><small>Connect with your friends and campus crews.</small></span>
                <span className="dashboard-community-arrow">↗</span>
              </a>
              <a className="dashboard-community-link" href="#community">
                <span className="dashboard-community-icon"><CalendarDays size={22} /></span>
                <span><strong>Events &amp; Clubs</strong><small>Discover events, join clubs and meet people.</small></span>
                <span className="dashboard-community-arrow">↗</span>
              </a>
              <a className="dashboard-community-link" href="#/ozone">
                <span className="dashboard-community-icon"><Gamepad2 size={22} /></span>
                <span><strong>Chuka O Zone</strong><small>Explore campus entertainment and games.</small></span>
                <span className="dashboard-community-arrow">↗</span>
              </a>
              <a className="dashboard-community-link" href="#/chuka-city">
                <span className="dashboard-community-icon"><MapPin size={22} /></span>
                <span><strong>Chuka City</strong><small>Enter the Chuka City campus world.</small></span>
                <span className="dashboard-community-arrow">↗</span>
              </a>
            </div>
          </section>}
        </section>
      </main>

      <footer className="lp-footer">
        <img src={`${BASE}chukalogo.png`} alt="Chuka University crest" />
        <span>© {new Date().getFullYear()} Chuka Comrades · Made for student life.</span>
        {!installed && <button className="lp-install-link" onClick={() => canInstall ? void install() : alert('Open your browser menu and choose “Install app” or “Add to Home Screen”.')}><Download size={15} /> Install app</button>}
      </footer>
      {profileEditorOpen && user && <StudentProfileEditor user={user} onClose={() => setProfileEditorOpen(false)} />}
      {authOpen && <div className="auth-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setAuthOpen(false) }}>
        <section className="auth-dialog" role="dialog" aria-modal="true" aria-labelledby="auth-title">
          <button className="auth-close" type="button" onClick={() => setAuthOpen(false)} aria-label="Close sign-in">×</button>
          <img className="auth-brand-logo" src={`${BASE}chukalogo.png`} alt="Chuka Comrades" />
          <h2 id="auth-title">{authMode === 'signin' ? 'Welcome back' : 'Create your account'}</h2>
          <p>{authMode === 'signin' ? 'Sign in to Chuka Comrades with Google or your email and password.' : 'Create your Chuka Comrades account with Google or your email and password.'}</p>
          <GoogleSignInButton onClick={handleSignIn} disabled={busy} label={authMode === 'signin' ? 'Continue with Google' : 'Sign up with Google'} />
          <div className="auth-divider"><span>or use email</span></div>
          <form className="auth-form" onSubmit={handleEmailAuth}>
            <label>Email address<input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
            <label>Password<span className="auth-password-wrap"><input type={showPassword ? 'text' : 'password'} autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'} minLength={6} required value={password} onChange={(event) => setPassword(event.target.value)} /><button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></span></label>
            {authMode === 'signup' && <label>Confirm password<span className="auth-password-wrap"><input type={showConfirmPassword ? 'text' : 'password'} autoComplete="new-password" minLength={6} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /><button type="button" onClick={() => setShowConfirmPassword((value) => !value)} aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}>{showConfirmPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></span></label>}
            {authMode === 'signin' && <button className="auth-forgot" type="button" onClick={handleForgotPassword} disabled={busy}>Forgot password?</button>}
            <button className="lp-btn auth-submit" type="submit" disabled={busy}>{busy ? 'Please wait…' : authMode === 'signin' ? 'Sign in' : 'Create account'}</button>
          </form>
          {error && <p className="lp-error" role="alert">{error}</p>}
          {notice && <p className="auth-notice" role="status">{notice}</p>}
          <button className="auth-mode-toggle" type="button" onClick={() => { setAuthMode(authMode === 'signin' ? 'signup' : 'signin'); setError(''); setNotice('') }}>{authMode === 'signin' ? 'New to Chuka Comrades? Create an account' : 'Already registered? Sign in'}</button>
        </section>
      </div>}
    </div>
  )
}
