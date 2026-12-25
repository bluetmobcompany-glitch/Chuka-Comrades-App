import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { StudentClassProfile } from '../lib/profile'
import { BookOpen, CalendarDays, ClipboardList, FileText, Megaphone, MapPin, Clock3, Users } from 'lucide-react'
import './ClassDashboard.css'

type Props = { profile: StudentClassProfile; onEditProfile: () => void }
type Unit = { id: string; unit_code: string; unit_name: string; lecturer_email: string; invitation_status: string }
type ScheduleItem = { id: string; title: string; unit_code: string | null; unit_name: string | null; day_of_week: number; start_time: string; end_time: string; venue: string | null; details: string | null }
type Announcement = { id: string; title: string; message: string; is_pinned: boolean; created_at: string }
type EventItem = { id: string; event_type: string; title: string; unit_code: string | null; event_at: string; venue: string | null; details: string | null }
type Resource = { id: string; title: string; category: string; unit_code: string | null; original_name: string; resource_year: number | null; created_at: string }

const days = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday']
const categoryLabels: Record<string,string> = { lecture_notes:'Lecture notes', past_paper:'Past paper', cat:'CAT', practical_report:'Practical report', assignment:'Assignment', revision:'Revision', other:'Other' }
const eventLabels: Record<string,string> = { assignment:'Assignment', cat:'CAT', exam:'Exam' }
function time(value: string) { return value.slice(0,5) }
function date(value: string) { return new Date(value).toLocaleString([], { weekday:'short', day:'numeric', month:'short', hour:'2-digit', minute:'2-digit' }) }

