import { useCallback, useEffect, useState, type FormEvent } from 'react'
import type { User } from 'firebase/auth'
import { ArrowLeft, BadgeCheck, Building2, Clock3, GraduationCap, MapPin, ShieldCheck } from 'lucide-react'
import { signInWithPopup, signOut } from 'firebase/auth'
import { supabase } from '../lib/supabase'
import { auth, googleProvider } from '../lib/firebase'
import { markSignedOut } from '../lib/session'
import GoogleSignInButton from '../components/GoogleSignInButton'
import './Hostel.css'

type Role = 'student' | 'landlord'
type FileKey = 'studentFront' | 'studentBack' | 'selfie' | 'idFront' | 'idBack' | 'ownership'
type Listing = { id: string; name: string; area: string; nearby_landmark: string | null; google_maps_url: string | null; provided_items: string | null; rent_inclusions: string | null }
type AcademicDefaults = { faculty: string; course: string; year: number; semester: number }

const emptyFiles: Record<FileKey, File | null> = { studentFront: null, studentBack: null, selfie: null, idFront: null, idBack: null, ownership: null }

export default function Hostel({ user, landlordOnly = false }: { user: User | null; landlordOnly?: boolean }) {
  const [role, setRole] = useState<Role>(landlordOnly ? 'landlord' : 'student')
  const [claimedRole, setClaimedRole] = useState<Role | null>(null)
  const [hasStudentData, setHasStudentData] = useState(false)
  const [profile, setProfile] = useState<Record<string, any> | null>(null)
  const [academic, setAcademic] = useState<AcademicDefaults | null>(null)
  const [trial, setTrial] = useState<{ trial_ends_at: string; paid_until: string | null; has_access: boolean; access_type: string } | null>(null)
  const [listings, setListings] = useState<Listing[]>([])
  const [rooms, setRooms] = useState<Record<string, any[]>>({})
  const [files, setFiles] = useState(emptyFiles)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const refresh = useCallback(async () => {
    if (!supabase) { setError('Supabase is not configured. Add the Supabase URL and anon key.'); setLoading(false); return }
    setLoading(true); setError('')
    try {
      if (user) {
        const { data: roleRow, error: roleError } = await supabase.from('hostel_account_roles').select('account_role').eq('user_id', user.uid).maybeSingle()
        if (roleError) throw roleError
        if (roleRow?.account_role === 'student' || roleRow?.account_role === 'landlord') { setClaimedRole(roleRow.account_role); setRole(roleRow.account_role) }
        if (role === 'student') {
          const { data: classData } = await supabase.from('profiles').select('class_faculty,class_course,class_year,class_semester,display_name').eq('id', user.uid).maybeSingle()
          if (classData) {
            setAcademic({ faculty: classData.class_faculty ?? '', course: classData.class_course ?? '', year: classData.class_year ?? 1, semester: classData.class_semester ?? 1 })
            if (classData.class_faculty && classData.class_course) setHasStudentData(true)
          }
        }
        const table = role === 'student' ? 'student_profiles' : 'landlord_profiles'
        const { data, error: profileError } = await supabase.from(table).select('*').eq('user_id', user.uid).maybeSingle()
        if (profileError) throw profileError
        setProfile(data)
        if (role === 'student' && data) setHasStudentData(true)
        if (role === 'student' && data) {
          const { data: access, error: accessError } = await supabase.rpc('student_subscription_status')
          if (accessError) throw accessError
          setTrial((access?.[0] ?? null) as typeof trial)
        } else setTrial(null)
      } else setProfile(null)
      const { data: rows, error: listingError } = await supabase.from('hostel_listings').select('id,name,area,nearby_landmark,google_maps_url,provided_items,rent_inclusions').eq('listing_status', 'approved').order('created_at', { ascending: false })
      if (listingError) throw listingError
      const list = (rows ?? []) as Listing[]
      setListings(list)
      if (list.length) {
        const { data: roomRows, error: roomError } = await supabase.from('hostel_rooms').select('id,hostel_id,room_number,room_type,deposit_kes,rent_kes,rent_period,sharing_capacity').in('hostel_id', list.map((item) => item.id))
        if (roomError) throw roomError
        setRooms((roomRows ?? []).reduce((groups: Record<string, any[]>, room: any) => { (groups[room.hostel_id] ??= []).push(room); return groups }, {}))
      }
    } catch (e) { setError(e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e || 'Could not load hostel data.')) }
    finally { setLoading(false) }
  }, [user, role])

  useEffect(() => { void refresh() }, [refresh])

  async function upload(file: File, bucket: string, uid: string, key: string) {
    const extension = file.name.split('.').pop()?.toLowerCase() || 'jpg'
    const path = `${uid}/${key}-${crypto.randomUUID()}.${extension}`
    const { error: uploadError } = await supabase!.storage.from(bucket).upload(path, file, { contentType: file.type, upsert: false })
    if (uploadError) throw uploadError
    return path
  }

  async function submitStudent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!supabase || !user) return
    if (!files.studentFront || !files.studentBack) { setError('Upload both sides of your student ID.'); return }
    const form = new FormData(event.currentTarget); setBusy(true); setError(''); setNotice('')
    try {
      const { error: roleError } = await supabase.rpc('hostel_claim_account_role', { p_role: 'student' })
      if (roleError) throw roleError
      setClaimedRole('student')
      const front = await upload(files.studentFront, 'student-verification', user.uid, 'student-id-front')
      const back = await upload(files.studentBack, 'student-verification', user.uid, 'student-id-back')
      const { error: saveError } = await supabase.from('student_profiles').upsert({ user_id: user.uid, full_name: String(form.get('fullName')).trim(), registration_number: String(form.get('registrationNumber')).trim().toUpperCase(), faculty: String(form.get('faculty')), course: String(form.get('course')).trim(), year_of_study: Number(form.get('year')), semester: Number(form.get('semester')), phone: String(form.get('phone')).trim(), whatsapp: String(form.get('whatsapp')).trim(), subscription_plan: 'monthly', student_id_front_path: front, student_id_back_path: back, rules_accepted_at: new Date().toISOString() }, { onConflict: 'user_id' })
      if (saveError) throw saveError
      setFiles(emptyFiles); setNotice('Student profile saved. Your 7-day free hostel access has started.'); await refresh()
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save your student profile.') }
    finally { setBusy(false) }
  }

  async function submitLandlord(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!supabase || !user) return
    if (!files.selfie || !files.idFront || !files.idBack || !files.ownership) { setError('Upload your selfie, both sides of your ID, and proof of ownership.'); return }
    const form = new FormData(event.currentTarget); setBusy(true); setError(''); setNotice('')
    try {
      const { error: roleError } = await supabase.rpc('hostel_claim_account_role', { p_role: 'landlord' })
      if (roleError) throw roleError
      setClaimedRole('landlord')
      const [selfie, front, back, proof] = await Promise.all([
        upload(files.selfie, 'landlord-verification', user.uid, 'selfie'), upload(files.idFront, 'landlord-verification', user.uid, 'id-front'), upload(files.idBack, 'landlord-verification', user.uid, 'id-back'), upload(files.ownership, 'landlord-verification', user.uid, 'ownership-proof'),
      ])
      const { error: saveError } = await supabase.from('landlord_profiles').upsert({ user_id: user.uid, full_name: String(form.get('fullName')).trim(), phone: String(form.get('phone')).trim(), whatsapp: String(form.get('whatsapp')).trim(), selfie_path: selfie, id_front_path: front, id_back_path: back, ownership_proof_path: proof, terms_accepted_at: new Date().toISOString() }, { onConflict: 'user_id' })
      if (saveError) throw saveError
      setFiles(emptyFiles); setNotice('Application submitted. Your documents are waiting for manager review.'); await refresh()
      window.dispatchEvent(new Event('hostel-role-updated'))
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not submit your landlord application.') }
    finally { setBusy(false) }
  }

  async function startSubscription() {
    if (!supabase) return
    setBusy(true); setError('')
    try {
      const { data, error: paymentError } = await supabase.functions.invoke('start-student-subscription', { body: { plan: 'monthly' } })
      if (paymentError) throw paymentError
      if (data?.authorization_url) window.location.assign(data.authorization_url)
      else if (data?.redirect_url) window.location.assign(data.redirect_url)
      else throw new Error(data?.error || 'The payment service did not return a checkout link.')
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not start subscription payment.') }
    finally { setBusy(false) }
  }

  async function handleSignOut() {
    if (!auth) return
    markSignedOut()
    await signOut(auth)
    window.location.hash = '#home'
  }

  function fileField(key: FileKey, label: string, accept = 'image/*,.pdf') {
    return <label className="hs-new-file" key={key}>{label}<input type="file" accept={accept} onChange={(e) => setFiles((old) => ({ ...old, [key]: e.target.files?.[0] ?? null }))} />{files[key] && <small>{files[key]!.name}</small>}</label>
  }

  return <div className="hs">
    <header className="hs-top">{!landlordOnly && <a className="hs-back" href="#services"><ArrowLeft size={16} /> Chuka Comrades</a>}<span className="hs-brand"><img src={`${import.meta.env.BASE_URL}hostel-logo.png`} alt="" /><strong>{landlordOnly ? 'Landlord portal' : 'Hostel Connect'}</strong></span><span className="hs-account">{user?.displayName || user?.email || 'Sign in required'}</span>{landlordOnly && <button className="hs-btn hs-btn-soft" onClick={() => void handleSignOut()}>Sign out</button>}</header>
    <main className="hs-main hs-new">
      {!landlordOnly && <section className="hs-hero" style={{ '--hostel-bg': `url(${import.meta.env.BASE_URL}hostel-bg.jpeg)` } as React.CSSProperties}><span className="hs-kicker">CHUKA COMRADES · OFF-CAMPUS ACCOMMODATION</span><h1>Find a place to feel at home.</h1><p>Browse approved rooms, keep your hostel details together, and get support during your stay.</p></section>}
      {!user ? <section className="hs-new-panel"><h2>Sign in to continue</h2><p>Use your existing Chuka Comrades account to set up your student or landlord profile.</p><GoogleSignInButton onClick={() => { if (auth) void signInWithPopup(auth, googleProvider).catch(() => setError('Sign-in could not be completed. Please try again.')) }} label="Continue with Chuka Comrades" /></section> : <>
        {!profile && <section className="hs-new-panel"><div className="hs-new-role"><button type="button" disabled={Boolean(claimedRole || landlordOnly)} className={role === 'student' ? 'selected' : ''} onClick={() => setRole('student')}><GraduationCap /> Student</button>{!hasStudentData && <button type="button" disabled={Boolean(claimedRole || landlordOnly)} className={role === 'landlord' ? 'selected' : ''} onClick={() => setRole('landlord')}><Building2 /> Landlord</button>}</div>{claimedRole && <p>This account is registered as a {claimedRole}. Hostel accounts have one role and cannot switch portals.</p>}
          {role === 'student' ? <><h2>Set up your student profile</h2><p>Your first 7 days of hostel access are free. Use your existing signed-in account.</p><form key={`${user.uid}-${academic?.course ?? ''}`} className="hs-new-form" onSubmit={(e) => void submitStudent(e)}><label>Full name<input name="fullName" defaultValue={user.displayName ?? ''} required minLength={3} /></label><label>Registration number<input name="registrationNumber" required placeholder="e.g. EB24/12345/24" /></label><label>Faculty<input name="faculty" defaultValue={academic?.faculty ?? ''} required /></label><label>Course<input name="course" defaultValue={academic?.course ?? ''} required /></label><label>Year of study<select name="year" defaultValue={academic?.year ?? 1} required>{[1,2,3,4,5,6].map((n)=><option key={n}>{n}</option>)}</select></label><label>Semester<select name="semester" defaultValue={academic?.semester ?? 1} required><option>1</option><option>2</option></select></label><label>Phone number<input name="phone" type="tel" required /></label><label>WhatsApp number<input name="whatsapp" type="tel" required /></label>{fileField('studentFront','Student ID front')}{fileField('studentBack','Student ID back')}<label className="hs-new-consent"><input type="checkbox" required /> I agree to the hostel rules and subscription terms. The first 7 days are free; ongoing access requires a subscription.</label><button className="hs-btn hs-btn-green" disabled={busy}>{busy ? 'Saving…' : 'Start my free 7 days'}</button></form></> : <><h2>Apply as a landlord</h2><p>Submit your details for accommodation manager verification. Listing tools unlock after approval.</p><form className="hs-new-form" onSubmit={(e) => void submitLandlord(e)}><label>Full name<input name="fullName" defaultValue={user.displayName ?? ''} required /></label><label>Phone number<input name="phone" type="tel" required /></label><label>WhatsApp number<input name="whatsapp" type="tel" required /></label>{fileField('selfie','Selfie')}{fileField('idFront','National ID front')}{fileField('idBack','National ID back')}{fileField('ownership','Proof of ownership')}<button className="hs-btn hs-btn-green" disabled={busy}>{busy ? 'Submitting…' : 'Submit for manager review'}</button></form><p className="hs-new-note"><ShieldCheck size={15} /> Documents are stored in your private verification folder.</p></>}</section>}
        {profile && role === 'student' && <><section className="hs-new-panel hs-new-welcome"><BadgeCheck /><div><h2>Welcome, {profile.full_name}</h2><p>{trial?.has_access ? `Hostel access active${trial.access_type === 'trial' ? ` · free trial ends ${new Date(trial.trial_ends_at).toLocaleDateString()}` : ''}.` : 'Your free trial has ended. Subscribe to continue using hostel features.'}</p></div>{trial?.has_access === false && <button className="hs-btn hs-btn-green" onClick={() => void startSubscription()} disabled={busy}>{busy ? 'Opening…' : 'Subscribe with Pesapal'}</button>}</section><nav className="hs-new-tabs"><button className="selected">Browse hostels</button><button onClick={() => setNotice('Your hostel assignment will appear here once your landlord links your registration number to a room.')}>My hostel</button></nav></>}
        {profile && role === 'landlord' && <section className="hs-new-panel hs-new-welcome">{profile.verification_status === 'approved' ? <><BadgeCheck /><div><h2>Landlord profile approved</h2><p>Your landlord tools are ready.</p></div></> : <><Clock3 /><div><h2>Application {profile.verification_status === 'rejected' ? 'needs updates' : 'under review'}</h2><p>The accommodation manager will review your identity and ownership documents.</p></div></>}</section>}
      </>}
      {error && <p className="hs-error" role="alert">{error}</p>}{notice && <p className="hs-ok" role="status">{notice}</p>}
      {!landlordOnly && <section><div className="hs-new-heading"><MapPin /><h2>Browse approved hostels</h2></div>{loading ? <p className="hs-empty">Loading approved hostels…</p> : listings.length === 0 ? <p className="hs-empty">No approved hostel listings are available yet.</p> : <div className="hs-grid">{listings.map((item) => <article className="hs-card" key={item.id}><div className="hs-card-body"><h3>{item.name}</h3><p className="hs-loc">{item.area}{item.nearby_landmark ? ` · ${item.nearby_landmark}` : ''}</p>{(rooms[item.id] ?? []).map((r) => <p className="hs-loc" key={r.id}>{r.room_type} · {r.room_number} · KSh {Number(r.rent_kes).toLocaleString()} / {r.rent_period} · Deposit KSh {Number(r.deposit_kes).toLocaleString()}</p>)}{item.provided_items && <p>{item.provided_items}</p>}{item.google_maps_url && <a href={item.google_maps_url} target="_blank" rel="noreferrer">Open map</a>}</div></article>)}</div>}</section>}
    </main>
  </div>
}
