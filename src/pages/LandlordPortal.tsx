import { useEffect, useState, type FormEvent } from 'react';
import { signOut, type User } from 'firebase/auth';
import { ArrowLeft, Building2, CheckCircle2, Clock3, FileCheck2, House, ShieldCheck, UploadCloud } from 'lucide-react';
import { auth } from '../lib/firebase';
import { supabase } from '../lib/supabase';
import GoogleSignInButton from '../components/GoogleSignInButton';
import LandlordDashboard from '../components/LandlordDashboard';
import './LandlordPortal.css';

type Props = { user: User | null; onSignIn: () => Promise<void> };
type Application = { full_name: string; status: 'pending' | 'approved' | 'rejected'; review_note?: string | null; created_at: string; reviewed_at?: string | null };
type DocumentKey = 'selfie' | 'id_front' | 'id_back' | 'ownership_proof';
type SelectedFiles = Record<DocumentKey, File | null>;

const emptyFiles: SelectedFiles = { selfie: null, id_front: null, id_back: null, ownership_proof: null };
const base = import.meta.env.BASE_URL;

const fileLabels: Record<DocumentKey, { title: string; hint: string; accept: string }> = {
  selfie: { title: 'Your selfie', hint: 'A clear, recent photo of your face.', accept: 'image/jpeg,image/png,image/webp' },
  id_front: { title: 'National ID — front', hint: 'Upload a clear image of the front side.', accept: 'image/jpeg,image/png,image/webp' },
  id_back: { title: 'National ID — back', hint: 'Upload a clear image of the reverse side.', accept: 'image/jpeg,image/png,image/webp' },
  ownership_proof: { title: 'Property ownership proof', hint: 'Title, allotment, rates document or management authorisation (PDF or image).', accept: 'image/jpeg,image/png,image/webp,application/pdf' },
};

