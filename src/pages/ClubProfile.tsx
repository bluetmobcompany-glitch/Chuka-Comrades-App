import { useEffect,useState } from 'react'
import type { User } from 'firebase/auth'
import { ArrowLeft,Users,CalendarDays,MapPin,ShieldCheck } from 'lucide-react'
import { supabase } from '../lib/supabase'
import './Events.css'

type Club={id:string;name:string;slug:string;category:string;description:string;objectives:string;logo_url:string|null;cover_image_url:string|null;contact_email:string|null;contact_phone:string|null;meeting_schedule:string|null;membership_fee_kes:number;membership_fee_period:string}
type PublicPerson={display_name:string;photo_url:string|null;position_title?:string;joined_at?:string}
const periodLabel=(period:string)=>period==='semester'?'per semester':period==='academic_year'?'per academic year':'one-time'

export default function ClubProfile({user,slug}:{user:User|null;slug:string}){
 const [club,setClub]=useState<Club|null>(null),[members,setMembers]=useState<PublicPerson[]>([]),[leaders,setLeaders]=useState<PublicPerson[]>([])
 const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('')
 useEffect(()=>{
  let active=true
  void (async()=>{
   if(!supabase||!slug){setLoading(false);return}
   setLoading(true);setError('')
   const {data,error:e}=await supabase.from('clubs').select('id,name,slug,category,description,objectives,logo_url,cover_image_url,contact_email,contact_phone,meeting_schedule,membership_fee_kes,membership_fee_period').eq('slug',slug).eq('is_public',true).maybeSingle()
   if(e){if(active)setError(e.message);setLoading(false);return}
   if(!data){if(active){setClub(null);setLoading(false)}return}
   if(!active)return
   setClub(data as Club)
   const {data:directory,error:directoryError}=await supabase.functions.invoke('event-ticket-payments',{body:{action:'public_club_directory',club_id:data.id}})
   if(directoryError||directory?.error){setError(directory?.error||directoryError?.message||'Could not load the member directory.')}
   else{setMembers((directory?.members||[]) as PublicPerson[]);setLeaders((directory?.leaders||[]) as PublicPerson[])}
   setLoading(false)
  })()
  return()=>{active=false}
 },[slug])
 async function join(){
  if(!club||!supabase)return
  if(!user){setError('Sign in to join this club.');return}
  setSaving(true);setError('');setNotice('')
  try{
   if(Number(club.membership_fee_kes)>0){
    const {data,error:e}=await supabase.functions.invoke('event-ticket-payments',{body:{action:'initialize_club_membership',club_id:club.id}})
    if(e)throw e;if(data?.error)throw new Error(data.error)
    if(data?.already_completed){setNotice('You are already an active member of this club.');return}
    if(!data?.authorization_url)throw new Error('Could not start membership checkout.')
    window.location.assign(data.authorization_url);return
   }
   const {error:e}=await supabase.from('club_members').insert({club_id:club.id,user_id:user.uid,membership_status:'active',show_in_public_directory:false})
   if(e&&e.code!=='23505')throw e
   setNotice(e?.code==='23505'?'You are already a member of this club.':'You have joined this club. Your profile remains private unless you opt in from the clubs page.')
  }catch(cause){setError(cause instanceof Error?cause.message:'Could not join this club.')}
  finally{setSaving(false)}
 }
 return <div className="events-page">
  <header className="events-topbar"><a href="#/clubs" className="events-brand"><img src={import.meta.env.BASE_URL+'chukalogo.png'} alt=""/><span>CHUKA <b>CLUBS</b></span></a><nav><a href="#/events">Events</a><a href="#/clubs">Clubs</a></nav><a href="#/clubs" className="events-create-top"><ArrowLeft size={14}/> Directory</a></header>
  <main className="events-main organiser-main">
   {loading?<div className="events-empty">Loading club page…</div>:!club?<div className="events-empty"><h2>Club not found</h2><p>This public club page may have been removed.</p><a href="#/clubs">Back to clubs</a></div>:<>
    <section className="club-profile-hero">
     <div className="club-profile-cover">{club.cover_image_url?<img src={club.cover_image_url} alt=""/>:<div className="event-image-placeholder"><Users size={38}/><span>CHUKA COMMUNITY</span></div>}</div>
     <div className="club-profile-heading"><div className="club-profile-logo">{club.logo_url?<img src={club.logo_url} alt=""/>:<Users size={26}/>}</div><div><span className="events-kicker">{club.category}</span><h1>{club.name}</h1><p>{club.description||'A Chuka Comrades community.'}</p></div><button className="events-submit" onClick={()=>void join()} disabled={saving}>{saving?'Please wait…':Number(club.membership_fee_kes)>0?'Pay & join':'Join club'}</button></div>
    </section>
    {error&&<p className="events-error" role="alert">{error}</p>}{notice&&<p className="events-notice" role="status">{notice}</p>}
    <div className="club-profile-grid">
     <section className="organiser-panel"><span className="events-kicker">ABOUT THE CLUB</span><h2>What we're about</h2><p>{club.objectives||'Club objectives have not been added yet.'}</p><div className="organiser-summary-grid"><span><Users size={15}/>{members.length} public members</span><span><ShieldCheck size={15}/>{leaders.length} committee leaders</span><span><CalendarDays size={15}/>{club.meeting_schedule||'Meeting schedule not listed'}</span><span><MapPin size={15}/>{club.contact_phone||club.contact_email||'Contact details not listed'}</span></div><div className="events-modal-policy"><b>Membership</b><span>{Number(club.membership_fee_kes)>0?'KSh '+Number(club.membership_fee_kes).toLocaleString()+' '+periodLabel(club.membership_fee_period):'Free to join'}. {Number(club.membership_fee_kes)>0?'Paystack processing fees are borne by the club; Chuka Comrades takes no membership commission.':''}</span></div></section>
     <section className="organiser-panel"><div className="organiser-panel-head"><div><span className="events-kicker">THE TEAM</span><h2>Leadership</h2></div></div><div className="club-public-people">{leaders.length?leaders.map((person,i)=><div className="club-public-person" key={person.position_title+'-'+i}>{person.photo_url?<img src={person.photo_url} alt=""/>:<span><ShieldCheck size={17}/></span>}<div><b>{person.display_name}</b><small>{person.position_title}</small></div></div>):<p className="organiser-hint">Leadership details will appear here when the club appoints its committee.</p>}</div></section>
    </div>
    <section className="organiser-panel"><div className="organiser-panel-head"><div><span className="events-kicker">COMMUNITY</span><h2>Public members</h2><p>These are members who have chosen to display their profiles publicly.</p></div><span className="organiser-status">{members.length} visible</span></div><div className="club-public-people club-public-members">{members.length?members.map((person,i)=><div className="club-public-person" key={person.display_name+'-'+i}>{person.photo_url?<img src={person.photo_url} alt=""/>:<span><Users size={17}/></span>}<div><b>{person.display_name}</b><small>Club member</small></div></div>):<p className="organiser-hint">No members have opted into the public directory yet. Members control this setting from their club memberships page.</p>}</div></section>
   </>}
  </main><footer className="events-footer">© {new Date().getFullYear()} Chuka Comrades · Public club profile.</footer>
 </div>
}
