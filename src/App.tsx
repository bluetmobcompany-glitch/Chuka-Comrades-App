import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import Preloader from './components/Preloader';
import AuthDialog, { type AccountRole } from './components/AuthDialog';
import StudentOnboarding from './components/StudentOnboarding';
import { auth, firebaseReady } from './lib/firebase';
import { supabase, supabaseReady } from './lib/supabase';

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
  return <div className="landlord-illustration" aria-hidden="true"><div className="landlord-circle"><div className="mini-building"><span /><span /><span /><span /><i /></div><div className="mini-plant"><b /><i /><i /><i /></div></div><span className="landlord-star">✳</span></div>;
}

export default function App() {
  const [showPreloader, setShowPreloader] = useState(true);
  const [authChecked, setAuthChecked] = useState(!firebaseReady);
  const [activeUser, setActiveUser] = useState<User | null>(null);
  const [studentProfileComplete, setStudentProfileComplete] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [authRole, setAuthRole] = useState<AccountRole>('student');
  const [menuOpen, setMenuOpen] = useState(false);
  const dismissPreloader = useCallback(() => setShowPreloader(false), []);
  const checkStudentProfile = useCallback(async (user: User, role: AccountRole) => {
    if (role !== 'student') { setStudentProfileComplete(true); return; }
    if (!supabaseReady || !supabase) { setStudentProfileComplete(false); return; }
    const { data, error } = await supabase.from('student_profiles').select('user_id').eq('user_id', user.uid).maybeSingle();
    setStudentProfileComplete(!error && Boolean(data));
  }, []);
  useEffect(() => {
    const firebaseAuth = auth;
    if (!firebaseAuth) { setAuthChecked(true); return; }
    setAuthChecked(false);
    return onAuthStateChanged(firebaseAuth, (user) => {
      setActiveUser(user);
      if (!user) { setStudentProfileComplete(false); setAuthChecked(true); return; }
      setAuthChecked(false);
      void checkStudentProfile(user, authRole).finally(() => setAuthChecked(true));
    });
  }, [authRole, checkStudentProfile]);
  const openAuth = (role: AccountRole = 'student') => { setAuthRole(role); setAuthOpen(true); };
  const handleSignOut = () => { if (auth) void signOut(auth); };
  const handleAuthenticated = (user: User, role: AccountRole) => { setActiveUser(user); setAuthRole(role); setAuthOpen(false); };

  return <>
    <header className="site-header" id="top">
      <Brand />
      <nav className={`main-nav${menuOpen ? ' nav-open' : ''}`} aria-label="Main navigation"><a href="#how-it-works" onClick={() => setMenuOpen(false)}>How it works</a><a href="#areas" onClick={() => setMenuOpen(false)}>Explore areas</a><a href="#for-landlords" onClick={() => setMenuOpen(false)}>For landlords</a></nav>
      <div className="header-actions"><button className="button button-quiet" onClick={() => openAuth('student')}>Sign in</button><button className="button button-dark header-join" onClick={() => openAuth('student')}>Get started <span>↗</span></button><button className="mobile-menu" aria-label="Toggle menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((value) => !value)}><span /><span /></button></div>
    </header>
    <main>
      <section className="hero">
        <div className="hero-copy"><div className="eyebrow"><span className="eyebrow-dot" /> CHUKA COMRADES · OFF-CAMPUS HOSTELS</div><h1>Your campus.<br /><em>Your community.</em></h1><p className="hero-subtitle">Find an off-campus hostel in Chuka, compare rooms, and connect with landlords—all through Chuka Comrades.</p><div className="hero-cta"><button className="button button-dark button-large" onClick={() => document.querySelector('#accommodation')?.scrollIntoView({ behavior: 'smooth' })}>Explore off-campus hostels <span>↗</span></button><a className="text-link" href="#how-it-works">See what’s here <span>↓</span></a></div><div className="hero-proof"><div className="proof-avatars" aria-hidden="true"><span>J</span><span>M</span><span>A</span><span className="proof-plus">+</span></div><p><strong>Made for campus life</strong><br /><span>Rooms, community and support in one place</span></p></div></div>
        <HouseIllustration /><div className="hero-bottom"><span>BUILT AROUND STUDENT LIFE</span><span className="hero-line" /><span>CHUKA · KENYA</span></div>
      </section>
      <section className="search-strip" id="accommodation" aria-label="Start your off-campus hostel search"><div className="search-intro"><span className="search-icon">⌕</span><div><b>Find your off-campus space</b><small>Explore Chuka areas and room types.</small></div></div><label className="search-field"><span>AREA</span><select defaultValue=""><option value="">Any area</option><option>Marine</option><option>Chuka Town</option><option>Mungoni</option><option>Slaughter</option><option>Lowlands</option></select></label><label className="search-field"><span>ROOM TYPE</span><select defaultValue=""><option value="">Any room type</option><option>Bedsitter</option><option>Single room</option><option>One-room</option><option>Shared room</option></select></label><button className="button button-green search-button" onClick={() => openAuth('student')}>Search rooms <span>→</span></button></section>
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
    <AuthDialog key={`${authRole}-${authOpen}`} open={authOpen} initialRole={authRole} onRoleChange={setAuthRole} onClose={() => setAuthOpen(false)} onAuthenticated={handleAuthenticated} />
    {authChecked && activeUser && authRole === 'student' && !studentProfileComplete && <StudentOnboarding key={activeUser.uid} user={activeUser} onComplete={() => setStudentProfileComplete(true)} onSignOut={handleSignOut} />}
    {showPreloader && <Preloader ready={authChecked} onDone={dismissPreloader} />}
  </>;
}