export default function LandlordPortal({ user, onSignIn }: Props) {
  const [application, setApplication] = useState<Application | null>(null);
  const [checking, setChecking] = useState(Boolean(user));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [fullName, setFullName] = useState(user?.displayName || '');
  const [phone, setPhone] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [nationalId, setNationalId] = useState('');
  const [files, setFiles] = useState<SelectedFiles>(emptyFiles);

  useEffect(() => {
    setFullName(user?.displayName || '');
    if (!user) { setApplication(null); setChecking(false); return; }
    let active = true;
    setChecking(true);
    async function load() {
      if (!supabase) { if (active) { setError('The registration service is not configured. Please contact Chuka Comrades.'); setChecking(false); } return; }
      const { data, error: invokeError } = await supabase.functions.invoke('landlord-onboarding', { body: { action: 'status' } });
      if (!active) return;
      if (invokeError) setError(invokeError.message || 'Could not check your landlord account.');
      else if (data?.error) setError(data.error);
      else setApplication(data?.application ?? null);
      setChecking(false);
    }
    void load();
    return () => { active = false; };
  }, [user]);

  function updateFile(key: DocumentKey, file: File | null) {
    if (file && file.size > 10 * 1024 * 1024) { setError('Each document must be 10 MB or smaller.'); return; }
    if (file && key !== 'ownership_proof' && !file.type.startsWith('image/')) { setError('Selfie and ID images must be JPG, PNG or WebP files.'); return; }
    if (file && key === 'ownership_proof' && !['image/jpeg','image/png','image/webp','application/pdf'].includes(file.type)) { setError('Ownership proof must be a JPG, PNG, WebP or PDF file.'); return; }
    setError('');
    setFiles(previous => ({ ...previous, [key]: file }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || !supabase) { setError('Sign in with Google before submitting.'); return; }
    if (!fullName.trim() || !phone.trim() || !nationalId.trim() || !files.selfie || !files.id_front || !files.id_back || !files.ownership_proof) {
      setError('Complete all fields and upload all four required documents.'); return;
    }
    setBusy(true); setError(''); setNotice('');
    const uploaded: Partial<Record<DocumentKey, string>> = {};
    try {
      for (const key of Object.keys(fileLabels) as DocumentKey[]) {
        const form = new FormData();
        form.append('document_key', key);
        form.append('file', files[key]!);
        const { data: uploadData, error: uploadError } = await supabase.functions.invoke('landlord-onboarding', { body: form });
        if (uploadError) throw new Error(uploadError.message || `Could not upload ${fileLabels[key].title}.`);
        if (uploadData?.error || typeof uploadData?.path !== 'string') {
          throw new Error(uploadData?.error || `Could not upload ${fileLabels[key].title}.`);
        }
        uploaded[key] = uploadData.path;
      }
      const { data, error: submitError } = await supabase.functions.invoke('landlord-onboarding', {
        body: {
          action: 'submit',
          full_name: fullName,
          phone,
          whatsapp: whatsapp.trim() || phone,
          national_id: nationalId,
          documents: uploaded,
        },
      });
      if (submitError) throw submitError;
      if (data?.error) throw new Error(data.error);
      setApplication(data.application);
      setNationalId('');
      setFiles(emptyFiles);
      setNotice('Your application has been submitted securely. The accommodation team will review it.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not submit your application. Please try again.');
      // Uploaded files remain private and can be reviewed or cleaned up by an administrator.
    } finally { setBusy(false); }
  }

  async function handleSignOut() {
    if (auth) await signOut(auth);
    window.location.hash = '';
  }

  if (user && application?.status === 'approved') {
    return <LandlordDashboard user={user} onSignOut={() => { void handleSignOut(); }} />;
  }

  return (
    <div className="landlord-portal">
      <header className="landlord-topbar">
        <a href={base} className="landlord-brand"><img src={`${base}hostel-logo.svg`} alt="Chuka House Connect" /><span><strong>Chuka House Connect</strong><small>Landlord portal</small></span></a>
        <a className="landlord-back" href={base}><ArrowLeft size={16} /> Back to Chuka Comrades</a>
      </header>

      <main className="landlord-main">
        <section className="landlord-intro">
          <span className="landlord-eyebrow"><House size={15} /> CHUKA HOSTEL NETWORK</span>
          <h1>Your properties.<br /><em>One simple dashboard.</em></h1>
          <p>Register as a property owner or authorised manager to list and manage hostels around Chuka.</p>
          <div className="landlord-trust-row"><span><ShieldCheck size={16} /> Identity checks</span><span><Building2 size={16} /> Multiple properties</span><span><FileCheck2 size={16} /> Admin reviewed</span></div>
        </section>

        <section className="landlord-card">
          {!user ? (
            <div className="landlord-signin">
              <div className="landlord-card-icon"><img src={`${base}hostel-logo.svg`} alt="Chuka House Connect" /></div>
              <span className="landlord-step">LANDLORD ACCOUNT</span>
              <h2>Sign in or create your account</h2>
              <p>Use your Google account to access the secure landlord portal. Student accounts cannot be converted into landlord accounts.</p>
              <GoogleSignInButton onClick={() => { setBusy(true); setError(''); void onSignIn().catch(cause => setError(cause instanceof Error ? cause.message : 'Google sign-in failed.')).finally(() => setBusy(false)); }} disabled={busy} label="Continue with Google" />
              {error && <p className="landlord-error" role="alert">{error}</p>}
              <small className="landlord-privacy"><ShieldCheck size={14} /> Your verification documents are private and only available to authorised reviewers.</small>
            </div>
          ) : checking ? (
            <div className="landlord-loading"><span className="landlord-spinner" /> Checking your landlord account…</div>
          ) : application ? (
            <div className="landlord-status">
              <div className={`landlord-status-icon ${application.status}`}>{application.status === 'approved' ? <CheckCircle2 size={28} /> : <Clock3 size={28} />}</div>
              <span className="landlord-step">YOUR APPLICATION</span>
              <h2>{application.status === 'approved' ? 'Your landlord account is approved' : application.status === 'rejected' ? 'Application needs attention' : 'Application under review'}</h2>
              <p>{application.status === 'approved' ? 'You can now continue to the landlord dashboard. Property listing tools will be enabled for your account.' : application.status === 'rejected' ? 'The accommodation team has reviewed your application. Contact support for the next steps.' : 'Your documents have been submitted securely. We will update your account after the accommodation team completes its review.'}</p>
              <div className={`landlord-status-pill ${application.status}`}>{application.status.toUpperCase()}</div>
              {application.review_note && <p className="landlord-review-note">{application.review_note}</p>}
              {application.status === 'approved' && <p className="landlord-success">Your landlord access is active. Property management tools will be added in the next stage.</p>}
              <button className="landlord-secondary" onClick={handleSignOut}>Sign out</button>
            </div>
          ) : (
            <form className="landlord-application" onSubmit={submit}>
              <div className="landlord-form-heading"><span className="landlord-step">STEP 01 · ACCOUNT APPLICATION</span><h2>Set up your landlord account</h2><p>Sign-in email: <strong>{user.email}</strong></p></div>
              <label>Full legal name<input value={fullName} onChange={event => setFullName(event.target.value)} autoComplete="name" required maxLength={120} placeholder="Name as shown on your ID" /></label>
              <div className="landlord-form-grid">
                <label>Phone number<input value={phone} onChange={event => setPhone(event.target.value)} inputMode="tel" autoComplete="tel" required placeholder="0712 345 678" /></label>
                <label>WhatsApp number <span className="landlord-optional">Optional</span><input value={whatsapp} onChange={event => setWhatsapp(event.target.value)} inputMode="tel" placeholder="Same as phone if blank" /></label>
              </div>
              <label>National ID number<input value={nationalId} onChange={event => setNationalId(event.target.value.replace(/\D/g, '').slice(0, 9))} inputMode="numeric" autoComplete="off" required minLength={7} maxLength={9} placeholder="Enter your ID number" /></label>
              <div className="landlord-doc-heading"><span>IDENTITY & PROPERTY DOCUMENTS</span><small>Private uploads · Maximum 10 MB each</small></div>
              <div className="landlord-file-grid">
                {(Object.keys(fileLabels) as DocumentKey[]).map(key => (
                  <label className={`landlord-file-card ${files[key] ? 'has-file' : ''}`} key={key}>
                    <span className="landlord-file-icon"><UploadCloud size={19} /></span>
                    <strong>{fileLabels[key].title}</strong><small>{fileLabels[key].hint}</small>
                    <span className="landlord-file-name">{files[key]?.name || 'Choose file'}</span>
                    <input type="file" accept={fileLabels[key].accept} onChange={event => updateFile(key, event.target.files?.[0] || null)} required />
                  </label>
                ))}
              </div>
              <p className="landlord-consent">By submitting, you confirm that these details are yours and that you are the property owner or are authorised to manage the property. Your national ID number is converted into a secure keyed hash for duplicate checks; the number itself is not stored in the application record.</p>
              {error && <p className="landlord-error" role="alert">{error}</p>}
              {notice && <p className="landlord-success" role="status">{notice}</p>}
              <button className="landlord-primary" type="submit" disabled={busy}>{busy ? 'Submitting securely…' : 'Submit landlord application'}</button>
            </form>
          )}
        </section>
      </main>
      <footer className="landlord-footer">© {new Date().getFullYear()} Chuka Comrades · Chuka House Connect</footer>
    </div>
  );
}
