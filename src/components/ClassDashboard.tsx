import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { getAuth } from 'firebase/auth'
import { supabase } from '../lib/supabase'
import type { StudentClassProfile } from '../lib/profile'
import { BookOpen, CalendarDays, ClipboardList, FileText, Upload, Megaphone, MapPin, Clock3, Users, Plus, Trash2, Check, X, ShieldCheck, Download, RefreshCw, Bell, GraduationCap, Pencil, Menu, X as CloseIcon, Home, Library, Settings, ChevronRight } from 'lucide-react'
import './ClassDashboard.css'

type Props = { profile: StudentClassProfile; onEditProfile: () => void }
type Unit = { id: string; unit_code: string; unit_name: string; lecturer_email?: string | null; invitation_status?: string | null; year: number; semester: number; sort_order: number }
type ScheduleItem = { id: string; title: string; unit_code: string | null; unit_name: string | null; day_of_week: number; start_time: string; end_time: string; venue: string | null; details: string | null }
type Announcement = { id: string; title: string; message: string; is_pinned: boolean; created_at: string }
type EventItem = { id: string; event_type: string; title: string; unit_code: string | null; event_at: string; venue: string | null; details: string | null }
type Resource = { id: string; title: string; category: string; unit_code: string | null; original_name: string; resource_year: number | null; created_at: string; storage_path: string; uploader_id: string; review_note: string | null }
type Classmate = { id: string; display_name: string | null; registration_number: string | null }
type ClassGroup = { id: string; name: string; description: string | null; created_at: string }
type Tab = 'overview'|'timetable'|'announcements'|'units'|'tasks'|'resources'|'management'|'students'
const days = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday']
const categoryLabels: Record<string,string> = { lecture_notes:'Lecture notes', past_paper:'Past paper', cat:'CAT', practical_report:'Practical report', assignment:'Assignment', revision:'Revision', other:'Other' }
const eventLabels: Record<string,string> = { assignment:'Assignment', cat:'CAT', exam:'Exam' }
function time(value: string) { return value.slice(0,5) }
function date(value: string) { return new Date(value).toLocaleString([], { weekday:'short', day:'numeric', month:'short', hour:'2-digit', minute:'2-digit' }) }
function localDateTime(value: Date) { const offset=value.getTimezoneOffset()*60000; return new Date(value.getTime()-offset).toISOString().slice(0,16) }

