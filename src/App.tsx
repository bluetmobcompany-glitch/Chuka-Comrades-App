import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import Preloader from './components/Preloader';
import AuthDialog, { type AccountRole } from './components/AuthDialog';
import StudentOnboarding from './components/StudentOnboarding';
import StudentWelcome from './components/StudentWelcome';
import LandlordOnboarding from './components/LandlordOnboarding';
import LandlordReviewStatus from './components/LandlordReviewStatus';
import LandlordDashboard from './components/LandlordDashboard';
import ManagerDashboard from './components/ManagerDashboard';
import AdminDashboard from './components/AdminDashboard';
import UserProfileMenu from './components/UserProfileMenu';
import StudentHostelBrowser from './components/StudentHostelBrowser';
import StudentAccommodationPanel from './components/StudentAccommodationPanel';
import StudentSupportCenter from './components/StudentSupportCenter';
import StudentDashboard from './components/StudentDashboard';
import { auth, firebaseReady } from './lib/firebase';
import { supabase, supabaseReady } from './lib/supabase';
import { staffRoleForEmail } from './lib/staffAccess';

async function prepareSupabaseAccess(user: User) {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.functions.invoke('ensure-firebase-role', {
    body: {},
    headers: { Authorization: `Bearer ${await user.getIdToken()}` },
  });
  if (error) {
    const response = 'context' in error ? error.context : null;
    if (response instanceof Response) {
      try {
        const body = await response.clone().json();
        if (typeof body?.error === 'string') throw new Error(body.error);
      } catch (detail) {
        if (detail instanceof Error && detail.message !== 'Unexpected end of JSON input') throw detail;
      }
    }
    throw error;
  }
  if (!data?.ready) throw new Error('Supabase access could not be confirmed.');
  await user.getIdToken(true);
}

function BrandMark() {
  return <span className="brand-mark"><img src={`${import.meta.env.BASE_URL}hostel-logo.png`} alt="Chuka House Connect" /></span>;
}

function Brand({ footer = false }: { footer?: boolean }) {
  return <a className={`brand${footer ? ' brand-footer' : ''}`} href="#top" aria-label="Chuka Comrades home"><BrandMark /><span className="brand-name">chuka<span>comrades</span><small>ACCOMMODATION</small></span></a>;
}

function HouseIllustration() {
  return <div className="hero-art" aria-label="Illustration of a welcoming student home">
    <div className="sun-disc" /><div className="art-leaf leaf-one" /><div className="art-leaf leaf-two" />
    <div className="art-house"><div className="house-roof" /><div className="house-body"><div className="house-window"><i /><i /><i /><i /></div><div className="house-door" /><div className="house-side-window" /></div><div className="house-step" /></div>
    <div className="art-plant plant-left"><i /><i /><i /><b /></div><div className="art-plant plant-right"><i /><i /><i /><b /></div><div className="art-ground" />
    <div className="floating-card card-verified"><span className="verified-icon">✓</span><span><b>Verified listings</b><small>Know before you move</small></span></div>
    <div className="floating-card card-pin"><span className="pin-icon">⌖</span><span><b>Close to campus</b><small>Find your area</small></span></div>
    <span className="art-spark spark-one">✳</span><span className="art-spark spark-two">✳</span>
  </div>;
}

function LandlordIllustration() {
  return <div className="landlord-illustration"><div className="landlord-logo-orbit"><img src={`${import.meta.env.BASE_URL}hostel-logo.png`} alt="Chuka Hostel" /></div><span className="landlord-star" aria-hidden="true">✳</span></div>;
}

