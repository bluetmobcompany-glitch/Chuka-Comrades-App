import { useEffect, useMemo, useState, type FormEvent } from 'react'
import type { User } from 'firebase/auth'
import { ArrowRight, CalendarDays, Check, GraduationCap, Pencil, Users } from 'lucide-react'
import { CHUKA_FACULTIES, CHUKA_PROGRAMMES } from '../lib/chukaProgrammes'
import { getStudentClass, saveStudentClass, type StudentClassProfile } from '../lib/profile'

import './MyClassCard.css'

type Draft = { faculty: string; course: string; year: string; semester: string; classRepRequested: boolean }
const emptyDraft: Draft = { faculty: '', course: '', year: '', semester: '', classRepRequested: false }

export default function MyClassCard({ user, onSignIn }: { user: User | null; onSignIn: () => void }) {
  const [studentClass, setStudentClass] = useState<StudentClassProfile | null>(null)
  const [draft, setDraft] = useState<Draft>(emptyDraft)
  const [editing, setEditing] = useState(false)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    setStudentClass(null)
    setDraft(emptyDraft)
    setEditing(false)
    setError('')
    setMessage('')
    if (!user) return
    setLoading(true)
    void getStudentClass(user).then((result) => {
      if (cancelled) return
      if (result.error) setError(`Could not load your class: ${result.error}`)
      if (result.data) {
        setStudentClass(result.data)
        setDraft({ ...result.data, year: String(result.data.year), semester: String(result.data.semester) })
      }
    }).catch(() => {
      if (!cancelled) setError('Could not load your class details. Please try again.')
    }).finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [user])

  const courses = useMemo(() => {
    const groups = CHUKA_PROGRAMMES[draft.faculty] ?? []
    return groups.flatMap((group) => group.courses.map((course) => ({ course, level: group.label })))
  }, [draft.faculty])

  function chooseFaculty(faculty: string) {
    setDraft((current) => ({ ...current, faculty, course: '' }))
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!user) return
    setSaving(true)
    setError('')
    setMessage('')
    const next: StudentClassProfile = {
      faculty: draft.faculty,
      course: draft.course,
      year: Number(draft.year),
      semester: Number(draft.semester),
      classRepRequested: draft.classRepRequested,
    }
    try {
      const result = await saveStudentClass(user, next)
      if (result.error) { setError(`Could not save your class: ${result.error}`); return }
      setStudentClass(next)
      setDraft({ ...next, year: String(next.year), semester: String(next.semester) })
      setEditing(false)
      setMessage('Your class details are saved.')
    } catch {
      setError('Could not save your class details. Check your connection and try again.')
    } finally { setSaving(false) }
  }

  return <article className="student-tool-card my-class-card">
    <span className="student-tool-icon"><GraduationCap size={22} /></span>
    <span className="student-tool-title">My class</span>
    <span className="student-tool-description">Class announcements, shared units and class activities.</span>
    {loading ? <p className="my-class-status">Loading your class…</p> : studentClass && !editing ? <>
      <div className="my-class-summary">
        <div className="my-class-course-block">
          <span className="my-class-eyebrow">YOUR PROGRAMME</span>
          <strong>{studentClass.course}</strong>
        </div>
        <dl className="my-class-details">
          <div><dt>Faculty</dt><dd>{studentClass.faculty}</dd></div>
          <div><dt>Year of study</dt><dd>{studentClass.year}</dd></div>
          <div><dt>Semester</dt><dd>{studentClass.semester}</dd></div>
        </dl>
        {studentClass.classRepRequested && <span className="my-class-rep"><Users size={14} /> Class rep request · Awaiting verification</span>}
      </div>
      <div className="my-class-profile-footer">
        <span className="my-class-timetable"><CalendarDays size={15} /> Timetable <small>In development</small></span>
        <button className="my-class-edit" type="button" onClick={() => { setEditing(true); setMessage(''); setError('') }}><Pencil size={14} /> Edit details</button>
      </div>
    </> : !user ? <>
      <span className="student-tool-subfeature"><CalendarDays size={15} /> Timetable · In development</span>
      <button className="my-class-action" type="button" onClick={onSignIn}>Sign in to set up your class <ArrowRight size={15} /></button>
    </> : <>
      <p className="my-class-prompt">Add your course details to connect with your classmates.</p>
      <form className="my-class-form" onSubmit={submit}>
        <label>Faculty<select required value={draft.faculty} onChange={(event) => chooseFaculty(event.target.value)}><option value="">Choose your faculty</option>{CHUKA_FACULTIES.map((faculty) => <option key={faculty} value={faculty}>{faculty}</option>)}</select></label>
        <label>Course<select required value={draft.course} disabled={!draft.faculty} onChange={(event) => setDraft((current) => ({ ...current, course: event.target.value }))}><option value="">{draft.faculty ? 'Choose your course' : 'Choose a faculty first'}</option>{courses.map(({ course, level }) => <option key={`${level}-${course}`} value={course}>{course} · {level}</option>)}</select></label>
        <div className="my-class-select-row">
          <label>Year of study<select required value={draft.year} onChange={(event) => setDraft((current) => ({ ...current, year: event.target.value }))}><option value="">Year</option>{Array.from({ length: 6 }, (_, index) => index + 1).map((year) => <option key={year} value={year}>Year {year}</option>)}</select></label>
          <label>Semester<select required value={draft.semester} onChange={(event) => setDraft((current) => ({ ...current, semester: event.target.value }))}><option value="">Semester</option>{[1, 2, 3].map((semester) => <option key={semester} value={semester}>Semester {semester}</option>)}</select></label>
        </div>
        <label className="my-class-rep-choice"><input type="checkbox" checked={draft.classRepRequested} onChange={(event) => setDraft((current) => ({ ...current, classRepRequested: event.target.checked }))} /><span><strong>I am the class representative</strong><small>Your request will be verified before class rep tools are enabled.</small></span></label>
        <div className="my-class-form-actions">
          {studentClass && <button className="my-class-cancel" type="button" onClick={() => { setDraft({ ...studentClass, year: String(studentClass.year), semester: String(studentClass.semester) }); setEditing(false); setError('') }}>Cancel</button>}
          <button className="my-class-action" type="submit" disabled={saving}>{saving ? 'Saving…' : <><Check size={15} /> Save my class</>}</button>
        </div>
      </form>
    </>}
    {error && <p className="my-class-error" role="alert">{error}</p>}
    {message && <p className="my-class-success" role="status">{message}</p>}
    {!editing && !studentClass && <span className="student-tool-state">{user ? 'Set up your class' : 'Sign in to get started'}<ArrowRight size={15} /></span>}
  </article>
}
