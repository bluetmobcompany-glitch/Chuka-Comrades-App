import { useState, type FormEvent } from 'react'
import { createUserWithEmailAndPassword, signInWithEmailAndPassword, signInWithPopup, signOut, type User } from 'firebase/auth'
import {
  ArrowRight, CalendarDays, ChevronRight, Download, Eye, EyeOff,
  GraduationCap, LibraryBig, Megaphone, Search, Sparkles,
} from 'lucide-react'
import { auth, googleProvider } from '../lib/firebase'
import { markSignedOut } from '../lib/session'
import Avatar from '../components/Avatar'
import GoogleSignInButton from '../components/GoogleSignInButton'
import MyClassCard from '../components/MyClassCard'
import type { StudentClassProfile } from '../lib/profile'
import { useInstall } from '../lib/install'
import './Landing.css'

const BASE = import.meta.env.BASE_URL

const essentials = [
  {
    title: 'My class',
    description: 'Class announcements, shared units and class activities.',
    icon: GraduationCap,
    state: 'In development',
    subfeature: 'Timetable',
  },
  {
    title: 'Student portal',
    description: 'Open official Chuka University student services.',
    icon: GraduationCap,
    image: 'chukalogo.png',
    href: 'https://portal.chuka.ac.ke/',
    external: true,
    state: 'Open student portal',
  },
  {
    title: 'Learning library',
    description: 'Find class notes, past papers and other learning resources.',
    icon: LibraryBig,
    href: '#/labs',
    state: 'Open Study Labs',
  },
  {
    title: 'Campus updates',
    description: 'A clear place for important updates shared with students.',
    icon: Megaphone,
    state: 'In development',
  },
]

const communityServices = [
  { title: 'Hostels', detail: 'Search rooms, manage bookings and accommodation support.', image: 'hostel-logo.png', href: '#/hostel', terms: 'hostel housing rooms accommodation rent' },
  { title: 'Clubs & Events', detail: 'Discover student clubs, societies and campus events.', image: 'chuka-events-clubs.jpeg', terms: 'clubs events societies activities' },
  { title: 'Student & Library', detail: 'Open class tools, units, notes and learning resources.', icon: LibraryBig, href: '#/labs', terms: 'student class units notes library learning study timetable' },
  { title: 'Chuka Soko', detail: 'Browse campus finds, sellers and student offers.', image: 'soko.jpeg', href: '#/soko', terms: 'soko market marketplace shop buy sell products' },
  { title: 'Chuka Chat & Vibe', detail: 'Connect privately with friends and classmates.', image: 'chuka-chat.jpeg', href: '#/chat', terms: 'chat vibe messages community friends conversations' },
]

