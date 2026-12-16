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
import StudentDashboard from './components/StudentDashboard';
import PesapalPaymentReturn from './components/PesapalPaymentReturn';
import { auth, firebaseReady } from './lib/firebase';
import { supabase, supabaseReady } from './lib/supabase';
import { staffRoleForEmail } from './lib/staffAccess';
import { readPesapalReturn } from './lib/pesapalFlow';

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

function StudentSignInIcon() {
  return <svg className="sign-in-role-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m2.5 9 9.5-5 9.5 5-9.5 5-9.5-5Z"/><path d="M6.5 11.2v4.2c3.2 2.5 7.8 2.5 11 0v-4.2M21.5 9v6"/><path d="M20.5 17.5h2"/></svg>;
}

function LandlordSignInIcon() {
  return <svg className="sign-in-role-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m3 10 9-7 9 7"/><path d="M5.5 9v11h13V9M9 20v-6h6v6"/><path d="M8.5 11.5h.01M15.5 11.5h.01"/></svg>;
}

export default function App() {
  const [showPreloader, setShowPreloader] = useState(true);
  const [paymentReturn, setPaymentReturn] = useState(readPesapalReturn);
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
  const [authOpen, setAuthOpen] = useState(false);
  const [authRole, setAuthRole] = useState<AccountRole>(() => {
    const savedRole = typeof window === 'undefined' ? null : window.localStorage.getItem('chuka-comrades-account-role');
    return savedRole === 'landlord' || savedRole === 'manager' || savedRole === 'admin' ? savedRole : 'student';
  });
  const [menuOpen, setMenuOpen] = useState(false);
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
  if (paymentReturn) return <PesapalPaymentReturn {...paymentReturn} onBack={() => {
    const url = new URL(window.location.href);
    ['chuka_payment', 'payment_type', 'OrderTrackingId', 'OrderMerchantReference', 'OrderNotificationType', 'merchant_reference'].forEach((key) => url.searchParams.delete(key));
    window.history.replaceState({}, '', url.toString());
    setPaymentReturn(null);
  }} />;
  if (activeUser && authChecked && profileLoadError) return <main className="account-route-state"><section role="alert"><span className="eyebrow">ACCOUNT SIGNED IN</span><h1>We couldn’t open your account.</h1><p>{profileLoadError}</p><div><button className="button button-dark" onClick={() => { setAuthChecked(false); void prepareSupabaseAccess(activeUser).then(() => checkAccountProfile(activeUser, staffRoleForEmail(activeUser.email) ?? authRole)).catch((error: unknown) => setProfileLoadError(error instanceof Error ? error.message : 'Account access could not be prepared.')).finally(() => setAuthChecked(true)); }}>Try again</button><button className="button button-quiet" onClick={handleSignOut}>Sign out</button></div></section></main>;

  if (authChecked && activeUser && authRole === 'student' && studentProfileComplete && !profileLoadError) return <><StudentDashboard user={activeUser} fullName={studentFullName || activeUser.displayName || 'Student'} onSignOut={handleSignOut} />{studentWelcome && <StudentWelcome name={studentWelcome.name} trialEndsAt={studentWelcome.trialEndsAt} onContinue={() => { window.localStorage.setItem(`chuka-student-welcome-seen-${activeUser.uid}`, 'true'); setStudentWelcome(null); }} />}{showPreloader && <Preloader ready={authChecked} onDone={dismissPreloader} />}</>;
  if (authChecked && activeUser && authRole === 'manager') return <><ManagerDashboard user={activeUser} onSignOut={handleSignOut} />{showPreloader && <Preloader ready={authChecked} onDone={dismissPreloader} />}</>;
  if (authChecked && activeUser && authRole === 'admin') return <><AdminDashboard user={activeUser} onSignOut={handleSignOut} />{showPreloader && <Preloader ready={authChecked} onDone={dismissPreloader} />}</>;
  if (authChecked && activeUser && authRole === 'landlord' && landlordProfileComplete && landlordReviewStatus === 'approved') return <><LandlordDashboard user={activeUser} fullName={landlordFullName} onSignOut={handleSignOut} />{showPreloader && <Preloader ready={authChecked} onDone={dismissPreloader} />}</>;
  if (authChecked && activeUser && authRole === 'student' && !studentProfileComplete) return <StudentOnboarding key={activeUser.uid} user={activeUser} onComplete={() => void checkAccountProfile(activeUser, 'student')} onSignOut={handleSignOut} />;
  if (authChecked && activeUser && authRole === 'landlord' && !landlordProfileComplete) return <LandlordOnboarding key={activeUser.uid} user={activeUser} rejectionNote={landlordReviewerNote} onComplete={() => void checkAccountProfile(activeUser, 'landlord')} onSignOut={handleSignOut} />;
  if (authChecked && activeUser && authRole === 'landlord' && landlordProfileComplete && landlordReviewStatus) return <LandlordReviewStatus status={landlordReviewStatus === 'rejected' ? 'pending' : landlordReviewStatus} onSignOut={handleSignOut} onContinue={() => setLandlordStatusDismissed(true)} />;

  return <>
    <div className="landing-page">
    <header className="site-header landing-header" id="top">
      <Brand />
      <nav className={`main-nav${menuOpen ? ' nav-open' : ''}`} aria-label="Main navigation"><button type="button" onClick={() => { setMenuOpen(false); openAuth('landlord'); }}>For landlords</button></nav>
      <div className="header-actions"><button className="button button-quiet" onClick={() => openAuth('student')}>Sign in</button><button className="button button-dark header-join" onClick={() => openAuth('student')}>Get started <span>↗</span></button><button className="mobile-menu" aria-label="Toggle menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((value) => !value)}><span /><span /></button></div>
    </header>
    <main className="landing-screen">
      <section className="hero landing-hero">
        <div className="landing-splash">
          <div className="landing-splash-logo"><img src={`${import.meta.env.BASE_URL}hostel-logo.png`} alt="Chuka Hostel" /></div>
          <h1>A hostel within<br/><em>the campus community.</em></h1>
          <p>Off-campus living, connected to Chuka Comrades.</p>
          <div className="landing-splash-actions"><button className="button button-light button-large" onClick={() => openAuth('student')}><StudentSignInIcon/>Student sign in <span>↗</span></button><button className="button landing-landlord-button" onClick={() => openAuth('landlord')}><LandlordSignInIcon/>I’m a landlord <span>→</span></button></div>
        </div>
      </section>
    </main>
    <footer className="landing-footer" aria-label="Chuka Comrades">
      <img src={`${import.meta.env.BASE_URL}chukalogo.png`} alt="Chuka University" />
      <span>Part of the Chuka Comrades community</span>
    </footer>
    </div>
    <AuthDialog key={`${authRole}-${authOpen}`} open={authOpen} initialRole={authRole} onRoleChange={rememberRole} onClose={() => setAuthOpen(false)} onAuthenticated={handleAuthenticated} />
    {staffVerificationMessage && <div className="staff-verification-toast" role="status"><span>{staffVerificationMessage}</span><button type="button" aria-label="Dismiss" onClick={() => setStaffVerificationMessage('')}>×</button></div>}
    {profileLoadError && activeUser && <div className="account-load-overlay" role="alertdialog" aria-modal="true" aria-labelledby="account-load-title"><section><span className="eyebrow">ACCOUNT SIGNED IN</span><h2 id="account-load-title">We couldn’t open your account</h2><p>{profileLoadError}</p><div><button className="button button-dark" onClick={() => { setAuthChecked(false); void checkAccountProfile(activeUser, authRole).finally(() => setAuthChecked(true)); }}>Try again</button><button className="button button-quiet" onClick={handleSignOut}>Sign out</button></div></section></div>}
    {authChecked && activeUser && authRole === 'student' && !studentProfileComplete && <StudentOnboarding key={activeUser.uid} user={activeUser} onComplete={() => void checkAccountProfile(activeUser, 'student')} onSignOut={handleSignOut} />}
    {authChecked && activeUser && authRole === 'student' && studentProfileComplete && studentWelcome && <StudentWelcome name={studentWelcome.name} trialEndsAt={studentWelcome.trialEndsAt} onContinue={() => setStudentWelcome(null)} />}
    {authChecked && activeUser && authRole === 'landlord' && !landlordProfileComplete && <LandlordOnboarding key={activeUser.uid} user={activeUser} rejectionNote={landlordReviewerNote} onComplete={() => void checkAccountProfile(activeUser, 'landlord')} onSignOut={handleSignOut} />}
    {authChecked && activeUser && authRole === 'landlord' && landlordProfileComplete && landlordReviewStatus && !landlordStatusDismissed && <LandlordReviewStatus status={landlordReviewStatus === 'rejected' ? 'pending' : landlordReviewStatus} onSignOut={handleSignOut} onContinue={() => setLandlordStatusDismissed(true)} />}
    {showPreloader && <Preloader ready={authChecked} onDone={dismissPreloader} />}
  </>;
}

