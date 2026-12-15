import { useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import { supabase, supabaseReady } from '../lib/supabase';

type Props = { user: User; onComplete: () => void; onSignOut: () => void; rejectionNote?: string | null };
type LandlordFiles = { selfie: File | null; frontId: File | null; backId: File | null; ownership: File | null };

function fileExtension(file: File) {
  const extension = file.name.split('.').pop()?.toLowerCase();
  return extension && /^[a-z0-9]{1,8}$/.test(extension) ? extension : 'jpg';
}

export default function LandlordOnboarding({ user, onComplete, onSignOut, rejectionNote }: Props) {
  const [fullName, setFullName] = useState(user.displayName ?? '');
  const [phone, setPhone] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [sameNumber, setSameNumber] = useState(false);
  const [files, setFiles] = useState<LandlordFiles>({ selfie: null, frontId: null, backId: null, ownership: null });
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const chooseFile = (kind: keyof LandlordFiles, file?: File) => {
    if (!file) return;
    if (!file.type.startsWith('image/') && file.type !== 'application/pdf') {
      setError('Upload a clear image or PDF for each verification document.');
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setError('Each document must be 20 MB or smaller.');
      return;
    }
    setError('');
    setFiles((current) => ({ ...current, [kind]: file }));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    if (!files.selfie || !files.frontId || !files.backId || !files.ownership) return setError('Upload your selfie, both sides of your ID, and proof of ownership.');
    if (!acceptedTerms) return setError('Agree to the landlord verification rules and listing fee terms to continue.');
    if (!supabaseReady || !supabase) return setError('Supabase is not connected. Add its URL and public anon key before continuing.');

    setBusy(true);
    const paths: string[] = [];
    try {
      const bucket = supabase.storage.from('landlord-verification');
      const uploadId = Date.now();
      const documents: Array<[keyof LandlordFiles, string, File]> = [
        ['selfie', 'selfie', files.selfie],
        ['frontId', 'id-front', files.frontId],
        ['backId', 'id-back', files.backId],
        ['ownership', 'ownership-proof', files.ownership],
      ];
      const uploaded: Partial<Record<keyof LandlordFiles, string>> = {};
      for (const [kind, prefix, file] of documents) {
        const path = `${user.uid}/${prefix}-${uploadId}.${fileExtension(file)}`;
        const { error: uploadError } = await bucket.upload(path, file, { upsert: false, contentType: file.type });
        if (uploadError) throw uploadError;
        paths.push(path);
        uploaded[kind] = path;
      }

      const { error: saveError } = await supabase.from('landlord_profiles').upsert({
        user_id: user.uid,
        full_name: fullName.trim(),
        phone: phone.trim(),
        whatsapp: (sameNumber ? phone : whatsapp).trim(),
        selfie_path: uploaded.selfie,
        id_front_path: uploaded.frontId,
        id_back_path: uploaded.backId,
        ownership_proof_path: uploaded.ownership,
        terms_accepted_at: new Date().toISOString(),
      }, { onConflict: 'user_id' });
      if (saveError) throw saveError;
      const { error: resubmitError } = await supabase.rpc('resubmit_rejected_landlord_profile');
      if (resubmitError) throw resubmitError;
      onComplete();
    } catch (cause) {
      if (paths.length) await supabase.storage.from('landlord-verification').remove(paths);
      const message = cause instanceof Error ? cause.message : 'Could not save your landlord profile. Please try again.';
      setError(message.includes('landlord_profiles') || message.includes('landlord-verification')
        ? `${message} Apply the landlord onboarding migration and private storage bucket before submitting.`
        : message);
    } finally {
      setBusy(false);
    }
  };

  const uploadField = (kind: keyof LandlordFiles, title: string) => <label className="upload-card" key={kind}>
    <span>{title}</span><small>{files[kind]?.name ?? 'Choose a clear image or PDF'}</small>
    <input type="file" accept="image/*,application/pdf" onChange={(event) => chooseFile(kind, event.target.files?.[0])} required />
  </label>;

  return <div className="modal-layer onboarding-layer">
    <section className="auth-dialog onboarding-dialog landlord-onboarding" role="dialog" aria-modal="true" aria-labelledby="landlord-onboarding-title">
      <div className="onboarding-heading"><span className="eyebrow">LANDLORD VERIFICATION</span><button className="signout-link" type="button" onClick={onSignOut}>Sign out</button></div>
      <h2 id="landlord-onboarding-title">Complete your landlord profile.</h2>
      <p className="dialog-subtitle">Submit your contact details and documents for review before listing rooms on Chuka Comrades.</p>
      {rejectionNote && <p className="landlord-correction-note"><strong>Manager feedback</strong><span>{rejectionNote}</span><small>Correct the information or documents above and submit again for review.</small></p>}
      <form className="onboarding-form" onSubmit={(event) => void handleSubmit(event)}>
        <div className="onboarding-grid">
          <label className="auth-field">Full name<input autoComplete="name" value={fullName} onChange={(event) => setFullName(event.target.value)} required /></label>
          <label className="auth-field">Phone number<input type="tel" autoComplete="tel" value={phone} onChange={(event) => { setPhone(event.target.value); if (sameNumber) setWhatsapp(event.target.value); }} placeholder="+254 7xx xxx xxx" required /></label>
          <label className="auth-field">WhatsApp number<input type="tel" value={sameNumber ? phone : whatsapp} onChange={(event) => setWhatsapp(event.target.value)} placeholder="+254 7xx xxx xxx" required disabled={sameNumber} /></label>
        </div>
        <label className="same-number"><input type="checkbox" checked={sameNumber} onChange={(event) => { const checked = event.target.checked; setSameNumber(checked); if (checked) setWhatsapp(phone); }} /> WhatsApp uses the same number</label>
        <div className="upload-grid">
          {uploadField('selfie', 'Recent selfie')}
          {uploadField('frontId', 'Government ID · front')}
          {uploadField('backId', 'Government ID · back')}
          {uploadField('ownership', 'Proof of ownership')}
        </div>
        <div className="landlord-fee-terms"><span aria-hidden="true">KSh</span><p><strong>Listing fee: KSh 200 per room</strong><small>This is an agreement only. No payment is taken during sign-up. The fee is payable for each room when you list a hostel; you can review the room count and total charge before confirming the listing.</small></p></div>
        <label className="rules-consent"><input type="checkbox" checked={acceptedTerms} onChange={(event) => setAcceptedTerms(event.target.checked)} required /><span>I confirm my documents are genuine, I am authorized to offer accommodation at the properties I list, and I agree to the landlord rules and to pay KSh 200 per room when I list a hostel. I understand no payment is taken during sign-up.</span></label>
        <p className="privacy-note">Your documents are kept in private storage and are only available to you and authorized reviewers. Your profile will be marked pending while the documents are reviewed.</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="button button-dark form-submit" type="submit" disabled={busy}>{busy ? 'Submitting documents…' : 'Submit for verification'} <span>→</span></button>
      </form>
    </section>
  </div>;
}
