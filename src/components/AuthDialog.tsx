import { useState, type FormEvent } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { auth, firebaseReady, googleProvider } from '../lib/firebase';
import { staffRoleForEmail } from '../lib/staffAccess';
import GoogleSignInButton from './GoogleSignInButton';

export type AccountRole = 'student' | 'landlord' | 'manager' | 'admin';
type AuthMode = 'signIn' | 'create' | 'forgot';

const roleLabels: Record<AccountRole, string> = {
  student: 'Student',
  landlord: 'Landlord',
  manager: 'Manager',
  admin: 'Admin',
};

type Props = {
  open: boolean;
  initialRole: AccountRole;
  onRoleChange: (role: AccountRole) => void;
  onClose: () => void;
  onAuthenticated: (user: User, role: AccountRole) => void;
};

function readableAuthError(error: unknown) {
  const code = (error as { code?: string })?.code;
  if (code === 'staff/manager-access-required') return 'Staff access is restricted to the approved manager and admin email addresses.';
  if (code === 'staff/verify-email') return 'Verify your staff email using the link we sent, then sign in again.';
  if (code === 'auth/invalid-credential' || code === 'auth/user-not-found' || code === 'auth/wrong-password') return 'That email and password do not match. Check them and try again.';
  if (code === 'auth/email-already-in-use') return 'An account already uses this email. Try signing in instead.';
  if (code === 'auth/weak-password') return 'Choose a stronger password with at least 8 characters.';
  if (code === 'auth/too-many-requests') return 'Too many attempts. Wait a moment, then try again.';
  if (code === 'auth/popup-closed-by-user') return 'The Google sign-in window was closed before sign-in finished.';
  if (code === 'auth/network-request-failed') return 'The connection failed. Check your internet and try again.';
  return 'We could not complete sign-in. Please try again.';
}

function staffError(code: string) { return Object.assign(new Error(code), { code }); }

export default function AuthDialog({ open, initialRole, onRoleChange, onClose, onAuthenticated }: Props) {
  const [role, setRole] = useState<AccountRole>(initialRole);
  const [mode, setMode] = useState<AuthMode>('signIn');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  if (!open) return null;

  const setAccountRole = (next: AccountRole) => {
    setRole(next);
    onRoleChange(next);
    setNotice('');
  };

  const finishAuthentication = async (user: User) => {
    const staffRole = staffRoleForEmail(user.email);
    if (role === 'manager' && !staffRole) {
      await signOut(auth!);
      throw staffError('staff/manager-access-required');
    }
    if (staffRole && !user.emailVerified) {
      await sendEmailVerification(user);
      await signOut(auth!);
      throw staffError('staff/verify-email');
    }
    onAuthenticated(user, staffRole ?? role);
    onClose();
  };

  const handleGoogle = async () => {
    if (mode === 'create' && role === 'manager') {
      setNotice('Manager accounts are created by an administrator.');
      return;
    }
    if (!auth || !firebaseReady) {
      setNotice('Google sign-in is ready in the app. Add the Firebase settings to .env.local to activate it.');
      return;
    }
    setBusy(true);
    setNotice('');
    try {
      const result = await signInWithPopup(auth, googleProvider);
      await finishAuthentication(result.user);
    } catch (error) {
      setNotice(readableAuthError(error));
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setNotice('');
    if (!auth || !firebaseReady) {
      setNotice('Email sign-in is ready in the app. Add the Firebase settings to .env.local to activate it.');
      return;
    }
    if (mode === 'create' && role === 'manager') {
      setNotice('Manager accounts are created by an administrator.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'forgot') {
        await sendPasswordResetEmail(auth, email.trim());
        setMode('signIn');
        setNotice('Password reset link sent. Check your email inbox.');
      } else {
        const result = mode === 'create'
          ? await createUserWithEmailAndPassword(auth, email.trim(), password)
          : await signInWithEmailAndPassword(auth, email.trim(), password);
        await finishAuthentication(result.user);
      }
    } catch (error) {
      setNotice(readableAuthError(error));
    } finally {
      setBusy(false);
    }
  };

  const isForgot = mode === 'forgot';
  const isCreate = mode === 'create';

  return <div className="modal-layer" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <section className="auth-dialog" role="dialog" aria-modal="true" aria-labelledby="auth-title">
      <button className="dialog-close" aria-label="Close sign in dialog" onClick={onClose}>×</button>
      <div className="dialog-brand"><span className="brand-mark"><img src={`${import.meta.env.BASE_URL}hostel-logo.png`} alt="Chuka House Connect" /></span></div>
      <span className="eyebrow">CHUKA COMRADES ACCOMMODATION</span>
      <h2 id="auth-title">{isForgot ? 'Reset your password.' : isCreate ? `Join as a ${roleLabels[role].toLowerCase()}.` : 'Welcome back.'}</h2>
      <p className="dialog-subtitle">{isForgot ? 'We’ll email you a secure password reset link.' : isCreate ? `Create your account, then complete your ${role === 'student' ? 'student' : 'landlord'} profile.` : role === 'manager' ? 'Manager and admin access is assigned from your verified email address.' : `Sign in to continue to your ${roleLabels[role].toLowerCase()} account.`}</p>

      {!isForgot && <div className="role-tabs" role="tablist" aria-label="Account type">
        {(['student', 'landlord', 'manager'] as AccountRole[]).map((item) => <button key={item} className={`role-tab${role === item ? ' active' : ''}`} role="tab" aria-selected={role === item} onClick={() => setAccountRole(item)}>{item === 'manager' ? 'Manager / Admin' : roleLabels[item]}</button>)}
      </div>}

      {!isForgot && <GoogleSignInButton onClick={() => void handleGoogle()} disabled={busy} label={busy ? 'Connecting…' : 'Continue with Google'} />}
      {!isForgot && <div className="form-divider"><span /><small>or use email</small><span /></div>}

      <form onSubmit={(event) => void handleSubmit(event)}>
        <label className="auth-field">Email address
          <input type="email" name="email" placeholder="you@example.com" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
        </label>
        {!isForgot && <label className="auth-field">
          <span className="password-label-row"><span>Password</span>{mode === 'signIn' && <button type="button" className="forgot-link" onClick={() => { setMode('forgot'); setNotice(''); }}>Forgot password?</button>}</span>
          <span className="password-input-wrap">
            <input type={showPassword ? 'text' : 'password'} name="password" placeholder={isCreate ? 'At least 8 characters' : 'Enter your password'} autoComplete={isCreate ? 'new-password' : 'current-password'} minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} required />
            <button type="button" className="password-toggle" aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} onClick={() => setShowPassword((visible) => !visible)}>{showPassword ? 'Hide' : 'Show'}</button>
          </span>
        </label>}
        <button className="button button-dark form-submit" type="submit" disabled={busy}>{busy ? 'Please wait…' : isForgot ? 'Send reset link' : isCreate ? 'Create account' : 'Sign in'} <span>→</span></button>
      </form>

      <p className="dialog-foot">{isForgot ? <button onClick={() => { setMode('signIn'); setNotice(''); }}>← Back to sign in</button> : <>{isCreate ? 'Already registered?' : 'New to Chuka Comrades?'}{' '}<button onClick={() => { setMode(isCreate ? 'signIn' : 'create'); setNotice(''); }}>{isCreate ? 'Sign in instead' : 'Create an account'}</button></>}</p>
      <p className="auth-notice" role="status" aria-live="polite">{notice}</p>
    </section>
  </div>;
}

