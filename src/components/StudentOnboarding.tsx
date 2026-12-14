import { useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import { supabase, supabaseReady } from '../lib/supabase';
import { CHUKA_FACULTIES, CHUKA_PROGRAMMES } from '../lib/chukaProgrammes';

type FeePlan = 'monthly' | 'semester';
type Props = { user: User; onComplete: () => void; onSignOut: () => void };

const FACULTIES = [
  'Faculty of Agriculture',
  'Faculty of Environmental Studies and Resource Development',
  'Faculty of Humanities and Social Sciences',
  'Faculty of Business Studies',
  'Faculty of Education and Resource Development',
  'Faculty of Science and Technology',
  'Faculty of Engineering',
  'School of Nursing',
  'School of Law',
];

function extension(file: File) {
  const ext = file.name.split('.').pop()?.toLowerCase();
  return ext && /^[a-z0-9]{1,8}$/.test(ext) ? ext : 'jpg';
}

export default function StudentOnboarding({ user, onComplete, onSignOut }: Props) {
  const [fullName, setFullName] = useState(user.displayName ?? '');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [faculty, setFaculty] = useState('');
  const [course, setCourse] = useState('');
  const [customCourse, setCustomCourse] = useState('');
  const [yearOfStudy, setYearOfStudy] = useState('');
  const [semester, setSemester] = useState('');
  const [phone, setPhone] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [sameNumber, setSameNumber] = useState(false);
  const [frontId, setFrontId] = useState<File | null>(null);
  const [backId, setBackId] = useState<File | null>(null);
  const [feePlan, setFeePlan] = useState<FeePlan>('semester');
  const [acceptedRules, setAcceptedRules] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const pickFile = (side: 'front' | 'back', file?: File) => {
    if (!file) return;
    if (!file.type.startsWith('image/') && file.type !== 'application/pdf') {
      setError('Upload a clear image or PDF of your student ID.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('Each student ID file must be 10 MB or smaller.');
      return;
    }
    setError('');
    if (side === 'front') setFrontId(file);
    else setBackId(file);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    if (!frontId || !backId) return setError('Upload both sides of your student ID to continue.');
    if (!acceptedRules) return setError('Accept the accommodation rules and subscription terms to continue.');
    const courseValue = course === '__other__' ? customCourse.trim() : course;
    if (!courseValue) return setError('Select your course or enter it if it is not listed.');
    if (!supabaseReady || !supabase) return setError('Supabase is not connected yet. Add its project URL and public anon key to .env.local.');

    setBusy(true);
    const uploadedPaths: string[] = [];
    try {
      const bucket = supabase.storage.from('student-verification');
      const uploadId = Date.now();
      const frontPath = `${user.uid}/student-id-front-${uploadId}.${extension(frontId)}`;
      const backPath = `${user.uid}/student-id-back-${uploadId}.${extension(backId)}`;
      const frontUpload = await bucket.upload(frontPath, frontId, { upsert: true, contentType: frontId.type });
      if (frontUpload.error) throw frontUpload.error;
      uploadedPaths.push(frontPath);
      const backUpload = await bucket.upload(backPath, backId, { upsert: true, contentType: backId.type });
      if (backUpload.error) throw backUpload.error;
      uploadedPaths.push(backPath);

      const { error: saveError } = await supabase.from('student_profiles').upsert({
        user_id: user.uid,
        full_name: fullName.trim(),
        registration_number: registrationNumber.trim().toUpperCase(),
        faculty,
        course: courseValue,
        year_of_study: Number(yearOfStudy),
        semester: Number(semester),
        phone: phone.trim(),
        whatsapp: (sameNumber ? phone : whatsapp).trim(),
        subscription_plan: feePlan,
        student_id_front_path: frontPath,
        student_id_back_path: backPath,
        rules_accepted_at: new Date().toISOString(),
      }, { onConflict: 'user_id' });
      if (saveError) throw saveError;
      onComplete();
    } catch (cause) {
      if (uploadedPaths.length) await supabase.storage.from('student-verification').remove(uploadedPaths);
      const message = cause instanceof Error ? cause.message : 'Could not save your profile. Please try again.';
      setError(message.includes('student_profiles') || message.includes('student-verification')
        ? `${message} Apply the hostel profile migration and private storage bucket before submitting.`
        : message);
    } finally {
      setBusy(false);
    }
  };

  return <div className="modal-layer onboarding-layer">
    <section className="auth-dialog onboarding-dialog" role="dialog" aria-modal="true" aria-labelledby="onboarding-title">
      <div className="onboarding-heading"><span className="eyebrow">ONE-TIME STUDENT SETUP</span><button className="signout-link" type="button" onClick={onSignOut}>Sign out</button></div>
      <h2 id="onboarding-title">Complete your student profile.</h2>
      <p className="dialog-subtitle">Add your details to continue to Chuka Comrades accommodation.</p>
      <form className="onboarding-form" onSubmit={(event) => void handleSubmit(event)}>
        <div className="onboarding-grid">
          <label className="auth-field">Full name<input autoComplete="name" value={fullName} onChange={(event) => setFullName(event.target.value)} required /></label>
          <label className="auth-field">Registration number<input value={registrationNumber} onChange={(event) => setRegistrationNumber(event.target.value)} placeholder="e.g. CHK/00000/2025" required /></label>
          <label className="auth-field">Faculty<select value={faculty} onChange={(event) => { setFaculty(event.target.value); setCourse(''); setCustomCourse(''); }} required><option value="">Select your faculty</option>{CHUKA_FACULTIES.map((item) => <option key={item}>{item}</option>)}</select></label>
          <label className="auth-field">Course / programme<select value={course} onChange={(event) => setCourse(event.target.value)} required disabled={!faculty}><option value="">{faculty ? 'Select your course or programme' : 'Select a faculty first'}</option>{(CHUKA_PROGRAMMES[faculty] ?? []).map((group) => <optgroup key={group.label} label={group.label}>{group.courses.map((item) => <option key={item} value={item}>{item}</option>)}</optgroup>)}{faculty && <option value="__other__">My programme is not listed</option>}</select></label>
          {course === '__other__' && <label className="auth-field">Enter your course / programme<input value={customCourse} onChange={(event) => setCustomCourse(event.target.value)} placeholder="Type your programme name" required /></label>}
          <label className="auth-field">Year of study<select value={yearOfStudy} onChange={(event) => setYearOfStudy(event.target.value)} required><option value="">Select year</option>{[1, 2, 3, 4, 5, 6].map((year) => <option key={year} value={year}>Year {year}</option>)}</select></label>
          <label className="auth-field">Current semester<select value={semester} onChange={(event) => setSemester(event.target.value)} required><option value="">Select semester</option><option value="1">Semester 1</option><option value="2">Semester 2</option></select></label>
          <label className="auth-field">Phone number<input type="tel" autoComplete="tel" value={phone} onChange={(event) => { setPhone(event.target.value); if (sameNumber) setWhatsapp(event.target.value); }} placeholder="+254 7xx xxx xxx" required /></label>
          <label className="auth-field">WhatsApp number<input type="tel" value={sameNumber ? phone : whatsapp} onChange={(event) => setWhatsapp(event.target.value)} placeholder="+254 7xx xxx xxx" required disabled={sameNumber} /></label>
        </div>
        <label className="same-number"><input type="checkbox" checked={sameNumber} onChange={(event) => { const checked = event.target.checked; setSameNumber(checked); if (checked) setWhatsapp(phone); }} /> WhatsApp uses the same number</label>
        <div className="upload-grid">
          <label className="upload-card"><span>Student ID · front</span><small>{frontId?.name ?? 'Choose a clear image or PDF'}</small><input type="file" accept="image/*,application/pdf" onChange={(event) => pickFile('front', event.target.files?.[0])} required /></label>
          <label className="upload-card"><span>Student ID · back</span><small>{backId?.name ?? 'Choose a clear image or PDF'}</small><input type="file" accept="image/*,application/pdf" onChange={(event) => pickFile('back', event.target.files?.[0])} required /></label>
        </div>
        <div className="fee-choice"><span className="fee-choice-title">Choose your system subscription</span><label><input type="radio" name="fee-plan" value="monthly" checked={feePlan === 'monthly'} onChange={() => setFeePlan('monthly')} /><span><strong>KSh 300</strong><small>per month</small></span></label><label><input type="radio" name="fee-plan" value="semester" checked={feePlan === 'semester'} onChange={() => setFeePlan('semester')} /><span><strong>KSh 1,000</strong><small>per semester</small></span></label><small className="fee-note">This records your plan and agreement. Payment checkout will be added in the payments section.</small></div>
        <label className="rules-consent"><input type="checkbox" checked={acceptedRules} onChange={(event) => setAcceptedRules(event.target.checked)} required /><span>I agree to follow the accommodation rules and understand the system subscription fee: KSh 300 per month or KSh 1,000 per semester.</span></label>
        <p className="privacy-note">Your student ID is uploaded to private storage and is only available to you and authorized reviewers.</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="button button-dark form-submit" type="submit" disabled={busy}>{busy ? 'Saving profile…' : 'Save student profile'} <span>→</span></button>
      </form>
    </section>
  </div>;
}
