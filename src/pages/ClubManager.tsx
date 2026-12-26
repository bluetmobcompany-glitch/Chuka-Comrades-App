import { useCallback,useEffect,useMemo,useState,type FormEvent } from 'react'
import type { User } from 'firebase/auth'
import { ArrowLeft,Users,ShieldCheck,UserPlus,LockKeyhole,RefreshCw } from 'lucide-react'
import { supabase } from '../lib/supabase'
import './Events.css'

type PermissionKey='manage_club'|'manage_members'|'manage_finance'|'manage_leadership'|'manage_events'
type Permissions=Record<PermissionKey,boolean>
type Club={id:string;name:string;slug:string;category:string;description:string;objectives:string;membership_fee_kes:number;membership_fee_period:string;owner_user_id:string;contact_email:string|null;contact_phone:string|null;meeting_schedule:string|null}
type Leader={id:string;user_id:string;position_title:string;permissions:Partial<Permissions>;active:boolean;term_start:string|null;term_end:string|null}
type Member={id:string;user_id:string;membership_status:string;show_in_public_directory:boolean;joined_at:string;expires_at:string|null}
const permissionLabels:Record<PermissionKey,string>={manage_club:'Edit club profile',manage_members:'Manage members',manage_finance:'Manage finances',manage_leadership:'Manage committee',manage_events:'Manage club events'}
const emptyPermissions:Permissions={manage_club:false,manage_members:false,manage_finance:false,manage_leadership:false,manage_events:false}