export default function Landing({ user }: { user: User | null }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [authOpen, setAuthOpen] = useState(false)
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [studentClass, setStudentClass] = useState<StudentClassProfile | null>(null)
  const { installed, canInstall, install } = useInstall()

  async function handleSignIn() {
    if (!auth) {
      setError('Sign-in is not configured yet. Add the Firebase values to .env.local and restart the app.')
      return
    }
    setBusy(true)
    setError('')
    try {
      await signInWithPopup(auth, googleProvider)
      setAuthOpen(false)
      setPassword('')
      setConfirmPassword('')
      window.location.hash = '#home'
    } catch {
      setError('Sign-in did not complete. Please try again.')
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
    try {
      if (authMode === 'signup') await createUserWithEmailAndPassword(auth, email.trim(), password)
      else await signInWithEmailAndPassword(auth, email.trim(), password)
      setAuthOpen(false)
      setPassword('')
      setConfirmPassword('')
    } catch (cause) {
      const code = (cause as { code?: string }).code
      setError(code === 'auth/email-already-in-use' ? 'An account already uses this email. Sign in instead.' : code === 'auth/invalid-credential' ? 'Email or password is incorrect.' : code === 'auth/weak-password' ? 'Choose a password with at least 6 characters.' : (cause as Error).message || 'Could not complete sign-in.')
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
        <nav className="lp-nav" aria-label="Main navigation">
          <a href="#campus">Student &amp; Library</a>
          <a href="#community">Community</a>
          <a className="lp-chat-nav" href="#/chat"><img src={`${BASE}chuka-chat.jpeg`} alt="" /> Chuka Chat</a>
        </nav>
        {user ? (
          <div className="lp-user-menu">
            <Avatar src={user.photoURL} name={user.displayName} email={user.email} size={38} />
            <button className="lp-btn lp-btn-soft" onClick={handleSignOut} disabled={busy}>Sign out</button>
          </div>
        ) : (
          <button className="lp-btn lp-btn-outline" onClick={() => { setAuthMode('signin'); setError(''); setAuthOpen(true) }}>Sign in</button>
        )}
      </header>

      <main>
        <section className="featured-services" id="community" aria-labelledby="featured-title">
          <div className="featured-heading">
            <span className="lp-kicker"><span className="lp-dot" /> ONE STUDENT COMMUNITY</span>
            <h1 id="featured-title">Chuka Community</h1>
            <p>Search across student services, learning, accommodation and campus life.</p>
          </div>
          {error && <p className="lp-error" role="alert">{error}</p>}
          <label className="community-search">
            <Search size={20} aria-hidden="true" />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search hostels, classes, library, Soko…" aria-label="Search Chuka Community" />
            {search && <button type="button" onClick={() => setSearch('')} aria-label="Clear search">×</button>}
          </label>
          <div className="community-grid">
            {communityServices.filter((service) => `${service.title} ${service.detail} ${service.terms}`.toLowerCase().includes(search.trim().toLowerCase())).map((service) => {
              const card = <>
                <span className="community-service-mark">{service.image ? <img src={`${BASE}${service.image}`} alt={`${service.title} logo`} /> : service.icon ? <service.icon size={25} /> : null}</span>
                <span className="community-service-copy"><strong>{service.title}</strong><small>{service.detail}</small><b>{service.href ? <>Open section <ArrowRight size={15} /></> : <>Coming soon <Sparkles size={14} /></>}</b></span>
              </>
              return service.href
                ? <a className="community-service-card" href={service.href} key={service.title}>{card}</a>
                : <article className="community-service-card is-planned" key={service.title}>{card}</article>
            })}
            {communityServices.filter((service) => `${service.title} ${service.detail} ${service.terms}`.toLowerCase().includes(search.trim().toLowerCase())).length === 0 && <p className="community-empty">No student services match “{search}”. Try another search.</p>}
          </div>
        </section>

        <section className="student-section" id="campus">
          <div className="student-section-heading">
            <div><span className="lp-kicker">YOUR STUDENT SPACE</span><h2>Campus essentials</h2></div>
            <p>Useful tools for your studies and everyday campus life.</p>
          </div>
          {user && studentClass && <article className="student-profile-summary" aria-label="Student details">
            <div className="student-profile-main">
              <span className="student-profile-label">FACULTY</span>
              <strong className="student-profile-faculty">{studentClass.faculty}</strong>
              <span className="student-profile-label student-profile-course-label">COURSE</span>
              <h3>{studentClass.course}</h3>
            </div>
            <div className="student-profile-side">
              <div className="student-profile-study-details">
                <div><span>Year of study</span><strong>{studentClass.year}</strong></div>
                <div><span>Semester</span><strong>{studentClass.semester}</strong></div>
              </div>
              <div className="student-profile-account">
                <Avatar src={user.photoURL} name={user.displayName} email={user.email} size={34} />
                <span><strong>{user.displayName || 'Chuka student'}</strong><small>{user.email}</small></span>
              </div>
            </div>
          </article>}
          <div className="student-tools-grid">
            {essentials.map(({ title, description, icon: Icon, image, href, external, state, subfeature }) => {
              if (title === 'My class') return <MyClassCard key={title} user={user} onClassChange={setStudentClass} onOpenClass={() => { window.location.hash = '#/my-class' }} onSignIn={() => { setAuthMode('signin'); setError(''); setAuthOpen(true) }} />
              const content = <>
                <span className={`student-tool-icon${image ? ' has-image' : ''}`}>{image ? <img src={`${BASE}${image}`} alt="Chuka University crest" /> : <Icon size={22} />}</span>
                <span className="student-tool-title">{title}</span>
                <span className="student-tool-description">{description}</span>
                {subfeature && <span className="student-tool-subfeature"><CalendarDays size={15} /> {subfeature}</span>}
                <span className={`student-tool-state${href ? ' is-open' : ''}`}>{state}{href && <ChevronRight size={16} />}</span>
              </>
              return href
                ? <a className="student-tool-card" href={href} key={title} target={external ? '_blank' : undefined} rel={external ? 'noopener noreferrer' : undefined}>{content}</a>
                : <article className="student-tool-card is-planned" key={title}>{content}</article>
            })}
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <img src={`${BASE}chukalogo.png`} alt="Chuka University crest" />
        <span>© {new Date().getFullYear()} Chuka Comrades · Made for student life.</span>
        {!installed && <button className="lp-install-link" onClick={() => canInstall ? void install() : alert('Open your browser menu and choose “Install app” or “Add to Home Screen”.')}><Download size={15} /> Install app</button>}
      </footer>
      {authOpen && <div className="auth-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setAuthOpen(false) }}>
        <section className="auth-dialog" role="dialog" aria-modal="true" aria-labelledby="auth-title">
          <button className="auth-close" type="button" onClick={() => setAuthOpen(false)} aria-label="Close sign-in">×</button>
          <img className="auth-brand-logo" src={`${BASE}chukalogo.png`} alt="Chuka Comrades" />
          <h2 id="auth-title">{authMode === 'signin' ? 'Welcome back' : 'Create your account'}</h2>
          <p>Sign in to Chuka Comrades with your Google account or email.</p>
          <GoogleSignInButton onClick={handleSignIn} disabled={busy} label="Continue with Google" />
          <div className="auth-divider"><span>or use email</span></div>
          <form className="auth-form" onSubmit={handleEmailAuth}>
            <label>Email address<input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
            <label>Password<span className="auth-password-wrap"><input type={showPassword ? 'text' : 'password'} autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'} minLength={6} required value={password} onChange={(event) => setPassword(event.target.value)} /><button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></span></label>
            {authMode === 'signup' && <label>Confirm password<span className="auth-password-wrap"><input type={showConfirmPassword ? 'text' : 'password'} autoComplete="new-password" minLength={6} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /><button type="button" onClick={() => setShowConfirmPassword((value) => !value)} aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}>{showConfirmPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></span></label>}
            <button className="lp-btn auth-submit" type="submit" disabled={busy}>{busy ? 'Please wait…' : authMode === 'signin' ? 'Sign in' : 'Create account'}</button>
          </form>
          {error && <p className="lp-error" role="alert">{error}</p>}
          <button className="auth-mode-toggle" type="button" onClick={() => { setAuthMode(authMode === 'signin' ? 'signup' : 'signin'); setError('') }}>{authMode === 'signin' ? 'New to Chuka Comrades? Create an account' : 'Already registered? Sign in'}</button>
        </section>
      </div>}
    </div>
  )
}