export default function ClassDashboard({ profile, onEditProfile }: Props) {
  const [units,setUnits] = useState<Unit[]>([])
  const [schedule,setSchedule] = useState<ScheduleItem[]>([])
  const [announcements,setAnnouncements] = useState<Announcement[]>([])
  const [events,setEvents] = useState<EventItem[]>([])
  const [resources,setResources] = useState<Resource[]>([])
  const [loading,setLoading] = useState(true)
  const [error,setError] = useState('')
  useEffect(() => {
    let active = true
    async function load() {
      if (!supabase) { setError('Supabase is not configured.'); setLoading(false); return }
      setLoading(true); setError('')
      const match = (table: string) => supabase.from(table as 'class_units')
      const [unitResult,scheduleResult,announcementResult,eventResult,resourceResult] = await Promise.all([
        match('class_units').select('id,unit_code,unit_name,lecturer_email,invitation_status').eq('faculty',profile.faculty).eq('course',profile.course).eq('year',profile.year).eq('semester',profile.semester).order('unit_code'),
        match('class_schedule').select('id,title,unit_code,unit_name,day_of_week,start_time,end_time,venue,details').eq('faculty',profile.faculty).eq('course',profile.course).eq('year',profile.year).eq('semester',profile.semester).eq('is_active',true).order('day_of_week').order('start_time'),
        match('class_announcements').select('id,title,message,is_pinned,created_at').eq('faculty',profile.faculty).eq('course',profile.course).eq('year',profile.year).eq('semester',profile.semester).order('is_pinned',{ascending:false}).order('created_at',{ascending:false}).limit(6),
        match('class_events').select('id,event_type,title,unit_code,event_at,venue,details').eq('faculty',profile.faculty).eq('course',profile.course).eq('year',profile.year).eq('semester',profile.semester).gte('event_at',new Date().toISOString()).order('event_at').limit(8),
        match('class_resources').select('id,title,category,unit_code,original_name,resource_year,created_at').eq('faculty',profile.faculty).eq('course',profile.course).eq('year',profile.year).eq('semester',profile.semester).eq('status','approved').order('created_at',{ascending:false}).limit(8),
      ])
      if (!active) return
      const failed = [unitResult,scheduleResult,announcementResult,eventResult,resourceResult].find(result => result.error)
      if (failed?.error) setError(failed.error.message)
      setUnits((unitResult.data ?? []) as Unit[])
      setSchedule((scheduleResult.data ?? []) as ScheduleItem[])
      setAnnouncements((announcementResult.data ?? []) as Announcement[])
      setEvents((eventResult.data ?? []) as EventItem[])
      setResources((resourceResult.data ?? []) as Resource[])
      setLoading(false)
    }
    void load()
    return () => { active = false }
  },[profile.faculty,profile.course,profile.year,profile.semester])

  return <section className="class-dashboard">
    <header className="class-dashboard-header">
      <div><span className="class-dashboard-eyebrow">YOUR CLASSROOM</span><h2>{profile.course}</h2><p>{profile.faculty} · Year {profile.year} · Semester {profile.semester}</p></div>
      <button type="button" onClick={onEditProfile}>Edit class details</button>
    </header>
    <div className="class-dashboard-stats">
      <div><BookOpen/><strong>{units.length}</strong><span>Units</span></div>
      <div><CalendarDays/><strong>{schedule.length}</strong><span>Timetable entries</span></div>
      <div><Megaphone/><strong>{announcements.length}</strong><span>Announcements</span></div>
      <div><ClipboardList/><strong>{events.length}</strong><span>Upcoming tasks</span></div>
    </div>
    {loading ? <p className="class-dashboard-loading">Loading your class space…</p> : <>
      {error && <p className="class-dashboard-error" role="alert">Some class information could not be loaded: {error}</p>}
      <div className="class-dashboard-grid">
        <section className="class-dashboard-panel class-dashboard-wide">
          <div className="class-dashboard-panel-title"><CalendarDays/><div><h3>Class timetable</h3><p>Lessons, venues and times</p></div></div>
          {schedule.length ? <div className="class-dashboard-list">{schedule.map(item=><article key={item.id} className="class-schedule-row"><span className="class-day">{days[item.day_of_week-1] ?? 'Day'}</span><div><strong>{item.unit_code || item.title}{item.unit_name ? ` · ${item.unit_name}` : ''}</strong><small><Clock3/> {time(item.start_time)}–{time(item.end_time)} <MapPin/> {item.venue || 'Venue not set'}</small>{item.details && <p>{item.details}</p>}</div></article>)}</div> : <p className="class-empty">Your class timetable will appear here when your class representative adds lessons.</p>}
        </section>
        <section className="class-dashboard-panel">
          <div className="class-dashboard-panel-title"><Megaphone/><div><h3>Announcements</h3><p>Updates from your class rep</p></div></div>
          {announcements.length ? announcements.map(item=><article className="class-announcement" key={item.id}>{item.is_pinned && <span className="class-pinned">PINNED</span>}<strong>{item.title}</strong><p>{item.message}</p><small>{date(item.created_at)}</small></article>) : <p className="class-empty">No class announcements yet.</p>}
        </section>
        <section className="class-dashboard-panel">
          <div className="class-dashboard-panel-title"><BookOpen/><div><h3>Your units</h3><p>Units and lecturer contacts</p></div></div>
          {units.length ? units.map(unit=><article className="class-unit-row" key={unit.id}><strong>{unit.unit_code}</strong><span>{unit.unit_name}</span><small>{unit.lecturer_email || 'Lecturer not assigned'}{unit.invitation_status === 'pending' ? ' · Invitation pending' : ''}</small></article>) : <p className="class-empty">Your units will appear here when they are added to this class.</p>}
        </section>
        <section className="class-dashboard-panel">
          <div className="class-dashboard-panel-title"><ClipboardList/><div><h3>Upcoming CATs & assignments</h3><p>Important academic dates</p></div></div>
          {events.length ? events.map(item=><article className="class-event-row" key={item.id}><span>{eventLabels[item.event_type] || item.event_type}</span><div><strong>{item.title}</strong><small>{item.unit_code ? item.unit_code+' · ' : ''}{date(item.event_at)}{item.venue ? ' · '+item.venue : ''}</small>{item.details && <p>{item.details}</p>}</div></article>) : <p className="class-empty">No upcoming CATs, exams or assignments have been posted.</p>}
        </section>
        <section className="class-dashboard-panel">
          <div className="class-dashboard-panel-title"><FileText/><div><h3>Learning resources</h3><p>Approved notes and past papers</p></div></div>
          {resources.length ? resources.map(item=><article className="class-resource-row" key={item.id}><FileText/><div><strong>{item.title}</strong><small>{categoryLabels[item.category] || item.category}{item.unit_code ? ' · '+item.unit_code : ''}{item.resource_year ? ' · '+item.resource_year : ''}</small><small>{item.original_name}</small></div></article>) : <p className="class-empty">Approved notes, past papers, CATs and practicals will appear here.</p>}
        </section>
      </div>
    </>}
    <p className="class-dashboard-footnote"><Users/> Your class space is visible to students in the same faculty, course, year and semester.</p>
  </section>
}
