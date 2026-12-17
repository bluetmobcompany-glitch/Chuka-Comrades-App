import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import type { User } from 'firebase/auth'
import { ArrowLeft, Bell, BookOpen, CalendarDays, Clock3, GraduationCap, MapPin, Plus, RefreshCw, Send, ShieldCheck, Upload } from 'lucide-react'
import { getStudentClass, type StudentClassProfile } from '../lib/profile'
import { createClassAnnouncement, createClassEvent, createScheduleItem, loadClassSpace, type ClassAnnouncement, type ClassEvent, type ClassScheduleItem } from '../lib/classroom'
import './MyClass.css'

type Props = { user: User | null; onBack: () => void; onEditClass: () => void }
type SpaceData = { schedule: ClassScheduleItem[]; events: ClassEvent[]; announcements: ClassAnnouncement[] }
type EntryKind = 'announcement' | 'timetable' | 'assignment' | 'cat' | 'exam'
const emptySpace: SpaceData = { schedule: [], events: [], announcements: [] }
const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

function formatDate(value: string) {
  return new Intl.DateTimeFormat('en-KE', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(value))
}
function formatTime(value: string) {
  const [hour, minute] = value.split(':').map(Number)
  return new Intl.DateTimeFormat('en-KE', { hour: 'numeric', minute: '2-digit' }).format(new Date(2000, 0, 1, hour, minute))
}
function nextClass(schedule: ClassScheduleItem[]) {
  const now = new Date()
  return schedule.map((item) => {
    const dayOffset = (item.day_of_week - ((now.getDay() + 6) % 7 + 1) + 7) % 7
    const [hours, minutes] = item.start_time.split(':').map(Number)
    const date = new Date(now)
    date.setDate(now.getDate() + dayOffset)
    date.setHours(hours, minutes, 0, 0)
    if (date <= now) date.setDate(date.getDate() + 7)
    return { item, date }
  }).sort((a, b) => a.date.getTime() - b.date.getTime())[0] ?? null
}

