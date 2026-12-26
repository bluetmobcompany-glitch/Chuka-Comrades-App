import type { User } from 'firebase/auth';
import { Building2, ClipboardCheck, House, LogOut, ShieldCheck } from 'lucide-react';
import { signOut } from 'firebase/auth';
import { auth } from '../lib/firebase';
import './AccommodationManager.css';

type Props = { user: User | null; onSignIn: () => Promise<void> };

const base = import.meta.env.BASE_URL;
const MANAGER_EMAIL = 'barasasido@gmail.com';

export default function AccommodationManager({ user, onSignIn }: Props) {
  const authorised = user?.email?.trim().toLowerCase() === MANAGER_EMAIL;
  async function leave() {
    if (auth) await signOut(auth);
    window.location.hash = '';
  }

  return <div className="accommodation-manager">
    <header className="am-topbar">
      <a className="am-brand" href={base}><img src={`${base}hostel-logo.svg`} alt="Chuka House Connect" /><span><strong>CHUKA HOUSE CONNECT</strong><small>Accommodation management</small></span></a>
      {user && authorised && <button className="am-signout" onClick={leave}><LogOut size={16}/> Sign out</button>}
    </header>
    <main className="am-main">
      <div className="am-welcome">
        <span className="am-kicker"><ShieldCheck size={15}/> RESTRICTED STAFF PROFILE</span>
        <h1>Accommodation <em>Manager</em></h1>
        <p>Central control for Chuka House Connect properties, landlord applications and accommodation listings.</p>
      </div>
      {!user ? <section className="am-card am-login">
        <div className="am-icon"><ShieldCheck size={28}/></div>
        <h2>Manager sign in</h2>
        <p>This profile is restricted to the authorised accommodation manager email.</p>
        <button className="am-primary" onClick={() => void onSignIn()}>Continue with Google</button>
      </section> : !authorised ? <section className="am-card am-denied">
        <ShieldCheck size={28}/><h2>Access not authorised</h2>
        <p>This Google account is not permitted to access the accommodation manager profile.</p>
        <button className="am-primary" onClick={leave}>Sign out</button>
      </section> : <section className="am-dashboard">
        <div className="am-account"><div className="am-avatar">{(user.displayName || 'A').charAt(0).toUpperCase()}</div><div><strong>{user.displayName || 'Accommodation Manager'}</strong><small>{MANAGER_EMAIL}</small></div><span className="am-authorised"><ShieldCheck size={14}/> Authorised</span></div>
        <div className="am-grid">
          <article className="am-card"><div className="am-card-icon"><House/></div><h2>Hostel & property management</h2><p>Review and manage registered hostels, property details, room availability and listings.</p><span className="am-coming">Management workspace</span></article>
          <article className="am-card"><div className="am-card-icon"><ClipboardCheck/></div><h2>Landlord applications</h2><p>Review landlord identity documents, verify ownership or management authority, and approve or reject applications.</p><span className="am-coming">Review workspace</span></article>
          <article className="am-card"><div className="am-card-icon"><Building2/></div><h2>Accommodation oversight</h2><p>Monitor accommodation records and maintain accurate information for Chuka students.</p><span className="am-coming">Operations workspace</span></article>
        </div>
        <p className="am-security">Only {MANAGER_EMAIL} is authorised for this manager profile. Landlord and student accounts cannot enter this workspace.</p>
      </section>}
    </main>
    <footer>© {new Date().getFullYear()} Chuka Comrades · Chuka House Connect</footer>
  </div>;
}