export default function ClubManager({user,clubId}:{user:User|null;clubId:string}){
 const [club,setClub]=useState<Club|null>(null),[leaders,setLeaders]=useState<Leader[]>([]),[members,setMembers]=useState<Member[]>([])
 const [permissions,setPermissions]=useState({manage_club:false,manage_members:false,manage_finance:false,manage_leadership:false}),[isOwner,setIsOwner]=useState(false)
 const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[tab,setTab]=useState<'overview'|'members'|'leadership'>('overview'),[query,setQuery]=useState('')
 const [leaderForm,setLeaderForm]=useState({user_id:'',position_title:'Committee member',permissions:{...emptyPermissions}})
 const [profileForm,setProfileForm]=useState({name:'',category:'General',description:'',objectives:'',contact_email:'',contact_phone:'',meeting_schedule:'',membership_fee_kes:'0',membership_fee_period:'one_time'})
 const load=useCallback(async()=>{
  if(!supabase||!user||!clubId){setLoading(false);return}
  setLoading(true);setError('')
  try{
   const {data,error:e}=await supabase.functions.invoke('event-ticket-payments',{body:{action:'club_portal',club_id:clubId}})
   if(e)throw e
   if(data?.error)throw new Error(data.error)
   setClub(data.club as Club);setProfileForm({name:data.club.name||'',category:data.club.category||'General',description:data.club.description||'',objectives:data.club.objectives||'',contact_email:data.club.contact_email||'',contact_phone:data.club.contact_phone||'',meeting_schedule:data.club.meeting_schedule||'',membership_fee_kes:String(data.club.membership_fee_kes??0),membership_fee_period:data.club.membership_fee_period||'one_time'});setLeaders((data.leaders||[]) as Leader[]);setMembers((data.members||[]) as Member[])
   setPermissions(data.permissions||{manage_club:false,manage_members:false,manage_finance:false,manage_leadership:false});setIsOwner(!!data.is_owner)
  }catch(cause){setError(cause instanceof Error?cause.message:'Could not load the club portal.')}
  finally{setLoading(false)}
 },[user,clubId])
 useEffect(()=>{void load()},[load])
 const filteredMembers=useMemo(()=>members.filter(m=>m.user_id.toLowerCase().includes(query.toLowerCase())),[members,query])
 async function saveProfile(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(!supabase)return
  setSaving(true);setError('');setNotice('')
  try{
   const {data,error:e}=await supabase.functions.invoke('event-ticket-payments',{body:{action:'club_update_profile',club_id:clubId,...profileForm}})
   if(e)throw e;if(data?.error)throw new Error(data.error)
   setNotice('Club profile updated.');await load()
  }catch(cause){setError(cause instanceof Error?cause.message:'Could not update club profile.')}
  finally{setSaving(false)}
 }
 async function addLeader(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(!supabase)return
  setSaving(true);setError('');setNotice('')
  try{
   const {data,error:e}=await supabase.functions.invoke('event-ticket-payments',{body:{action:'club_save_leader',club_id:clubId,user_id:leaderForm.user_id.trim(),position_title:leaderForm.position_title.trim(),permissions:leaderForm.permissions}})
   if(e)throw e;if(data?.error)throw new Error(data.error)
   setLeaderForm({user_id:'',position_title:'Committee member',permissions:{...emptyPermissions}})
   setNotice('Committee member added or updated.');await load()
  }catch(cause){setError(cause instanceof Error?cause.message:'Could not save committee member.')}
  finally{setSaving(false)}
 }
 async function pauseLeader(leader:Leader){
  if(!supabase||!window.confirm('Remove this committee member’s active access?'))return
  setError('');setNotice('')
  const {data,error:e}=await supabase.functions.invoke('event-ticket-payments',{body:{action:'club_pause_leader',club_id:clubId,leader_id:leader.id}})
  if(e||data?.error){setError(data?.error||e?.message||'Could not remove committee member.');return}
  setNotice('Committee access removed.');await load()
 }
 async function updateMember(member:Member,status:string){
  if(!supabase)return
  setError('');setNotice('')
  const {data,error:e}=await supabase.functions.invoke('event-ticket-payments',{body:{action:'club_update_member_status',club_id:clubId,member_id:member.id,status}})
  if(e||data?.error){setError(data?.error||e?.message||'Could not update membership.');return}
  setMembers(current=>current.map(m=>m.id===member.id?{...m,membership_status:status}:m));setNotice('Membership status updated.')
 }
 if(!user)return <div className="events-page"><main className="events-empty"><h2>Sign in required</h2><p>Sign in to access club management.</p><a href="#/clubs">Back to clubs</a></main></div>
 return <div className="events-page">
  <header className="events-topbar"><a href="#/clubs" className="events-brand"><img src={import.meta.env.BASE_URL+'chukalogo.png'} alt=""/><span>CHUKA <b>CLUB PORTAL</b></span></a><nav><a href="#/clubs">Clubs directory</a><a href="#/events">Events</a></nav><a className="events-create-top" href="#/clubs">Back to clubs</a></header>
  <main className="events-main organiser-main">
   <div className="organiser-heading"><div><span className="events-kicker">CLUB MANAGEMENT PORTAL</span><h1>{club?.name||'Club workspace'}</h1><p>Manage committee access, membership and your community.</p></div><button className="organiser-back" onClick={()=>{window.location.hash='#/clubs'}}><ArrowLeft size={15}/> Clubs</button></div>
   {error&&<p className="events-error" role="alert">{error}</p>}{notice&&<p className="events-notice" role="status">{notice}</p>}
   {loading?<div className="events-empty">Loading club workspace…</div>:!club?<div className="events-empty"><h3>Club portal unavailable</h3><p>This club may not exist, or your account may not have management access.</p><button onClick={()=>void load()}><RefreshCw size={14}/> Try again</button></div>:<>
    <section className="organiser-panel"><div className="organiser-panel-head"><div><span className="events-kicker">{club.category}</span><h2>{club.name}</h2><p>{club.description||'No description added.'}</p></div><span className={'organiser-status '+(isOwner?'status-published':'')}>{isOwner?'Owner':'Committee access'}</span></div><div className="organiser-metrics"><div><span><Users size={15}/> Members</span><b>{members.length}</b></div><div><span><ShieldCheck size={15}/> Active committee</span><b>{leaders.filter(l=>l.active).length}</b></div><div><span>Membership fee</span><b>KSh {Number(club.membership_fee_kes).toLocaleString()}</b></div><div><span>Public listing</span><b>Yes</b></div></div></section>
    <div className="organiser-tabs">{(['overview','members','leadership'] as const).map(t=><button key={t} className={tab===t?'active':''} onClick={()=>setTab(t)}>{t==='overview'?'Overview':t==='members'?'Members':'Leadership'}</button>)}</div>
    {tab==='overview'&&<><section className="organiser-panel"><h3>Club workspace</h3><p>Use the Members tab to review membership and the Leadership tab to appoint committee members and assign responsibilities.</p><div className="organiser-summary-grid"><span><Users size={15}/>{members.filter(m=>m.membership_status==='active').length} active members</span><span><ShieldCheck size={15}/>{leaders.filter(l=>l.active).length} active leaders</span><span><LockKeyhole size={15}/>Role-based management permissions</span></div><p className="organiser-hint">Members control their own public-directory visibility. Committee members only receive the permissions assigned to them.</p></section>{(permissions.manage_club||isOwner)&&<form className="organiser-panel organiser-form" onSubmit={saveProfile}><h3>Edit public club profile</h3><label>Club name<input required minLength={3} maxLength={120} value={profileForm.name} onChange={e=>setProfileForm({...profileForm,name:e.target.value})}/></label><label>Category<input required minLength={2} maxLength={60} value={profileForm.category} onChange={e=>setProfileForm({...profileForm,category:e.target.value})}/></label><label>Description<textarea rows={3} maxLength={2000} value={profileForm.description} onChange={e=>setProfileForm({...profileForm,description:e.target.value})}/></label><label>Objectives<textarea rows={3} maxLength={2000} value={profileForm.objectives} onChange={e=>setProfileForm({...profileForm,objectives:e.target.value})}/></label><div className="events-form-row"><label>Contact email<input type="email" value={profileForm.contact_email} onChange={e=>setProfileForm({...profileForm,contact_email:e.target.value})}/></label><label>Contact phone<input value={profileForm.contact_phone} onChange={e=>setProfileForm({...profileForm,contact_phone:e.target.value})}/></label></div><label>Meeting schedule<input value={profileForm.meeting_schedule} onChange={e=>setProfileForm({...profileForm,meeting_schedule:e.target.value})} placeholder="e.g. Fridays, 4 PM"/></label><div className="events-form-row"><label>Membership fee (KSh)<input type="number" min="0" max="1000000" step="1" value={profileForm.membership_fee_kes} onChange={e=>setProfileForm({...profileForm,membership_fee_kes:e.target.value})}/></label><label>Membership period<select value={profileForm.membership_fee_period} onChange={e=>setProfileForm({...profileForm,membership_fee_period:e.target.value})}><option value="one_time">One-time</option><option value="semester">Per semester</option><option value="academic_year">Per academic year</option></select></label></div><button className="events-submit" disabled={saving}>{saving?'Saving…':'Save club profile'}</button></form>}</>}
    {tab==='members'&&<section className="organiser-panel"><div className="organiser-panel-head"><div><h3>Club members</h3><p>Review membership status. Public-directory visibility remains each member’s choice.</p></div><span className="organiser-status">{members.length} records</span></div>{!permissions.manage_members&&!isOwner?<p className="organiser-hint">You do not have permission to manage members.</p>:<><label>Search by member account UID<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search member UID"/></label><div className="organiser-staff-list">{filteredMembers.length?filteredMembers.map(m=><div className="organiser-staff-row" key={m.id}><div className="organiser-staff-avatar"><Users size={17}/></div><div className="organiser-staff-info"><b>{m.user_id}</b><span>{m.membership_status.replace('_',' ')} · Joined {new Date(m.joined_at).toLocaleDateString()} · {m.show_in_public_directory?'Public profile opted in':'Private profile'}</span></div><select aria-label="Membership status" value={m.membership_status} onChange={e=>void updateMember(m,e.target.value)}><option value="active">Active</option><option value="suspended">Suspended</option><option value="left">Left</option><option value="expired" disabled>Expired</option><option value="pending_payment" disabled>Pending payment</option></select></div>):<div className="events-empty">No members match this search.</div>}</div></>}</section>}
    {tab==='leadership'&&<section className="organiser-panel"><div className="organiser-panel-head"><div><h3>Club leadership & committee</h3><p>Appoint multiple leaders and assign separate responsibilities.</p></div><span className="organiser-status">{leaders.filter(l=>l.active).length} active</span></div>{permissions.manage_leadership||isOwner?<form className="organiser-staff-form" onSubmit={addLeader}><label>Committee member email or Firebase UID<input required minLength={5} value={leaderForm.user_id} onChange={e=>setLeaderForm({...leaderForm,user_id:e.target.value})} placeholder="Member email or account UID"/></label><label>Position / title<input required maxLength={80} value={leaderForm.position_title} onChange={e=>setLeaderForm({...leaderForm,position_title:e.target.value})}/></label><div className="club-permission-grid">{(Object.keys(permissionLabels) as PermissionKey[]).map(key=><label key={key}><input type="checkbox" checked={leaderForm.permissions[key]} onChange={e=>setLeaderForm(current=>({...current,permissions:{...current.permissions,[key]:e.target.checked}}))}/>{permissionLabels[key]}</label>)}</div><button className="events-submit" disabled={saving}><UserPlus size={15}/>{saving?'Saving…':'Add / update committee member'}</button></form>:<p className="organiser-hint">You do not have permission to manage committee members.</p>}<div className="organiser-staff-list"><h4>Committee list</h4>{leaders.length?leaders.map(l=><div className="organiser-staff-row" key={l.id}><div className="organiser-staff-avatar"><ShieldCheck size={17}/></div><div className="organiser-staff-info"><b>{l.position_title}</b><span>{l.user_id} · {l.active?'Active':'Inactive'} · {Object.entries(l.permissions||{}).filter(([,v])=>v===true).map(([k])=>k.replace('manage_','')).join(', ')||'No permissions'}</span></div>{(permissions.manage_leadership||isOwner)&&l.active&&l.user_id!==club.owner_user_id&&<button type="button" className="organiser-icon-action danger" onClick={()=>void pauseLeader(l)} title="Remove committee access">×</button>}</div>):<div className="events-empty">No committee members yet.</div>}</div></section>}
   </>}
  </main><footer className="events-footer">© {new Date().getFullYear()} Chuka Comrades · Club management.</footer>
 </div>
}