export default function MyClass({ user, onBack, onEditClass }: Props) {
  const [profile, setProfile] = useState<StudentClassProfile | null>(null)
  const [data, setData] = useState<SpaceData>(emptySpace)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const [entryKind, setEntryKind] = useState<EntryKind | null>(null)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')

  const load = useCallback(async (quiet = false) => {
    if (!user) { setProfile(null); setData(emptySpace); setLoading(false); return }
    if (quiet) setRefreshing(true); else setLoading(true)
    setError('')
    try {
      const result = await getStudentClass(user)
      if (result.error) throw new Error(result.error)
      if (!result.data) { setProfile(null); setData(emptySpace); return }
      setProfile(result.data)
      setData(await loadClassSpace(result.data))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your class space.')
    } finally { setLoading(false); setRefreshing(false) }
  }, [user])

  useEffect(() => { void load() }, [load])

  const next = useMemo(() => nextClass(data.schedule), [data.schedule])
  const assignments = data.events.filter((item) => item.event_type === 'assignment')
  const cats = data.events.filter((item) => item.event_type === 'cat')
  const exams = data.events.filter((item) => item.event_type === 'exam')

  async function submitEntry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!user || !profile || !entryKind) return
    const form = new FormData(event.currentTarget)
    const title = String(form.get('title') ?? '').trim()
    const details = String(form.get('details') ?? '').trim()
    const unitCode = String(form.get('unit_code') ?? '').trim() || null
    setSaving(true); setNotice(''); setError('')
    try {
      if (entryKind === 'announcement') {
        await createClassAnnouncement(profile, user.uid, title, details)
      } else if (entryKind === 'timetable') {
        await createScheduleItem(profile, user.uid, {
          title, details: details || null, unit_code: unitCode,
          unit_name: String(form.get('unit_name') ?? '').trim() || null,
          day_of_week: Number(form.get('day_of_week')),
          start_time: String(form.get('start_time')), end_time: String(form.get('end_time')),
          venue: String(form.get('venue') ?? '').trim() || null,
        })
      } else {
        const eventAt = new Date(String(form.get('event_at')))
        await createClassEvent(profile, user.uid, {
          event_type: entryKind, title, unit_code: unitCode, event_at: eventAt.toISOString(),
          venue: String(form.get('venue') ?? '').trim() || null, details: details || null,
        })
      }
      setEntryKind(null); setNotice('Class information added.'); await load(true)
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save this class item.') }
    finally { setSaving(false) }
  }

  return <div className="class-space">
    <header className="class-space-nav">
      <button type="button" className="class-space-back" onClick={onBack}><ArrowLeft size={17} /> Main page</button>
      <a className="class-space-library" href="#/labs"><BookOpen size={16} /> Learning library</a>
    </header>

    {!user ? <section className="class-space-empty"><GraduationCap size={32} /><h1>Sign in to open your class</h1><p>Your timetable, class announcements and assessments are available after signing in.</p><button onClick={onBack}>Back to Chuka Comrades</button></section>
      : loading ? <div className="class-space-loading">Loading your class space…</div>
      : !profile ? <section className="class-space-empty"><GraduationCap size={32} /><h1>Set up your class first</h1><p>Choose your faculty, course, year and semester to see the right timetable and class updates.</p><button onClick={onEditClass}>Set up My class</button></section>
      : <>
        <section className="class-space-hero">
          <div><span className="class-space-eyebrow">YOUR CLASS SPACE</span><h1>{profile.course}</h1><p>{profile.faculty} · Year {profile.year} · Semester {profile.semester}</p></div>
          <div className="class-space-actions"><button type="button" className="class-space-refresh" onClick={() => void load(true)} disabled={refreshing}><RefreshCw size={15} className={refreshing ? 'spin' : ''} /> Refresh</button><button type="button" className="class-space-edit" onClick={onEditClass}>Edit class details</button></div>
        </section>

        {error && <p className="class-space-error" role="alert">{error}</p>}
        {notice && <p className="class-space-notice" role="status">{notice}</p>}

        {profile.classRepVerified && <section className="class-rep-tools">
          <div><ShieldCheck size={17} /><span><strong>Class representative tools</strong><small>Post a class update for your course group.</small></span></div>
          <div className="class-rep-buttons">
            <button onClick={() => setEntryKind('timetable')}><Plus size={14} /> Timetable</button>
            <button onClick={() => setEntryKind('assignment')}><Plus size={14} /> Assignment</button>
            <button onClick={() => setEntryKind('cat')}><Plus size={14} /> CAT</button>
            <button onClick={() => setEntryKind('exam')}><Plus size={14} /> Exam</button>
            <button onClick={() => setEntryKind('announcement')}><Plus size={14} /> Announcement</button>
          </div>
        </section>}

        {entryKind && <form className="class-entry-form" onSubmit={(e) => void submitEntry(e)}>
          <div className="class-entry-title"><strong>Add {entryKind === 'timetable' ? 'a class to the timetable' : entryKind}</strong><button type="button" onClick={() => setEntryKind(null)}>Cancel</button></div>
          <label>Title<input name="title" required maxLength={120} placeholder={entryKind === 'announcement' ? 'e.g. Change of venue' : 'e.g. EENG 232 lecture'} /></label>
          {entryKind !== 'announcement' && <label>Unit code (optional)<input name="unit_code" maxLength={30} placeholder="EENG 232" /></label>}
          {entryKind === 'timetable' ? <div className="class-entry-grid">
            <label>Unit name (optional)<input name="unit_name" maxLength={120} placeholder="Electromagnetic Field Theory" /></label>
            <label>Day<select name="day_of_week" defaultValue="1">{weekdays.map((day, i) => <option value={i + 1} key={day}>{day}</option>)}</select></label>
            <label>Starts<input type="time" name="start_time" required /></label><label>Ends<input type="time" name="end_time" required /></label>
            <label>Venue<input name="venue" maxLength={100} placeholder="Lecture hall" /></label>
          </div> : entryKind !== 'announcement' && <div className="class-entry-grid"><label>Date and time<input type="datetime-local" name="event_at" required /></label><label>Venue (optional)<input name="venue" maxLength={100} /></label></div>}
          <label>{entryKind === 'announcement' ? 'Announcement' : 'Details (optional)'}<textarea name="details" rows={3} maxLength={1500} required={entryKind === 'announcement'} /></label>
          <button className="class-entry-submit" disabled={saving}>{saving ? 'Saving…' : <><Send size={15} /> Publish</>}</button>
        </form>}

        <section className="class-highlights" aria-label="Next class and assessments">
          <Highlight icon={<CalendarDays size={17} />} label="Next class" title={next ? next.item.title : 'No classes scheduled'} detail={next ? `${weekdays[next.item.day_of_week - 1]} · ${formatTime(next.item.start_time)}${next.item.venue ? ` · ${next.item.venue}` : ''}` : 'Your class rep can add the weekly timetable.'} />
          <Highlight icon={<Upload size={17} />} label="Next assignment" title={assignments[0]?.title ?? 'No upcoming assignment'} detail={assignments[0] ? formatDate(assignments[0].event_at) : 'Assignment deadlines will appear here.'} />
          <Highlight icon={<Clock3 size={17} />} label="Next CAT" title={cats[0]?.title ?? 'No CAT scheduled'} detail={cats[0] ? formatDate(cats[0].event_at) : 'CAT dates will appear here.'} />
          <Highlight icon={<GraduationCap size={17} />} label="Next exam" title={exams[0]?.title ?? 'No exam scheduled'} detail={exams[0] ? formatDate(exams[0].event_at) : 'Exam dates will appear here.'} />
        </section>

        <div className="class-space-columns">
          <section className="class-space-panel">
            <div className="class-space-panel-head"><div><span>YOUR WEEK</span><h2>Class timetable</h2></div><CalendarDays size={20} /></div>
            {data.schedule.length ? <div className="class-timetable-list">{weekdays.map((day, index) => {
              const items = data.schedule.filter((item) => item.day_of_week === index + 1)
              return items.length ? <div className="class-day" key={day}><h3>{day}</h3><div>{items.map((item) => <article className="class-schedule-item" key={item.id}><time>{formatTime(item.start_time)}–{formatTime(item.end_time)}</time><span><strong>{item.title}</strong>{item.unit_code && <small>{item.unit_code}{item.unit_name ? ` · ${item.unit_name}` : ''}</small>}{item.venue && <small><MapPin size={12} /> {item.venue}</small>}</span></article>)}</div></div> : null
            })}</div> : <EmptyState text="Your class timetable will appear here when the class representative adds it." />}
          </section>
          <section className="class-space-panel">
            <div className="class-space-panel-head"><div><span>FROM YOUR CLASS REP</span><h2>Announcements</h2></div><Bell size={20} /></div>
            {data.announcements.length ? <div className="class-announcements">{data.announcements.map((item) => <article key={item.id} className="class-announcement"><div><strong>{item.title}</strong>{item.is_pinned && <span>Pinned</span>}</div><p>{item.message}</p><small>{formatDate(item.created_at)}</small></article>)}</div> : <EmptyState text="Class announcements from your representative will appear here." />}
          </section>
        </div>

        <section className="class-space-panel class-assessments">
          <div className="class-space-panel-head"><div><span>PLAN AHEAD</span><h2>Assignments &amp; assessments</h2></div><Clock3 size={20} /></div>
          {data.events.length ? <div className="class-event-list">{data.events.map((item) => <article className={`class-event ${item.event_type}`} key={item.id}><span>{item.event_type}</span><div><strong>{item.title}</strong>{item.unit_code && <small>{item.unit_code}</small>}{item.details && <p>{item.details}</p>}</div><time>{formatDate(item.event_at)}</time></article>)}</div> : <EmptyState text="Assignment deadlines, CAT dates and exam dates will be posted here by your class representative." />}
        </section>

        <a className="class-library-link" href="#/labs"><BookOpen size={20} /><span><strong>Open your Learning Library</strong><small>Browse this semester’s units, notes, CATs, past papers and video lessons.</small></span><ArrowLeft className="class-library-arrow" size={17} /></a>
      </>}
  </div>
}

function Highlight({ icon, label, title, detail }: { icon: ReactNode; label: string; title: string; detail: string }) {
  return <article className="class-highlight"><span>{icon}</span><small>{label}</small><strong>{title}</strong><p>{detail}</p></article>
}
function EmptyState({ text }: { text: string }) { return <p className="class-space-empty-note">{text}</p> }
