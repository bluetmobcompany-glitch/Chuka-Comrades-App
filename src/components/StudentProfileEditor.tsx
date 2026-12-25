import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { updateProfile, type User } from 'firebase/auth'
import { supabase } from '../lib/supabase'

type StudentProfileEditorProps = { user: User; onClose: () => void }
type StudentDetails = {
  full_name: string
  registration_number: string
  faculty: string
  course: string
  year_of_study: string
  semester: string
  phone: string
  whatsapp: string
}
const emptyDetails: StudentDetails = {
  full_name: '', registration_number: '', faculty: '', course: '',
  year_of_study: '', semester: '', phone: '', whatsapp: '',
}
function extension(file: File) {
  const ext = file.name.split('.').pop()?.toLowerCase()
  return ext && /^[a-z0-9]{1,8}$/.test(ext) ? ext : 'jpg'
}

export default function StudentProfileEditor({ user, onClose }: StudentProfileEditorProps) {
  const [details, setDetails] = useState<StudentDetails>(emptyDetails)
  const [displayName, setDisplayName] = useState(user.displayName ?? '')
  const [photoUrl, setPhotoUrl] = useState(user.photoURL ?? '')
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const previewUrl = useRef('')

  useEffect(() => {
    let active = true
    async function load() {
      if (!supabase) {
        if (active) { setError('Supabase is not configured.'); setLoading(false) }
        return
      }
      const { data, error: loadError } = await supabase.from('profiles')
        .select('display_name,photo_url,registration_number,class_faculty,class_course,class_year,class_semester,phone,whatsapp')
        .eq('id', user.uid).maybeSingle()
      if (!active) return
      if (loadError) setError(loadError.message)
      if (data?.display_name) setDisplayName(data.display_name)
      if (data?.photo_url) setPhotoUrl(data.photo_url)
      setDetails({
        full_name: data?.display_name ?? user.displayName ?? '',
        registration_number: data?.registration_number ?? '',
        faculty: data?.class_faculty ?? '',
        course: data?.class_course ?? '',
        year_of_study: data?.class_year ? String(data.class_year) : '',
        semester: data?.class_semester ? String(data.class_semester) : '',
        phone: data?.phone ?? '',
        whatsapp: data?.whatsapp ?? '',
      })
      setLoading(false)
    }
    void load()
    return () => { active = false }
  }, [user.uid, user.displayName])

  useEffect(() => () => {
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current)
  }, [])

  const setField = (field: keyof StudentDetails, value: string) =>
    setDetails(current => ({ ...current, [field]: value }))

  const pickPhoto = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    if (!file.type.startsWith('image/')) { setError('Choose an image file.'); return }
    if (file.size > 5 * 1024 * 1024) { setError('Your profile picture must be 5 MB or smaller.'); return }
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current)
    previewUrl.current = URL.createObjectURL(file)
    setPhotoFile(file)
    setPhotoUrl(previewUrl.current)
    setError('')
  }

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase) { setError('Supabase is not configured.'); return }
    const year = Number(details.year_of_study)
    const semester = Number(details.semester)
    if (!details.full_name.trim() || !details.registration_number.trim() || !details.faculty.trim() || !details.course.trim()) {
      setError('Please complete your name, registration number, faculty and course.')
      return
    }
    if (!Number.isInteger(year) || year < 1 || year > 6 || ![1, 2].includes(semester)) {
      setError('Enter a valid year of study (1–6) and semester (1 or 2).')
      return
    }
    setSaving(true)
    setError('')
    setMessage('')
    let uploadedPath = ''
    try {
      let nextPhotoUrl = photoUrl || null
      if (photoFile) {
        const path = `${user.uid}/profile-${Date.now()}.${extension(photoFile)}`
        const { error: uploadError } = await supabase.storage.from('user-avatars').upload(path, photoFile, {
          upsert: true, contentType: photoFile.type,
        })
        if (uploadError) throw uploadError
        uploadedPath = path
        nextPhotoUrl = supabase.storage.from('user-avatars').getPublicUrl(path).data.publicUrl
      }
      const name = details.full_name.trim()
      const registrationNumber = details.registration_number.trim().toUpperCase()
      const { error: profileError } = await supabase.from('profiles').upsert({
        id: user.uid,
        email: user.email,
        display_name: name,
        photo_url: nextPhotoUrl,
        registration_number: registrationNumber,
        class_faculty: details.faculty.trim(),
        class_course: details.course.trim(),
        class_year: year,
        class_semester: semester,
        phone: details.phone.trim() || null,
        whatsapp: details.whatsapp.trim() || null,
      }, { onConflict: 'id' })
      if (profileError) throw profileError
      await updateProfile(user, { displayName: name, photoURL: nextPhotoUrl })
      setDisplayName(name)
      setPhotoUrl(nextPhotoUrl ?? '')
      setPhotoFile(null)
      setMessage('Your student profile has been saved.')
    } catch (cause) {
      if (uploadedPath) await supabase.storage.from('user-avatars').remove([uploadedPath])
      setError(cause instanceof Error ? cause.message : 'Could not save your profile. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  const initials = (displayName || user.email || 'S').trim().split(/\\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()
  return <div className="student-profile-backdrop" onMouseDown={event => event.target === event.currentTarget && onClose()}>
    <section className="student-profile-dialog" role="dialog" aria-modal="true" aria-labelledby="student-profile-title">
      <button className="student-profile-close" type="button" onClick={onClose} aria-label="Close profile">×</button>
      <div className="student-profile-dialog-heading">
        <span className="student-profile-photo">{photoUrl ? <img src={photoUrl} alt="Your profile" /> : <b>{initials}</b>}</span>
        <div><small>YOUR ACCOUNT</small><h2 id="student-profile-title">Edit your profile</h2><p>{user.email}</p></div>
      </div>
      {loading ? <p className="student-profile-loading">Loading your details…</p> : <form className="student-profile-form" onSubmit={event => void save(event)}>
        <label className="student-profile-photo-input">Profile picture<input type="file" accept="image/*" onChange={pickPhoto} /><small>{photoFile?.name ?? 'Choose an image (maximum 5 MB)'}</small></label>
        <div className="student-profile-fields">
          <label>Full name<input value={details.full_name} onChange={event => setField('full_name', event.target.value)} required /></label>
          <label>Email address<input value={user.email ?? ''} readOnly /></label>
          <label>Registration number<input value={details.registration_number} onChange={event => setField('registration_number', event.target.value)} required /></label>
          <label>Faculty<input value={details.faculty} onChange={event => setField('faculty', event.target.value)} required /></label>
          <label>Course<input value={details.course} onChange={event => setField('course', event.target.value)} required /></label>
          <label>Year of study<select value={details.year_of_study} onChange={event => setField('year_of_study', event.target.value)} required><option value="">Select year</option>{[1,2,3,4,5,6].map(value => <option key={value} value={value}>{value}</option>)}</select></label>
          <label>Semester<select value={details.semester} onChange={event => setField('semester', event.target.value)} required><option value="">Select semester</option><option value="1">Semester 1</option><option value="2">Semester 2</option></select></label>
          <label>Phone number<input type="tel" value={details.phone} onChange={event => setField('phone', event.target.value)} /></label>
          <label>WhatsApp number<input type="tel" value={details.whatsapp} onChange={event => setField('whatsapp', event.target.value)} /></label>
        </div>
        {error && <p className="student-profile-error" role="alert">{error}</p>}
        {message && <p className="student-profile-success" role="status">{message}</p>}
        <div className="student-profile-actions"><button type="button" className="student-profile-cancel" onClick={onClose}>Cancel</button><button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save changes'}</button></div>
      </form>}
    </section>
  </div>
}