export default function App() {
  const [showPreloader, setShowPreloader] = useState(true);
  const [authChecked, setAuthChecked] = useState(!firebaseReady);
  const [activeUser, setActiveUser] = useState<User | null>(null);
  const [studentProfileComplete, setStudentProfileComplete] = useState(false);
  const [studentFullName, setStudentFullName] = useState('');
  const [landlordProfileComplete, setLandlordProfileComplete] = useState(false);
  const [landlordReviewStatus, setLandlordReviewStatus] = useState<'pending' | 'approved' | 'rejected' | null>(null);
  const [landlordFullName, setLandlordFullName] = useState('');
  const [landlordReviewerNote, setLandlordReviewerNote] = useState<string | null>(null);
  const [landlordStatusDismissed, setLandlordStatusDismissed] = useState(false);
  const [studentWelcome, setStudentWelcome] = useState<{ name: string; trialEndsAt: string | null } | null>(null);
  const [staffVerificationMessage, setStaffVerificationMessage] = useState('');
  const [profileLoadError, setProfileLoadError] = useState('');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [selectedArea, setSelectedArea] = useState('');
  const [selectedRoomType, setSelectedRoomType] = useState('');
  const [rentPeriod, setRentPeriod] = useState('');
  const [selectedFacilities, setSelectedFacilities] = useState<string[]>([]);
  const [distance, setDistance] = useState('');
  const [authOpen, setAuthOpen] = useState(false);
  const [authRole, setAuthRole] = useState<AccountRole>(() => {
    const savedRole = typeof window === 'undefined' ? null : window.localStorage.getItem('chuka-comrades-account-role');
    return savedRole === 'landlord' || savedRole === 'manager' || savedRole === 'admin' ? savedRole : 'student';
  });
  const [menuOpen, setMenuOpen] = useState(false);
  const [studentBrowseOpen, setStudentBrowseOpen] = useState(false);
  const dismissPreloader = useCallback(() => setShowPreloader(false), []);
  const checkAccountProfile = useCallback(async (user: User, role: AccountRole) => {
    setProfileLoadError('');
    if (role === 'manager' || role === 'admin') { setStudentProfileComplete(true); setLandlordProfileComplete(true); return; }
    if (!supabaseReady || !supabase) { setProfileLoadError('Your sign-in worked, but the account database is not configured.'); return; }
    try {
    if (role === 'landlord') {
      setStudentProfileComplete(false);
      setStudentFullName('');
      setStudentWelcome(null);
      const { data, error } = await supabase.from('landlord_profiles').select('user_id, full_name, verification_status, reviewer_note').eq('user_id', user.uid).maybeSingle();
      if (error) throw error;
      setLandlordProfileComplete(data !== null && data.verification_status !== 'rejected');
      setLandlordReviewStatus(data ? data.verification_status : null);
      setLandlordReviewerNote(data ? data.reviewer_note : null);
      setLandlordFullName(data ? data.full_name : '');
      setLandlordStatusDismissed(false);
      return;
    }
    setLandlordProfileComplete(false);
    const { data, error } = await supabase.from('student_profiles').select('user_id, full_name, created_at').eq('user_id', user.uid).maybeSingle();
    if (error) throw error;
    setStudentProfileComplete(Boolean(data));
    if (data) {
      setStudentFullName(data.full_name || user.displayName || 'Student');
      const createdAt = data.created_at ? new Date(data.created_at) : null;
      const trialEndsAt = createdAt ? new Date(createdAt.getTime() + 7 * 24 * 60 * 60 * 1000) : null;
      const welcomeKey = `chuka-student-welcome-seen-${user.uid}`;
      setStudentWelcome(window.localStorage.getItem(welcomeKey) ? null : { name: data.full_name || user.displayName || 'student', trialEndsAt: trialEndsAt?.toISOString() ?? null });
    } else { setStudentWelcome(null); setStudentFullName(''); }
    } catch (error) {
      setProfileLoadError(error instanceof Error ? error.message : 'We could not load your account details. Check your connection and try again.');
    }
  }, []);
  useEffect(() => {
    const firebaseAuth = auth;
    if (!firebaseAuth) { setAuthChecked(true); return; }
    setAuthChecked(false);
    let authFlow = 0;
    const unsubscribe = onAuthStateChanged(firebaseAuth, (user) => {
      const flow = ++authFlow;
      if (user) {
        const staffRole = staffRoleForEmail(user.email);
        if (authRole === 'manager' && !staffRole) {
          setActiveUser(null);
          setAuthChecked(true);
          void signOut(firebaseAuth);
          return;
        }
        if (staffRole && !user.emailVerified) {
          setActiveUser(null);
          setAuthChecked(true);
          setStaffVerificationMessage('Staff access requires a verified email. We sent a verification link; verify your email, then sign in again.');
          void signOut(firebaseAuth);
          return;
        }
        if (staffRole) {
          setAuthRole(staffRole);
          window.localStorage.setItem('chuka-comrades-account-role', staffRole);
        }
        setStaffVerificationMessage('');
      }
      if (!user) { setActiveUser(null); setStudentProfileComplete(false); setStudentFullName(''); setLandlordProfileComplete(false); setStudentWelcome(null); setProfileLoadError(''); setAuthChecked(true); return; }
      setAuthChecked(false);
      const resolvedRole = staffRoleForEmail(user.email) ?? authRole;
      setActiveUser(null);
      void (async () => {
        try {
          await prepareSupabaseAccess(user);
          if (flow !== authFlow) return;
          const refreshedUser = firebaseAuth.currentUser ?? user;
          setProfileLoadError('');
          setActiveUser(refreshedUser);
          await checkAccountProfile(refreshedUser, resolvedRole);
        } catch (error) {
          if (flow !== authFlow) return;
          setActiveUser(user);
          const detail = error instanceof Error ? error.message : 'Firebase could not update your sign-in token.';
          setProfileLoadError(`Your sign-in worked, but Supabase access could not be prepared. Configure and deploy the Supabase ensure-firebase-role function. ${detail}`);
        } finally {
          if (flow === authFlow) setAuthChecked(true);
        }
      })();
    });
    return () => { authFlow += 1; unsubscribe(); };
  }, [authRole, checkAccountProfile]);
  const rememberRole = (role: AccountRole) => { setAuthRole(role); window.localStorage.setItem('chuka-comrades-account-role', role); };
  const openAuth = (role: AccountRole = 'student') => { rememberRole(role); setAuthOpen(true); };
  const handleSignOut = () => { if (auth) void signOut(auth); };
  const handleAuthenticated = (user: User, role: AccountRole) => { setActiveUser(user); setAuthChecked(false); rememberRole(role); setAuthOpen(false); };

  // Once Firebase has a user, never fall back to the public landing page while
  // the role claim and profile are loading. This was the source of the
  // "signed in but still on landing" appearance.
  if (activeUser && !authChecked) return <main className="account-route-state"><section><span className="eyebrow">CHUKA COMRADES ACCOUNT</span><div className="account-route-spinner" aria-hidden="true"/><h1>Opening your account…</h1><p>We’re securely loading your {authRole} dashboard.</p></section></main>;
  if (activeUser && authChecked && profileLoadError) return <main className="account-route-state"><section role="alert"><span className="eyebrow">ACCOUNT SIGNED IN</span><h1>We couldn’t open your account.</h1><p>{profileLoadError}</p><div><button className="button button-dark" onClick={() => { setAuthChecked(false); void prepareSupabaseAccess(activeUser).then(() => checkAccountProfile(activeUser, staffRoleForEmail(activeUser.email) ?? authRole)).catch((error: unknown) => setProfileLoadError(error instanceof Error ? error.message : 'Account access could not be prepared.')).finally(() => setAuthChecked(true)); }}>Try again</button><button className="button button-quiet" onClick={handleSignOut}>Sign out</button></div></section></main>;

  if (authChecked && activeUser && authRole === 'student' && studentProfileComplete && !profileLoadError) return <><StudentDashboard user={activeUser} fullName={studentFullName || activeUser.displayName || 'Student'} trialEndsAt={studentWelcome?.trialEndsAt ?? null} onSignOut={handleSignOut} />{studentWelcome && <StudentWelcome name={studentWelcome.name} trialEndsAt={studentWelcome.trialEndsAt} onContinue={() => { window.localStorage.setItem(`chuka-student-welcome-seen-${activeUser.uid}`, 'true'); setStudentWelcome(null); }} />}{showPreloader && <Preloader ready={authChecked} onDone={dismissPreloader} />}</>;
  if (authChecked && activeUser && authRole === 'manager') return <><ManagerDashboard user={activeUser} onSignOut={handleSignOut} />{showPreloader && <Preloader ready={authChecked} onDone={dismissPreloader} />}</>;
  if (authChecked && activeUser && authRole === 'admin') return <><AdminDashboard user={activeUser} onSignOut={handleSignOut} />{showPreloader && <Preloader ready={authChecked} onDone={dismissPreloader} />}</>;
  if (authChecked && activeUser && authRole === 'landlord' && landlordProfileComplete && landlordReviewStatus === 'approved') return <><LandlordDashboard user={activeUser} fullName={landlordFullName} onSignOut={handleSignOut} />{showPreloader && <Preloader ready={authChecked} onDone={dismissPreloader} />}</>;
  if (authChecked && activeUser && authRole === 'student' && !studentProfileComplete) return <StudentOnboarding key={activeUser.uid} user={activeUser} onComplete={() => void checkAccountProfile(activeUser, 'student')} onSignOut={handleSignOut} />;
  if (authChecked && activeUser && authRole === 'landlord' && !landlordProfileComplete) return <LandlordOnboarding key={activeUser.uid} user={activeUser} rejectionNote={landlordReviewerNote} onComplete={() => void checkAccountProfile(activeUser, 'landlord')} onSignOut={handleSignOut} />;
  if (authChecked && activeUser && authRole === 'landlord' && landlordProfileComplete && landlordReviewStatus) return <LandlordReviewStatus status={landlordReviewStatus === 'rejected' ? 'pending' : landlordReviewStatus} onSignOut={handleSignOut} onContinue={() => setLandlordStatusDismissed(true)} />;

  return <>
    <header className="site-header" id="top">
      <Brand />
      <nav className={`main-nav${menuOpen ? ' nav-open' : ''}`} aria-label="Main navigation"><a href="#how-it-works" onClick={() => setMenuOpen(false)}>How it works</a><a href="#areas" onClick={() => setMenuOpen(false)}>Explore areas</a><a href="#for-landlords" onClick={() => setMenuOpen(false)}>For landlords</a></nav>
      <div className="header-actions">{activeUser ? <UserProfileMenu user={activeUser} role={authRole} onSignOut={handleSignOut} /> : <><button className="button button-quiet" onClick={() => openAuth('student')}>Sign in</button><button className="button button-dark header-join" onClick={() => openAuth('student')}>Get started <span>↗</span></button></>}<button className="mobile-menu" aria-label="Toggle menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((value) => !value)}><span /><span /></button></div>
    </header>
    <main>
      <section className="hero">
        <div className="hero-copy"><div className="eyebrow"><span className="eyebrow-dot" /> CHUKA COMRADES · OFF-CAMPUS HOSTELS</div><h1>Your campus.<br /><em>Your community.</em></h1><p className="hero-subtitle">Find an off-campus hostel in Chuka, compare rooms, and connect with landlords—all through Chuka Comrades.</p><div className="hero-cta"><button className="button button-dark button-large" onClick={() => document.querySelector('#accommodation')?.scrollIntoView({ behavior: 'smooth' })}>Explore off-campus hostels <span>↗</span></button><a className="text-link" href="#how-it-works">See what’s here <span>↓</span></a></div><div className="hero-proof"><div className="proof-avatars" aria-hidden="true"><span>J</span><span>M</span><span>A</span><span className="proof-plus">+</span></div><p><strong>Made for campus life</strong><br /><span>Rooms, community and support in one place</span></p></div></div>
        <HouseIllustration /><div className="hero-bottom"><span>BUILT AROUND STUDENT LIFE</span><span className="hero-line" /><span>CHUKA · KENYA</span></div>
      </section>
      <section className="search-strip" id="accommodation" aria-label="Filter off-campus hostels">
        <div className="search-intro"><span className="search-icon">⌕</span><div><b>Ready to find your space?</b><small>Start with the things that matter to you.</small></div></div>
        <label className="search-field"><span>AREA</span><select value={selectedArea} onChange={(event) => setSelectedArea(event.target.value)}><option value="">Any area</option><option>Marine</option><option>Chuka Town</option><option>Mungoni</option><option>Slaughter</option><option>Lowlands</option></select></label>
        <label className="search-field"><span>ROOM TYPE</span><select value={selectedRoomType} onChange={(event) => setSelectedRoomType(event.target.value)}><option value="">Any room type</option><option>Bedsitter</option><option>Single room</option><option>One-room</option><option>Shared room</option></select></label>
        <div className="search-field price-filter"><span>RENT RANGE · KSH</span><div className="price-inputs"><input aria-label="Minimum rent in Kenyan shillings" type="number" min="0" step="500" placeholder="Min" value={minPrice} onChange={(event) => setMinPrice(event.target.value)} /><i>to</i><input aria-label="Maximum rent in Kenyan shillings" type="number" min="0" step="500" placeholder="Max" value={maxPrice} onChange={(event) => setMaxPrice(event.target.value)} /></div></div>
        <label className="search-field"><span>RENT PERIOD</span><select value={rentPeriod} onChange={(event) => setRentPeriod(event.target.value)}><option value="">Any period</option><option value="monthly">Per month</option><option value="semester">Per semester</option></select></label>
        <label className="search-field"><span>DISTANCE FROM CHUKA UNIVERSITY</span><select value={distance} onChange={(event) => setDistance(event.target.value)}><option value="">Any distance</option><option value="0-1">Under 1 km</option><option value="1-2">1–2 km</option><option value="2-5">2–5 km</option><option value="5+">Over 5 km</option></select></label>
        <fieldset className="facility-filter"><legend>FACILITIES</legend>{['Wi-Fi', 'Water', 'Security', 'Furnished', 'Kitchen'].map((facility) => <label key={facility}><input type="checkbox" checked={selectedFacilities.includes(facility)} onChange={() => setSelectedFacilities((current) => current.includes(facility) ? current.filter((item) => item !== facility) : [...current, facility])} />{facility}</label>)}</fieldset>
        <a className="maps-link" href="https://www.google.com/maps/search/?api=1&query=Chuka+University" target="_blank" rel="noreferrer"><GoogleMapsMark /><span>Explore hostels on Maps</span><b>↗</b></a>
        <button className="button button-green search-button" onClick={() => activeUser && authRole === 'student' && studentProfileComplete ? setStudentBrowseOpen(true) : openAuth('student')}>Search rooms <span>→</span></button>
      </section>
      {activeUser && authRole === 'student' && studentProfileComplete && <StudentAccommodationPanel user={activeUser} />}
      {activeUser && authRole === 'student' && studentProfileComplete && <StudentSupportCenter user={activeUser} />}
      <section className="trust-section" id="how-it-works"><div className="section-heading"><div><span className="eyebrow">A BETTER WAY TO SETTLE IN</span><h2>More than a room.<br /><em>A little peace of mind.</em></h2></div><p>Finding a place near campus should feel simple. We bring rooms, clear details, payments and support together, so you can focus on what comes next.</p></div><div className="feature-grid">
        <article className="feature-card"><span className="feature-number">01</span><span className="feature-icon icon-home">⌂</span><h3>See the real room</h3><p>Browse room-by-room listings with photos, rent, deposits, amenities and nearby landmarks.</p><a href="#areas" className="feature-link">Explore Chuka <span>↗</span></a></article>
        <article className="feature-card feature-card-green"><span className="feature-number">02</span><span className="feature-icon icon-check">✓</span><h3>Know who you’re dealing with</h3><p>Student and landlord accounts go through profile checks, with listings reviewed before they go live.</p><a href="#for-landlords" className="feature-link">Our approach <span>↗</span></a></article>
        <article className="feature-card"><span className="feature-number">03</span><span className="feature-icon icon-chat">↗</span><h3>Get support when it matters</h3><p>Ask questions, keep track of your booking and raise a room issue with an accommodation manager.</p><button className="feature-link link-button" onClick={() => openAuth('student')}>Get started <span>↗</span></button></article>
      </div></section>
      <section className="areas-section" id="areas"><div className="areas-head"><div><span className="eyebrow">GET TO KNOW THE NEIGHBOURHOOD</span><h2>Find your corner<br />of <em>Chuka.</em></h2></div><p>From an easy walk to campus to a little more room to breathe, find an area that fits your everyday.</p></div><div className="area-chips"><span>Marine <b>↗</b></span><span>Chuka Town <b>↗</b></span><span>Mungoni <b>↗</b></span><span>Slaughter <b>↗</b></span><span>Lowlands <b>↗</b></span></div><div className="area-note"><span className="note-mark">✳</span><p><b>Your search, your pace.</b> Compare room details, check the map and contact the landlord before making a decision.</p><span className="note-arrow">↗</span></div></section>
      <section className="landlord-section" id="for-landlords"><LandlordIllustration /><div className="landlord-copy"><span className="eyebrow">FOR CHUKA LANDLORDS</span><h2>Good rooms deserve<br />great <em>tenants.</em></h2><p>List your rooms, share the details students need, and keep bookings, rent records and room issues organised in one place.</p><button className="button button-dark button-large" onClick={() => openAuth('landlord')}>List your rooms <span>↗</span></button></div></section>
      <section className="closing-cta"><div><span className="eyebrow">YOUR PLACE IS OUT THERE</span><h2>Let’s find it <em>together.</em></h2></div><button className="button button-light button-large" onClick={() => openAuth('student')}>Start exploring <span>↗</span></button><span className="closing-flower">✳</span></section>
    </main>
    <footer className="site-footer"><Brand footer /><p>Off-campus accommodation, built into Chuka Comrades.</p><div className="footer-links"><a href="#how-it-works">How it works</a><a href="#areas">Areas</a><a href="#for-landlords">Landlords</a><button onClick={() => openAuth('student')}>Sign in</button></div><small>© 2026 Chuka Comrades. Student accommodation.</small></footer>
    <AuthDialog key={`${authRole}-${authOpen}`} open={authOpen} initialRole={authRole} onRoleChange={rememberRole} onClose={() => setAuthOpen(false)} onAuthenticated={handleAuthenticated} />
    {studentBrowseOpen && activeUser && <StudentHostelBrowser user={activeUser} filters={{ area: selectedArea, roomType: selectedRoomType, minPrice, maxPrice, rentPeriod, distance, facilities: selectedFacilities }} onClose={() => setStudentBrowseOpen(false)} />}
    {staffVerificationMessage && <div className="staff-verification-toast" role="status"><span>{staffVerificationMessage}</span><button type="button" aria-label="Dismiss" onClick={() => setStaffVerificationMessage('')}>×</button></div>}
    {profileLoadError && activeUser && <div className="account-load-overlay" role="alertdialog" aria-modal="true" aria-labelledby="account-load-title"><section><span className="eyebrow">ACCOUNT SIGNED IN</span><h2 id="account-load-title">We couldn’t open your account</h2><p>{profileLoadError}</p><div><button className="button button-dark" onClick={() => { setAuthChecked(false); void checkAccountProfile(activeUser, authRole).finally(() => setAuthChecked(true)); }}>Try again</button><button className="button button-quiet" onClick={handleSignOut}>Sign out</button></div></section></div>}
    {authChecked && activeUser && authRole === 'student' && !studentProfileComplete && <StudentOnboarding key={activeUser.uid} user={activeUser} onComplete={() => void checkAccountProfile(activeUser, 'student')} onSignOut={handleSignOut} />}
    {authChecked && activeUser && authRole === 'student' && studentProfileComplete && studentWelcome && <StudentWelcome name={studentWelcome.name} trialEndsAt={studentWelcome.trialEndsAt} onContinue={() => setStudentWelcome(null)} />}
    {authChecked && activeUser && authRole === 'landlord' && !landlordProfileComplete && <LandlordOnboarding key={activeUser.uid} user={activeUser} rejectionNote={landlordReviewerNote} onComplete={() => void checkAccountProfile(activeUser, 'landlord')} onSignOut={handleSignOut} />}
    {authChecked && activeUser && authRole === 'landlord' && landlordProfileComplete && landlordReviewStatus && !landlordStatusDismissed && <LandlordReviewStatus status={landlordReviewStatus === 'rejected' ? 'pending' : landlordReviewStatus} onSignOut={handleSignOut} onContinue={() => setLandlordStatusDismissed(true)} />}
    {showPreloader && <Preloader ready={authChecked} onDone={dismissPreloader} />}
  </>;
}