export default function ClassDashboard({ profile, onEditProfile }: Props) {
  const [allUnits,setAllUnits] = useState<Unit[]>([])
  const [selectedYear,setSelectedYear] = useState(profile.year)
  const [selectedSemester,setSelectedSemester] = useState(profile.semester)
  const [schedule,setSchedule] = useState<ScheduleItem[]>([])
  const [announcements,setAnnouncements] = useState<Announcement[]>([])
  const [events,setEvents] = useState<EventItem[]>([])
  const [resources,setResources] = useState<Resource[]>([])
  const [pendingResources,setPendingResources] = useState<Resource[]>([])
  const [classmates,setClassmates] = useState<Classmate[]>([])
  const [groups,setGroups] = useState<ClassGroup[]>([])
  const [groupMembers,setGroupMembers] = useState<Record<string,string[]>>({})
  const [rosterSearch,setRosterSearch] = useState('')
  const [groupSize,setGroupSize] = useState(5)
  const [resourceDraft,setResourceDraft] = useState({title:'',category:'lecture_notes',unit_code:'',resource_year:String(new Date().getFullYear())})
  const [resourceFile,setResourceFile] = useState<File|null>(null)
  const [loading,setLoading] = useState(true)
  const [error,setError] = useState('')
  const [success,setSuccess] = useState('')
  const [tab,setTab] = useState<Tab>('overview')
  const [mobileNavOpen,setMobileNavOpen] = useState(false)
  const [composer,setComposer] = useState<'schedule'|'announcement'|'event'|'unit'|null>(null)
  const [saving,setSaving] = useState(false)
  const [resourceBusy,setResourceBusy] = useState('')
  const [scheduleDraft,setScheduleDraft] = useState({title:'',unit_code:'',unit_name:'',day_of_week:'1',start_time:'08:00',end_time:'10:00',venue:'',details:''})
  const [announcementDraft,setAnnouncementDraft] = useState({title:'',message:'',is_pinned:false})
  const [eventDraft,setEventDraft] = useState({event_type:'assignment',title:'',unit_code:'',event_at:localDateTime(new Date(Date.now()+86400000)),venue:'',details:''})
  const [unitDraft,setUnitDraft] = useState({unit_code:'',unit_name:'',lecturer_email:''})

  const isRep = profile.classRepRequested && profile.classRepVerified !== false
  const load = useCallback(async () => {
    if (!supabase) { setError('Supabase is not configured.'); setLoading(false); return }
    setLoading(true); setError('')
    const base = {faculty:profile.faculty,course:profile.course,year:profile.year,semester:profile.semester}
    const catalogueResult = await supabase.from('curriculum_catalogues').select('id,catalogue_version').eq('faculty',profile.faculty).eq('course',profile.course).eq('is_published',true)
    const catalogueIds = (catalogueResult.data??[]).map(item=>item.id)
    const [curriculumResult,legacyUnitResult,scheduleResult,announcementResult,eventResult,resourceResult,pendingResult,rosterResult,groupResult] = await Promise.all([
      catalogueIds.length ? supabase.from('curriculum_units').select('id,catalogue_id,year,semester,unit_code,unit_name,sort_order').in('catalogue_id',catalogueIds).eq('is_active',true).order('year').order('semester').order('sort_order') : Promise.resolve({data:[],error:null}),
      supabase.from('class_units').select('id,unit_code,unit_name,lecturer_email,invitation_status').match(base).order('unit_code'),
      supabase.from('class_schedule').select('id,title,unit_code,unit_name,day_of_week,start_time,end_time,venue,details').match(base).eq('is_active',true).order('day_of_week').order('start_time'),
      supabase.from('class_announcements').select('id,title,message,is_pinned,created_at').match(base).order('is_pinned',{ascending:false}).order('created_at',{ascending:false}).limit(30),
      supabase.from('class_events').select('id,event_type,title,unit_code,event_at,venue,details').match(base).gte('event_at',new Date().toISOString()).order('event_at').limit(30),
      supabase.from('class_resources').select('id,title,category,unit_code,original_name,resource_year,created_at,storage_path,uploader_id,review_note').match(base).eq('status','approved').order('created_at',{ascending:false}).limit(30),
      isRep ? supabase.from('class_resources').select('id,title,category,unit_code,original_name,resource_year,created_at,storage_path,uploader_id,review_note').match(base).eq('status','pending').order('created_at',{ascending:true}).limit(50) : Promise.resolve({data:[],error:null}),
      isRep ? supabase.rpc('get_class_roster') : Promise.resolve({data:[],error:null}),
      isRep ? supabase.from('class_groups').select('id,name,description,created_at').match(base).order('name') : Promise.resolve({data:[],error:null}),
    ])
    const failed=[catalogueResult,curriculumResult,legacyUnitResult,scheduleResult,announcementResult,eventResult,resourceResult,pendingResult,rosterResult,groupResult].find(result=>result.error)
    if (failed?.error) setError(failed.error.message)
    const legacyByCode = new Map((legacyUnitResult.data??[]).map(item=>[item.unit_code,item]))
    const curriculumUnits = (curriculumResult.data??[]).map(item=>{
      const legacy = legacyByCode.get(item.unit_code)
      return {
        ...item,
        lecturer_email: legacy?.lecturer_email ?? null,
        invitation_status: legacy?.invitation_status ?? null,
      }
    }) as Unit[]
    const curriculumCodes = new Set(curriculumUnits.map(item=>item.unit_code.toUpperCase()))
    const classAddedUnits = (legacyUnitResult.data??[])
      .filter(item=>!curriculumCodes.has(item.unit_code.toUpperCase()))
      .map(item=>({...item,year:profile.year,semester:profile.semester,sort_order:999999})) as Unit[]
    setAllUnits([...curriculumUnits,...classAddedUnits].sort((a,b)=>a.year-b.year||a.semester-b.semester||a.sort_order-b.sort_order))
    setSchedule((scheduleResult.data??[]) as ScheduleItem[])
    setAnnouncements((announcementResult.data??[]) as Announcement[])
    setEvents((eventResult.data??[]) as EventItem[])
    setResources((resourceResult.data??[]) as Resource[])
    setPendingResources((pendingResult.data??[]) as Resource[])
    setClassmates((rosterResult.data??[]) as Classmate[])
    const loadedGroups=(groupResult.data??[]) as ClassGroup[]
    setGroups(loadedGroups)
    if(loadedGroups.length){
      const memberResult=await supabase.from('class_group_members').select('group_id,student_id').in('group_id',loadedGroups.map(group=>group.id))
      if(memberResult.error)setError(memberResult.error.message)
      const grouped:Record<string,string[]>={}
      for(const member of memberResult.data??[]){(grouped[member.group_id]??=[]).push(member.student_id)}
      setGroupMembers(grouped)
    } else setGroupMembers({})
    setLoading(false)
  },[profile.faculty,profile.course,profile.year,profile.semester,isRep])

  useEffect(()=>{void load()},[load])
  const units = allUnits.filter(unit=>unit.year===profile.year && unit.semester===profile.semester)
  const selectedUnits = allUnits.filter(unit=>unit.year===selectedYear && unit.semester===selectedSemester)
  // Always show the full four-year academic selector, even when some semesters have no catalogue records yet.
  const availableYears = [...new Set([1,2,3,4,profile.year,...allUnits.map(unit=>unit.year)])].sort((a,b)=>a-b)
  const classScope={faculty:profile.faculty,course:profile.course,year:profile.year,semester:profile.semester}
  const currentUid=getAuth().currentUser?.uid ?? ''
  const clearMessages=()=>{setError('');setSuccess('')}

  async function submitUnit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();if(!supabase||!currentUid)return
    if(selectedYear!==profile.year||selectedSemester!==profile.semester){setError('Class representatives can add units only to their current class semester.');return}
    setSaving(true);clearMessages()
    const {error}=await supabase.from('class_units').insert({
      ...classScope,
      unit_code:unitDraft.unit_code.trim().toUpperCase(),
      unit_name:unitDraft.unit_name.trim(),
      lecturer_email:unitDraft.lecturer_email.trim(),
      lecturer_user_id:'',
      invitation_status:'pending',
      invited_by:currentUid,
    })
    setSaving(false)
    if(error){setError(error.message);return}
    setSuccess('Unit added to your class. It is now available in My Units and can be used in the timetable and class resources.')
    setComposer(null);setUnitDraft({unit_code:'',unit_name:'',lecturer_email:''});await load()
  }

  async function createNumberedGroups() {
    if(!supabase||!currentUid)return
    if(!classmates.length){setError('There are no registered classmates to group yet.');return}
    if(!Number.isInteger(groupSize)||groupSize<1||groupSize>500){setError('Choose a group size between 1 and 500 students.');return}
    setSaving(true);clearMessages()
    const chunks:Array<Classmate[]>=[]
    for(let i=0;i<classmates.length;i+=groupSize)chunks.push(classmates.slice(i,i+groupSize))
    const createdIds:string[]=[]
    for(let index=0;index<chunks.length;index++){
      const members=chunks[index]
      const {data,error}=await supabase.from('class_groups').insert({...classScope,name:`Group ${index+1}`,description:`Automatically arranged group of ${members.length} students`,created_by:currentUid}).select('id').single()
      if(error||!data){if(createdIds.length)await supabase.from('class_groups').delete().in('id',createdIds);setSaving(false);setError(error?.message||'Could not create the groups.');return}
      createdIds.push(data.id)
      const {error:memberError}=await supabase.from('class_group_members').insert(members.map(student=>({group_id:data.id,student_id:student.id,added_by:currentUid})))
      if(memberError){await supabase.from('class_groups').delete().in('id',createdIds);setSaving(false);setError(memberError.message);return}
    }
    const escape=(value:string)=>value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')
    const sections=chunks.map((members,index)=>`<section><h2>Group ${index+1} <small>(${members.length} students)</small></h2><table><thead><tr><th>No.</th><th>Student name</th><th>Registration number</th></tr></thead><tbody>${members.map((student,i)=>`<tr><td>${i+1}</td><td>${escape(student.display_name||'Student')}</td><td>${escape(student.registration_number||'—')}</td></tr>`).join('')}</tbody></table></section>`).join('')
    const html=`<!doctype html><html><head><meta charset="utf-8"><title>Class group allocations</title><style>body{font-family:Arial,sans-serif;color:#263b2b}h1{font-size:20pt}h2{font-size:14pt;margin:24px 0 8px}h2 small{font-size:10pt;font-weight:normal}p{color:#526357}table{border-collapse:collapse;width:100%;margin-bottom:20px}th,td{border:1px solid #9aa99c;padding:7px;text-align:left;font-size:10pt}th{background:#eaf1ea}section{page-break-inside:avoid}</style></head><body><h1>Chuka Comrades — Class Group Allocation</h1><p>${escape(profile.course)} · Year ${profile.year} · Semester ${profile.semester}</p><p>${classmates.length} students · ${groupSize} students per group (last group may be smaller) · ${chunks.length} groups</p>${sections}</body></html>`
    const blob=new Blob([html],{type:'application/msword;charset=utf-8'});const url=URL.createObjectURL(blob);const anchor=document.createElement('a');anchor.href=url;anchor.download=`chuka-class-groups-year-${profile.year}-semester-${profile.semester}.doc`;document.body.appendChild(anchor);anchor.click();anchor.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000)
    setSaving(false);setSuccess(`${chunks.length} groups created and the Word group-allocation document downloaded.`);await load()
  }

  async function uploadRepResource(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();if(!supabase||!currentUid||!resourceFile)return
    if(resourceFile.size>20*1024*1024){setError('Files must be 20 MB or smaller.');return}
    setSaving(true);clearMessages()
    const safeName=resourceFile.name.replace(/[^a-zA-Z0-9._-]/g,'_');const path=`${currentUid}/rep-${Date.now()}-${safeName}`
    const {error:uploadError}=await supabase.storage.from('class-resources').upload(path,resourceFile,{contentType:resourceFile.type||'application/octet-stream',upsert:false})
    if(uploadError){setSaving(false);setError(uploadError.message);return}
    const selectedUnit=units.find(unit=>unit.unit_code===resourceDraft.unit_code)
    const legacyUnitResult=selectedUnit?await supabase.from('class_units').select('id').match(classScope).eq('unit_code',selectedUnit.unit_code).maybeSingle():{data:null,error:null}
    if(legacyUnitResult.error){await supabase.storage.from('class-resources').remove([path]);setSaving(false);setError(legacyUnitResult.error.message);return}
    const {error:insertError}=await supabase.from('class_resources').insert({...classScope,unit_id:legacyUnitResult.data?.id??null,unit_code:selectedUnit?.unit_code??null,title:resourceDraft.title.trim(),category:resourceDraft.category,original_name:resourceFile.name,storage_path:path,uploader_id:currentUid,status:'approved',reviewed_by:currentUid,reviewed_at:new Date().toISOString(),resource_year:resourceDraft.resource_year?Number(resourceDraft.resource_year):null})
    if(insertError){await supabase.storage.from('class-resources').remove([path]);setSaving(false);setError(insertError.message);return}
    setSaving(false);setSuccess('Your resource has been uploaded directly to the shared class library.');setResourceDraft({title:'',category:'lecture_notes',unit_code:'',resource_year:String(new Date().getFullYear())});setResourceFile(null);await load()
  }

  async function deleteGroup(id:string) {
    if(!supabase||!window.confirm('Delete this class group and its membership list?'))return
    const {error}=await supabase.from('class_groups').delete().eq('id',id)
    if(error){setError(error.message);return}
    setSuccess('Group deleted.');await load()
  }

  function downloadRoster(format:'csv'|'doc') {
    const rows=classmates.map((student,index)=>({number:index+1,name:student.display_name||'Student',registration:student.registration_number||''}))
    const filename=`chuka-class-${profile.year}-${profile.semester}-roster`
    let blob:Blob
    if(format==='csv'){
      const cell=(value:string|number)=>`"${String(value).replace(/"/g,'""')}"`
      const csv=['No.,Student name,Registration number',...rows.map(row=>[row.number,row.name,row.registration].map(cell).join(','))].join('\r\n')
      blob=new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8'})
    } else {
      const escape=(value:string)=>value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')
      const body=rows.map(row=>`<tr><td>${row.number}</td><td>${escape(row.name)}</td><td>${escape(row.registration)}</td></tr>`).join('')
      const html=`<!doctype html><html><head><meta charset="utf-8"><title>Class roster</title><style>body{font-family:Arial,sans-serif}h1{font-size:18pt}table{border-collapse:collapse;width:100%}th,td{border:1px solid #777;padding:7px;text-align:left}th{background:#e9f1e9}</style></head><body><h1>Chuka Comrades — Class Roster</h1><p>${escape(profile.course)} · Year ${profile.year} · Semester ${profile.semester}</p><table><thead><tr><th>No.</th><th>Student name</th><th>Registration number</th></tr></thead><tbody>${body}</tbody></table></body></html>`
      blob=new Blob([html],{type:'application/msword;charset=utf-8'})
    }
    const url=URL.createObjectURL(blob);const anchor=document.createElement('a');anchor.href=url;anchor.download=`${filename}.${format}`;document.body.appendChild(anchor);anchor.click();anchor.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000)
  }

  async function submitSchedule(event:FormEvent<HTMLFormElement>) {
    event.preventDefault(); if(!supabase||!currentUid)return
    setSaving(true);clearMessages()
    const {error}=await supabase.from('class_schedule').insert({...classScope,title:scheduleDraft.title.trim(),unit_code:scheduleDraft.unit_code&&scheduleDraft.unit_code!=='__other__'?scheduleDraft.unit_code.trim()||null:null,unit_name:scheduleDraft.unit_code==='__other__'?null:scheduleDraft.unit_name.trim()||null,day_of_week:Number(scheduleDraft.day_of_week),start_time:scheduleDraft.start_time,end_time:scheduleDraft.end_time,venue:scheduleDraft.venue.trim()||null,details:scheduleDraft.details.trim()||null,created_by:currentUid})
    setSaving(false)
    if(error){setError(error.message);return}
    setSuccess('Timetable entry published.');setComposer(null);setScheduleDraft({title:'',unit_code:'',unit_name:'',day_of_week:'1',start_time:'08:00',end_time:'10:00',venue:'',details:''});await load()
  }
  async function submitAnnouncement(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();if(!supabase||!currentUid)return
    setSaving(true);clearMessages()
    const {error}=await supabase.from('class_announcements').insert({...classScope,title:announcementDraft.title.trim(),message:announcementDraft.message.trim(),is_pinned:announcementDraft.is_pinned,created_by:currentUid})
    setSaving(false);if(error){setError(error.message);return}
    setSuccess('Announcement shared with your class.');setComposer(null);setAnnouncementDraft({title:'',message:'',is_pinned:false});await load()
  }
  async function submitEvent(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();if(!supabase||!currentUid)return
    setSaving(true);clearMessages()
    const {error}=await supabase.from('class_events').insert({...classScope,event_type:eventDraft.event_type,title:eventDraft.title.trim(),unit_code:eventDraft.unit_code.trim()||null,event_at:new Date(eventDraft.event_at).toISOString(),venue:eventDraft.venue.trim()||null,details:eventDraft.details.trim()||null,created_by:currentUid})
    setSaving(false);if(error){setError(error.message);return}
    setSuccess('Academic date added to your class.');setComposer(null);await load()
  }
  async function removeItem(table:'class_schedule'|'class_announcements'|'class_events',id:string) {
    if(!supabase||!window.confirm('Delete this item from your class?'))return
    clearMessages()
    const {error}=await supabase.from(table).delete().eq('id',id)
    if(error){setError(error.message);return}
    setSuccess('Item removed.');await load()
  }
  async function reviewResource(item:Resource,approve:boolean) {
    if(!supabase||!currentUid)return
    const note=approve?null:window.prompt('Why are you rejecting this upload?')
    if(!approve&&!note?.trim())return
    setResourceBusy(item.id);clearMessages()
    const {error}=await supabase.from('class_resources').update({status:approve?'approved':'rejected',review_note:note,reviewed_by:currentUid,reviewed_at:new Date().toISOString()}).eq('id',item.id).eq('status','pending')
    setResourceBusy('')
    if(error){setError(error.message);return}
    setSuccess(approve?'Resource approved and shared with the class.':'Resource rejected with feedback to the uploader.');await load()
  }
  async function openResource(item:Resource) {
    if(!supabase)return
    const {data,error}=await supabase.storage.from('class-resources').createSignedUrl(item.storage_path,300)
    if(error){setError(error.message);return}
    window.open(data.signedUrl,'_blank','noopener,noreferrer')
  }

  const nav: {id:Tab;label:string;icon:typeof BookOpen;group:'workspace'|'management'}[]=[
    {id:'overview',label:'Overview',icon:Home,group:'workspace'},
    {id:'units',label:'My Units',icon:BookOpen,group:'workspace'},
    {id:'resources',label:'Class Library',icon:Library,group:'workspace'},
    {id:'timetable',label:'Timetable',icon:CalendarDays,group:'workspace'},
    {id:'tasks',label:'Assessments',icon:ClipboardList,group:'workspace'},
    {id:'announcements',label:'Announcements',icon:Megaphone,group:'workspace'},
    ...(isRep?[{id:'management' as Tab,label:'Class Management',icon:Settings,group:'management' as const},{id:'students' as Tab,label:'Classmates & Groups',icon:Users,group:'management' as const}]:[]),
  ]
  const activeLabel=nav.find(item=>item.id===tab)?.label??'Overview'
  const now=new Date()
  const todayIndex=now.getDay()===0?7:now.getDay()
  const currentTime=now.toTimeString().slice(0,5)
  const upcomingClass=[...schedule].filter(item=>item.day_of_week>todayIndex||(item.day_of_week===todayIndex&&item.end_time.slice(0,5)>=currentTime)).sort((a,b)=>a.day_of_week-b.day_of_week||a.start_time.localeCompare(b.start_time))[0]
    ??[...schedule].sort((a,b)=>a.day_of_week-b.day_of_week||a.start_time.localeCompare(b.start_time))[0]
  const upcomingClassIsToday=Boolean(upcomingClass&&upcomingClass.day_of_week===todayIndex&&upcomingClass.start_time.slice(0,5)>=currentTime)
  const recentResources=resources.slice(0,4)
  const filteredClassmates=classmates.filter(student=>`${student.display_name??''} ${student.registration_number??''}`.toLowerCase().includes(rosterSearch.toLowerCase()))
  const newResourcesCount=resources.filter(item=>Date.now()-new Date(item.created_at).getTime()<7*24*60*60*1000).length
  const nextAssessment=events[0]
  const greeting=now.getHours()<12?'Good morning':now.getHours()<17?'Good afternoon':'Good evening'
  function navigate(next:Tab) { setTab(next); setComposer(null); setMobileNavOpen(false) }
  return <section className={`class-dashboard-shell${mobileNavOpen?' nav-open':''}`}>
    <button type="button" className="class-mobile-menu" onClick={()=>setMobileNavOpen(value=>!value)} aria-label={mobileNavOpen?'Close navigation':'Open navigation'}>{mobileNavOpen?<CloseIcon size={19}/>:<Menu size={19}/>}</button>
    {mobileNavOpen&&<button type="button" className="class-sidebar-backdrop" onClick={()=>setMobileNavOpen(false)} aria-label="Close navigation drawer"/>}
    <aside className="class-dashboard-sidebar">
      <div className="class-sidebar-brand"><span className="class-sidebar-mark"><GraduationCap size={21}/></span><span><strong>CHUKA HUB</strong><small>Academic workspace</small></span></div>
      <div className="class-sidebar-profile"><span className="class-sidebar-avatar">{(profile.course||'C').slice(0,1).toUpperCase()}</span><span><strong>{profile.course}</strong><small>Year {profile.year} · Semester {profile.semester}</small></span></div>
      <div className="class-sidebar-label">ACADEMIC WORKSPACE</div>
      <nav className="class-sidebar-nav" aria-label="Academic navigation">
        {nav.filter(item=>item.group==='workspace').map(item=><button type="button" key={item.id} className={tab===item.id?'active':''} onClick={()=>navigate(item.id)}><item.icon size={17}/><span>{item.label}</span>{tab===item.id&&<ChevronRight size={15} className="class-sidebar-chevron"/>}</button>)}
      </nav>
      {isRep&&<>
        <div className="class-sidebar-label class-sidebar-management-label">CLASS REPRESENTATIVE</div>
        <nav className="class-sidebar-nav" aria-label="Class representative navigation">
          {nav.filter(item=>item.group==='management').map(item=><button type="button" key={item.id} className={tab===item.id?'active':''} onClick={()=>navigate(item.id)}><item.icon size={17}/><span>{item.label}</span>{tab===item.id&&<ChevronRight size={15} className="class-sidebar-chevron"/>}</button>)}
        </nav>
      </>}
      <div className="class-sidebar-bottom"><ShieldCheck size={15}/><span>Private class workspace</span></div>
    </aside>
    <div className="class-dashboard-main">
      <header className="class-dashboard-topbar">
        <div><span className="class-topbar-kicker">YOUR ACADEMIC SPACE</span><strong>{activeLabel}</strong></div>
        <button className="class-refresh" type="button" onClick={()=>void load()} aria-label="Refresh class data"><RefreshCw size={15}/> Refresh</button>
      </header>
      <div className="class-dashboard">
    <header className="class-dashboard-hero">
      <div className="class-hero-orb class-hero-orb-one"/><div className="class-hero-orb class-hero-orb-two"/>
      <div className="class-hero-top"><span className="class-dashboard-eyebrow"><GraduationCap size={14}/> CHUKA HUB · YOUR CLASSROOM</span><span className="class-session-chip">YEAR {profile.year} <i/> SEMESTER {profile.semester}</span></div>
      <h2>{profile.course}</h2><p>{profile.faculty} <span>·</span> Year {profile.year} <span>·</span> Semester {profile.semester}</p>
      <div className="class-hero-bottom"><div className="class-hero-meta"><span><Users size={14}/> Your class community</span><span><ShieldCheck size={14}/> Class-only space</span></div><button type="button" onClick={onEditProfile}>Edit class profile <Pencil size={14}/></button></div>
    </header>
    {tab==='overview'&&<>
    <div className="class-dashboard-welcome"><div><span className="class-panel-kicker">YOUR ACADEMIC OVERVIEW</span><h2>{greeting}, {getAuth().currentUser?.displayName?.split(' ')[0]||'Comrade'} 👋</h2><p>Here is what's happening in your class today.</p></div><button type="button" onClick={onEditProfile}><Pencil size={14}/> Academic profile</button></div>
    <div className="class-dashboard-stats">
      <div><span className="class-stat-icon"><BookOpen/></span><strong>{units.length.toString().padStart(2,'0')}</strong><span>Semester units</span></div>
      <div><span className="class-stat-icon"><ClipboardList/></span><strong>{events.length.toString().padStart(2,'0')}</strong><span>Upcoming assessments</span></div>
      <div><span className="class-stat-icon"><FileText/></span><strong>{newResourcesCount.toString().padStart(2,'0')}</strong><span>New resources · 7 days</span></div>
      <div><span className="class-stat-icon"><Megaphone/></span><strong>{announcements.length.toString().padStart(2,'0')}</strong><span>Class announcements</span></div>
    </div>
    </>}

    {error&&<p className="class-dashboard-error" role="alert">{error}</p>}{success&&<p className="class-dashboard-success" role="status"><Check size={15}/>{success}</p>}
    {loading?<div className="class-dashboard-skeleton"><span/><span/><span/></div>:<>
      {tab==='overview'&&<div className="class-dashboard-grid">
        <section className="class-dashboard-panel class-dashboard-wide class-next-class-panel"><div className="class-panel-heading"><div><span className="class-panel-kicker">YOUR NEXT LESSON</span><h3>Next class</h3><p>Your next scheduled session</p></div><button onClick={()=>setTab('timetable')}>Full timetable <CalendarDays size={14}/></button></div>
          {upcomingClass?<div className="class-next-class-content"><span className="class-next-class-icon"><GraduationCap size={25}/></span><div className="class-next-class-details"><strong>{upcomingClass.unit_name||upcomingClass.title}</strong><span>{upcomingClass.unit_code||'Class session'} · {days[upcomingClass.day_of_week-1]??'Scheduled day'}</span><small><Clock3 size={13}/>{time(upcomingClass.start_time)}–{time(upcomingClass.end_time)} <MapPin size={13}/>{upcomingClass.venue||'Venue to be announced'}</small></div><span className="class-next-class-tag">{upcomingClassIsToday?'TODAY':'UP NEXT'}</span></div>:<p className="class-empty"><CalendarDays/> No timetable has been published yet. Your next class will appear here.</p>}
        </section>
        <section className="class-dashboard-panel class-dashboard-wide"><div className="class-panel-heading"><div><span className="class-panel-kicker">THIS WEEK</span><h3>Class timetable</h3><p>Your scheduled lessons at a glance</p></div><button onClick={()=>setTab('timetable')}>View timetable <CalendarDays size={14}/></button></div>
          {schedule.length?<div className="class-overview-schedule">{schedule.slice(0,5).map(item=><article key={item.id}><span className="class-day">{days[item.day_of_week-1]??'Day'}</span><div><strong>{item.unit_code||item.title}{item.unit_name?' · '+item.unit_name:''}</strong><small><Clock3 size={12}/>{time(item.start_time)}–{time(item.end_time)} <MapPin size={12}/>{item.venue||'Venue TBA'}</small></div></article>)}</div>:<p className="class-empty"><CalendarDays/> No timetable yet. {isRep?'Add your first class session below.':'Your class rep will publish the timetable here.'}</p>}
          {isRep&&<button className="class-primary-action" onClick={()=>{setTab('timetable');setComposer('schedule')}}><Plus size={15}/> Add timetable entry</button>}
        </section>
        <section className="class-dashboard-panel"><div className="class-panel-heading"><div><span className="class-panel-kicker">STAY INFORMED</span><h3>Latest announcements</h3><p>Important class messages</p></div><button onClick={()=>setTab('announcements')}>See all <Bell size={14}/></button></div>
          {announcements.slice(0,3).length?announcements.slice(0,3).map(item=><article className="class-announcement" key={item.id}>{item.is_pinned&&<span className="class-pinned">PINNED</span>}<strong>{item.title}</strong><p>{item.message}</p><small>{date(item.created_at)}</small></article>):<p className="class-empty">No class announcements yet.</p>}
          {isRep&&<button className="class-primary-action" onClick={()=>{setTab('announcements');setComposer('announcement')}}><Plus size={15}/> Post announcement</button>}
        </section>
        <section className="class-dashboard-panel"><div className="class-panel-heading"><div><span className="class-panel-kicker">LEARNING</span><h3>Your units</h3><p>Units and lecturer contacts</p></div><button onClick={()=>setTab('units')}>View units <BookOpen size={14}/></button></div>
          {units.length?units.slice(0,5).map(unit=><article className="class-unit-row" key={unit.id}><strong>{unit.unit_code}</strong><span>{unit.unit_name}</span><small>{unit.lecturer_email} · {unit.invitation_status==='pending'?'Invitation pending':'Lecturer connected'}</small></article>):<p className="class-empty">Your class units will appear here once they are added.</p>}
        </section>
        <section className="class-dashboard-panel"><div className="class-panel-heading"><div><span className="class-panel-kicker">COMING UP</span><h3>Academic dates</h3><p>CATs, exams and assignments</p></div><button onClick={()=>setTab('tasks')}>View dates <ClipboardList size={14}/></button></div>
          {events.slice(0,4).length?events.slice(0,4).map(item=><article className="class-event-row" key={item.id}><span>{eventLabels[item.event_type]||item.event_type}</span><div><strong>{item.title}</strong><small>{item.unit_code?item.unit_code+' · ':''}{date(item.event_at)}</small></div></article>):<p className="class-empty">No upcoming academic dates posted.</p>}
          {isRep&&<button className="class-primary-action" onClick={()=>{setTab('tasks');setComposer('event')}}><Plus size={15}/> Add academic date</button>}
        </section>
        <section className="class-dashboard-panel class-dashboard-wide"><div className="class-panel-heading"><div><span className="class-panel-kicker">RECENTLY ADDED</span><h3>Learning resources</h3><p>Latest approved materials shared with your class</p></div><button onClick={()=>setTab('resources')}>Open class library <FileText size={14}/></button></div>
          {recentResources.length?recentResources.map(item=><article className="class-resource-row" key={item.id}><FileText/><div><strong>{item.title}</strong><small>{categoryLabels[item.category]||item.category}{item.unit_code?' · '+item.unit_code:''}</small><small>Added {date(item.created_at)}</small></div><button onClick={()=>void openResource(item)} aria-label={'Open '+item.title}><Download size={15}/></button></article>):<p className="class-empty">Approved learning materials will appear here when your class shares them.</p>}
        </section>
        <section className="class-dashboard-panel"><div className="class-panel-heading"><div><span className="class-panel-kicker">COMING UP</span><h3>Next assessment</h3><p>Your nearest academic deadline</p></div><button onClick={()=>setTab('tasks')}>All assessments <ClipboardList size={14}/></button></div>
          {nextAssessment?<article className="class-event-row"><span>{eventLabels[nextAssessment.event_type]||nextAssessment.event_type}</span><div><strong>{nextAssessment.title}</strong><small>{nextAssessment.unit_code?nextAssessment.unit_code+' · ':''}{date(nextAssessment.event_at)}</small></div></article>:<p className="class-empty">No upcoming assessments have been posted.</p>}
        </section>
      </div>}
      {tab==='timetable'&&<section className="class-dashboard-panel class-detail-panel"><div className="class-panel-heading"><div><span className="class-panel-kicker">YOUR WEEK</span><h3>Class timetable</h3><p>All scheduled lessons for your class</p></div>{isRep&&<button className="class-primary-action" onClick={()=>setComposer(composer==='schedule'?null:'schedule')}><Plus size={15}/> Add session</button>}</div>
        {composer==='schedule'&&isRep&&<form className="class-manager-form" onSubmit={submitSchedule}><h4>New timetable entry</h4><div className="class-form-grid"><label>Unit<select required value={scheduleDraft.unit_code} onChange={e=>{const selected=units.find(unit=>unit.unit_code===e.target.value);setScheduleDraft({...scheduleDraft,unit_code:selected?.unit_code??(e.target.value==='__other__'?'__other__':''),unit_name:selected?.unit_name??'',title:selected?.unit_name??''})}}><option value="">Choose a unit or activity</option>{units.map(unit=><option key={unit.id} value={unit.unit_code}>{unit.unit_code} — {unit.unit_name}</option>)}<option value="__other__">Other class activity</option></select></label><label>Session title<input required minLength={2} maxLength={120} value={scheduleDraft.title} onChange={e=>setScheduleDraft({...scheduleDraft,title:e.target.value})} placeholder="e.g. Circuit Analysis II / Consultation"/></label><label>Day<select value={scheduleDraft.day_of_week} onChange={e=>setScheduleDraft({...scheduleDraft,day_of_week:e.target.value})}>{days.map((d,i)=><option key={d} value={i+1}>{d}</option>)}</select></label><label>Start time<input type="time" required value={scheduleDraft.start_time} onChange={e=>setScheduleDraft({...scheduleDraft,start_time:e.target.value})}/></label><label>End time<input type="time" required value={scheduleDraft.end_time} onChange={e=>setScheduleDraft({...scheduleDraft,end_time:e.target.value})}/></label><label>Venue<input value={scheduleDraft.venue} onChange={e=>setScheduleDraft({...scheduleDraft,venue:e.target.value})} placeholder="Lecture room / lab"/></label><label className="class-form-wide">Notes (optional)<input value={scheduleDraft.details} onChange={e=>setScheduleDraft({...scheduleDraft,details:e.target.value})}/></label></div><FormActions saving={saving} cancel={()=>setComposer(null)} label="Publish timetable"/></form>}
        {schedule.length?schedule.map(item=><article className="class-manage-row" key={item.id}><span className="class-day">{days[item.day_of_week-1]}</span><div><strong>{item.title}{item.unit_code?' · '+item.unit_code:''}</strong><small><Clock3 size={12}/>{time(item.start_time)}–{time(item.end_time)} <MapPin size={12}/>{item.venue||'Venue TBA'}</small>{item.details&&<p>{item.details}</p>}</div>{isRep&&<button className="class-icon-danger" onClick={()=>void removeItem('class_schedule',item.id)} aria-label="Delete timetable entry"><Trash2 size={15}/></button>}</article>):<p className="class-empty">No sessions scheduled for this class yet.</p>}
      </section>}
      {tab==='announcements'&&<section className="class-dashboard-panel class-detail-panel"><div className="class-panel-heading"><div><span className="class-panel-kicker">CLASS COMMUNICATION</span><h3>Announcements</h3><p>Keep everyone in your class informed</p></div>{isRep&&<button className="class-primary-action" onClick={()=>setComposer(composer==='announcement'?null:'announcement')}><Plus size={15}/> New announcement</button>}</div>
        {composer==='announcement'&&isRep&&<form className="class-manager-form" onSubmit={submitAnnouncement}><h4>Share a class update</h4><label>Announcement title<input required minLength={2} maxLength={120} value={announcementDraft.title} onChange={e=>setAnnouncementDraft({...announcementDraft,title:e.target.value})}/></label><label>Message<textarea required minLength={2} maxLength={1500} rows={4} value={announcementDraft.message} onChange={e=>setAnnouncementDraft({...announcementDraft,message:e.target.value})}/></label><label className="class-check-label"><input type="checkbox" checked={announcementDraft.is_pinned} onChange={e=>setAnnouncementDraft({...announcementDraft,is_pinned:e.target.checked})}/> Pin this announcement</label><FormActions saving={saving} cancel={()=>setComposer(null)} label="Publish announcement"/></form>}
        {announcements.length?announcements.map(item=><article className="class-announcement class-announcement-full" key={item.id}>{item.is_pinned&&<span className="class-pinned">PINNED</span>}<strong>{item.title}</strong><p>{item.message}</p><small>{date(item.created_at)}</small>{isRep&&<button className="class-icon-danger" onClick={()=>void removeItem('class_announcements',item.id)} aria-label="Delete announcement"><Trash2 size={15}/></button>}</article>):<p className="class-empty">There are no announcements yet.</p>}
      </section>}
      {tab==='units'&&<section className="class-dashboard-panel class-detail-panel"><div className="class-panel-heading"><div><span className="class-panel-kicker">COURSE CURRICULUM & CLASS UNITS</span><h3>My Units</h3><p>Official units load automatically. Your class representative can add missing units for this semester.</p></div><div className="class-panel-heading-actions"><span className="class-resource-count">{selectedUnits.length} units</span>{isRep&&selectedYear===profile.year&&selectedSemester===profile.semester&&<button className="class-primary-action" onClick={()=>setComposer(composer==='unit'?null:'unit')}><Plus size={15}/> Add unit</button>}</div></div>
        {composer==='unit'&&isRep&&selectedYear===profile.year&&selectedSemester===profile.semester&&<form className="class-manager-form" onSubmit={submitUnit}><h4>Add a missing class unit</h4><p className="class-form-help">This adds the unit to your class only. It does not alter the official university curriculum.</p><div className="class-form-grid"><label>Unit code<input required minLength={2} maxLength={30} value={unitDraft.unit_code} onChange={e=>setUnitDraft({...unitDraft,unit_code:e.target.value})} placeholder="e.g. EENG 498"/></label><label>Unit name<input required minLength={2} maxLength={160} value={unitDraft.unit_name} onChange={e=>setUnitDraft({...unitDraft,unit_name:e.target.value})} placeholder="Enter the official unit name"/></label><label className="class-form-wide">Lecturer email (optional)<input type="email" value={unitDraft.lecturer_email} onChange={e=>setUnitDraft({...unitDraft,lecturer_email:e.target.value})} placeholder="lecturer@chuka.ac.ke"/></label></div><FormActions saving={saving} cancel={()=>setComposer(null)} label="Add unit to class"/></form>}
        <div className="class-curriculum-filters"><label className="class-curriculum-filter-field" htmlFor="my-units-academic-year"><span>Academic year</span><select id="my-units-academic-year" aria-label="Academic year" value={selectedYear} onChange={e=>setSelectedYear(Number(e.target.value))}>{availableYears.map(year=><option key={year} value={year}>Year {year}</option>)}</select></label><label className="class-curriculum-filter-field" htmlFor="my-units-semester"><span>Semester</span><select id="my-units-semester" aria-label="Semester" value={selectedSemester} onChange={e=>setSelectedSemester(Number(e.target.value))}><option value={1}>Semester 1</option><option value={2}>Semester 2</option><option value={3}>Semester 3</option></select></label><span>Current registration: Year {profile.year}, Semester {profile.semester}</span></div>
        {selectedUnits.length?selectedUnits.map(unit=><article className="class-unit-row class-unit-full" key={unit.id}><strong>{unit.unit_code}</strong><span>{unit.unit_name}</span><small>{unit.lecturer_email ? (unit.invitation_status==='pending'?'Lecturer connection pending':unit.lecturer_email) : 'Curriculum unit'}</small></article>):<p className="class-empty">No published units are available for Year {selectedYear}, Semester {selectedSemester}. The curriculum catalogue for this period may not have been added yet.</p>}</section>}
      {tab==='tasks'&&<section className="class-dashboard-panel class-detail-panel"><div className="class-panel-heading"><div><span className="class-panel-kicker">ACADEMIC CALENDAR</span><h3>CATs, exams & assignments</h3><p>Upcoming academic deadlines and sessions</p></div>{isRep&&<button className="class-primary-action" onClick={()=>setComposer(composer==='event'?null:'event')}><Plus size={15}/> Add date</button>}</div>
        {composer==='event'&&isRep&&<form className="class-manager-form" onSubmit={submitEvent}><h4>Add an academic date</h4><div className="class-form-grid"><label>Type<select value={eventDraft.event_type} onChange={e=>setEventDraft({...eventDraft,event_type:e.target.value})}><option value="assignment">Assignment</option><option value="cat">CAT</option><option value="exam">Exam</option></select></label><label>Title<input required minLength={2} maxLength={120} value={eventDraft.title} onChange={e=>setEventDraft({...eventDraft,title:e.target.value})}/></label><label>Unit code (optional)<input value={eventDraft.unit_code} onChange={e=>setEventDraft({...eventDraft,unit_code:e.target.value})}/></label><label>Date & time<input type="datetime-local" required value={eventDraft.event_at} onChange={e=>setEventDraft({...eventDraft,event_at:e.target.value})}/></label><label>Venue<input value={eventDraft.venue} onChange={e=>setEventDraft({...eventDraft,venue:e.target.value})}/></label><label>Details<input value={eventDraft.details} onChange={e=>setEventDraft({...eventDraft,details:e.target.value})}/></label></div><FormActions saving={saving} cancel={()=>setComposer(null)} label="Save academic date"/></form>}
        {events.length?events.map(item=><article className="class-event-row class-event-full" key={item.id}><span>{eventLabels[item.event_type]||item.event_type}</span><div><strong>{item.title}</strong><small>{item.unit_code?item.unit_code+' · ':''}{date(item.event_at)}{item.venue?' · '+item.venue:''}</small>{item.details&&<p>{item.details}</p>}</div>{isRep&&<button className="class-icon-danger" onClick={()=>void removeItem('class_events',item.id)} aria-label="Delete academic date"><Trash2 size={15}/></button>}</article>):<p className="class-empty">No upcoming CATs, exams or assignments posted.</p>}
      </section>}
      {tab==='management'&&isRep&&<section className="class-dashboard-panel class-detail-panel class-management-home">
        <div className="class-panel-heading"><div><span className="class-panel-kicker">REPRESENTATIVE WORKSPACE</span><h3>Class Management</h3><p>Manage class information and learning activity from one place.</p></div><span className="class-rep-active">ACTIVE</span></div>
        <div className="class-management-grid">
          <button type="button" onClick={()=>{setTab('timetable');setComposer('schedule')}}><CalendarDays/><strong>Manage timetable</strong><small>Add and organise weekly class sessions.</small><span>Open timetable <ChevronRight size={14}/></span></button>
          <button type="button" onClick={()=>{setTab('tasks');setComposer('event')}}><ClipboardList/><strong>Publish assessment</strong><small>Add assignments, CATs and examination dates.</small><span>Open assessments <ChevronRight size={14}/></span></button>
          <button type="button" onClick={()=>{setTab('announcements');setComposer('announcement')}}><Megaphone/><strong>Publish announcement</strong><small>Share important information with classmates.</small><span>Open announcements <ChevronRight size={14}/></span></button>
          <button type="button" onClick={()=>setTab('resources')}><FileText/><strong>Review learning uploads</strong><small>Review pending class resource submissions.</small><span>Open class library <ChevronRight size={14}/></span></button>
          <button type="button" onClick={()=>setTab('students')}><Users/><strong>Classmates & groups</strong><small>View the class roster, create groups and export student lists.</small><span>Manage classmates <ChevronRight size={14}/></span></button>
          <button type="button" onClick={()=>{setSelectedYear(profile.year);setSelectedSemester(profile.semester);setTab('units');setComposer('unit')}}><BookOpen/><strong>Add or view class units</strong><small>Add a missing unit or review the automatically populated curriculum.</small><span>Manage my units <ChevronRight size={14}/></span></button>
        </div>
        <p className="class-management-note"><ShieldCheck size={16}/> Management actions are available only to the class representative. Existing class data and approval rules remain unchanged.</p>
      </section>}
      {tab==='students'&&isRep&&<section className="class-dashboard-panel class-detail-panel class-students-panel">
        <div className="class-panel-heading"><div><span className="class-panel-kicker">CLASS DIRECTORY</span><h3>Classmates & groups</h3><p>{profile.course} · Year {profile.year} · Semester {profile.semester}</p></div><span className="class-resource-count">{classmates.length} students</span></div>
        <div className="class-roster-toolbar"><input aria-label="Search classmates" placeholder="Search by name or registration number" value={rosterSearch} onChange={e=>setRosterSearch(e.target.value)}/><div><button type="button" className="class-export-button" onClick={()=>downloadRoster('doc')} disabled={!classmates.length}><FileText size={15}/> Word</button><button type="button" className="class-export-button" onClick={()=>downloadRoster('csv')} disabled={!classmates.length}><Download size={15}/> CSV</button></div></div>
        <div className="class-roster-table-wrap"><table className="class-roster-table"><thead><tr><th>No.</th><th>Student name</th><th>Registration number</th></tr></thead><tbody>{filteredClassmates.map((student,index)=><tr key={student.id}><td>{index+1}</td><td>{student.display_name||'Student'}</td><td>{student.registration_number||'—'}</td></tr>)}</tbody></table>{!filteredClassmates.length&&<p className="class-empty">{classmates.length?'No students match your search.':'No students are registered in this class yet.'}</p>}</div>
        <div className="class-group-workspace">
          <div className="class-review-heading"><div><span className="class-panel-kicker">CLASS ORGANISATION</span><h4>Create a class group</h4><p>Select classmates to place them in a study or project group.</p></div><span>{groups.length} groups</span></div>
          <div className="class-manager-form class-auto-group-form"><p>Enter how many students should be in each group. The class roster will be arranged automatically, saved as groups, and exported to a Word document with names and registration numbers.</p><div className="class-form-grid"><label>Students per group<input type="number" min="1" max="500" step="1" required value={groupSize} onChange={e=>setGroupSize(Math.max(1,Number(e.target.value)||1))}/></label><div className="class-group-summary"><strong>{classmates.length?Math.ceil(classmates.length/groupSize):0} groups</strong><small>{classmates.length} registered students · last group may contain fewer students</small></div></div><button type="button" className="class-primary-action" disabled={saving||!classmates.length} onClick={()=>void createNumberedGroups()}><FileText size={15}/>{saving?'Creating groups…':'Create groups & download Word'}</button></div>
          <div className="class-groups-list"><h4>Existing groups</h4>{groups.length?groups.map(group=><article key={group.id}><div><strong>{group.name}</strong><small>{group.description||'Class group'} · {(groupMembers[group.id]??[]).length} members</small><p>{(groupMembers[group.id]??[]).map(id=>classmates.find(student=>student.id===id)?.display_name||'Student').join(', ')}</p></div><button type="button" className="class-icon-danger" onClick={()=>void deleteGroup(group.id)} aria-label={'Delete '+group.name}><Trash2 size={15}/></button></article>):<p className="class-empty">No groups created yet.</p>}</div>
        </div>
      </section>}
      {tab==='resources'&&<section className="class-dashboard-panel class-detail-panel"><div className="class-panel-heading"><div><span className="class-panel-kicker">SHARED LIBRARY</span><h3>Learning resources</h3><p>Approved materials available to this class</p></div><span className="class-resource-count">{resources.length} approved</span></div>
        {isRep&&<form className="class-rep-upload-form" onSubmit={uploadRepResource}><div className="class-review-heading"><div><span className="class-panel-kicker">CLASS REPRESENTATIVE UPLOAD</span><h4>Upload directly to Class Library</h4><p>Materials you upload as class rep are published immediately.</p></div><ShieldCheck size={20}/></div><div className="class-form-grid"><label>Resource title<input required minLength={2} maxLength={160} value={resourceDraft.title} onChange={e=>setResourceDraft({...resourceDraft,title:e.target.value})} placeholder="e.g. EENG 352 lecture notes"/></label><label>Category<select value={resourceDraft.category} onChange={e=>setResourceDraft({...resourceDraft,category:e.target.value})}><option value="lecture_notes">Lecture notes</option><option value="past_paper">Past paper</option><option value="cat">CAT</option><option value="practical_report">Practical report</option><option value="assignment">Assignment</option><option value="revision">Revision</option><option value="other">Other</option></select></label><label>Link to unit (optional)<select value={resourceDraft.unit_code} onChange={e=>setResourceDraft({...resourceDraft,unit_code:e.target.value})}><option value="">General class resource</option>{units.map(unit=><option key={unit.id} value={unit.unit_code}>{unit.unit_code} — {unit.unit_name}</option>)}</select></label><label>Resource year<input type="number" min="2000" max="2100" value={resourceDraft.resource_year} onChange={e=>setResourceDraft({...resourceDraft,resource_year:e.target.value})}/></label><label className="class-file-field">Choose file<input required type="file" accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.jpg,.jpeg,.png,.webp,.txt" onChange={e=>setResourceFile(e.target.files?.[0]??null)}/><small>{resourceFile?resourceFile.name:'PDF, Office documents, images or text · maximum 20 MB'}</small></label></div><div className="class-form-actions"><button type="submit" className="class-primary-action" disabled={saving||!resourceFile}><Upload size={15}/>{saving?'Uploading…':'Publish to Class Library'}</button></div></form>}{isRep&&<div className="class-review-box"><div className="class-review-heading"><div><span className="class-panel-kicker">CLASS REP REVIEW QUEUE</span><h4>Pending student uploads</h4><p>Check the material before approving it for everyone.</p></div><span>{pendingResources.length} pending</span></div>
          {pendingResources.length?pendingResources.map(item=><article className="class-pending-resource" key={item.id}><div><strong>{item.title}</strong><small>{categoryLabels[item.category]||item.category} · {item.original_name}</small><small>Uploaded {date(item.created_at)}</small></div><button onClick={()=>void openResource(item)} title="Preview upload"><Download size={15}/></button><button disabled={resourceBusy===item.id} className="class-approve" onClick={()=>void reviewResource(item,true)}><Check size={14}/> Approve</button><button disabled={resourceBusy===item.id} className="class-reject" onClick={()=>void reviewResource(item,false)}><X size={14}/> Reject</button></article>):<p className="class-empty">No pending uploads to review.</p>}
        </div>}
        {resources.length?resources.map(item=><article className="class-resource-row" key={item.id}><FileText/><div><strong>{item.title}</strong><small>{categoryLabels[item.category]||item.category}{item.unit_code?' · '+item.unit_code:''}{item.resource_year?' · '+item.resource_year:''}</small><small>{item.original_name}</small></div><button onClick={()=>void openResource(item)} aria-label={'Download '+item.title}><Download size={15}/></button></article>):<p className="class-empty">No approved resources yet. Uploads from students appear here after class-rep approval.</p>}
      </section>}
    </>}
    <p className="class-dashboard-footnote"><Users/> Your class space is visible to students in the same faculty, course, year and semester.</p>
      </div>
    </div>
  </section>
}

function FormActions({saving,cancel,label}:{saving:boolean;cancel:()=>void;label:string}) {
  return <div className="class-form-actions"><button type="button" onClick={cancel} className="class-form-cancel">Cancel</button><button type="submit" className="class-primary-action" disabled={saving}>{saving?'Saving…':<><Check size={15}/>{label}</>}</button></div>
}