function GoogleMapsMark() {
  return <svg className="google-maps-mark" viewBox="0 0 32 32" role="img" aria-label="Google Maps"><path fill="#34A853" d="M16 2C8.9 2 4 7.1 4 13.6c0 7 8.9 15.4 11.2 17.8.4.4 1 .4 1.4 0C18.9 28.9 28 20.6 28 13.6 28 7.1 23.1 2 16 2Z"/><path fill="#4285F4" d="M4.7 9.2C6.4 4.8 10.6 2 16 2v8.3c-3.1 0-5 2-5 4.7 0 1.4.6 2.8 1.6 4.3l-5.4 5.4C4.7 20.2 3.3 16.8 3.3 13.5c0-1.5.5-3 1.4-4.3Z"/><path fill="#FBBC04" d="M16 2c7.1 0 12 5.1 12 11.6 0 3.3-1.4 6.6-3.8 9.9l-5.4-5.3c1-1.5 1.6-2.9 1.6-4.4 0-2.7-1.9-4.7-4.4-4.7Z"/><path fill="#EA4335" d="M12.6 19.2c1.2 1.7 2.7 3.4 3.4 4.2.7-.8 2.1-2.5 3.2-4.2l5.3 5.3c-2.8 3.5-6.1 6.3-7.9 8.1-.4.4-1 .4-1.4 0-1.9-1.9-5.1-4.8-8-8.2Z"/><circle cx="16" cy="13.5" r="4.2" fill="#fff"/></svg>;
}

