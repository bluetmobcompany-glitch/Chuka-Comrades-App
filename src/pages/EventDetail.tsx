import { useEffect,useState,type FormEvent } from 'react'
import { CalendarDays,MapPin,Ticket,ArrowLeft,Users } from 'lucide-react'
import { supabase } from '../lib/supabase'
import './Events.css'

type TicketType={id:string;name:string;description:string;price_kes:number;quantity:number|null}
type EventItem={id:string;title:string;summary:string;description:string;category:string;venue:string;starts_at:string;ends_at:string|null;cover_image_url:string|null;entry_mode:'free'|'paid';organiser_id:string}
export default function EventDetail({eventId}:{eventId:string}){
 const [event,setEvent]=useState<EventItem|null>(null),[types,setTypes]=useState<TicketType[]>([])
 const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState(''),[selectedType,setSelectedType]=useState(''),[quantity,setQuantity]=useState(1),[buyer,setBuyer]=useState({name:'',email:'',phone:''}),[showCheckout,setShowCheckout]=useState(false)
 useEffect(()=>{
  let active=true
  void (async()=>{
   if(!supabase||!eventId){setLoading(false);return}
   const {data,error:e}=await supabase.from('events').select('id,title,summary,description,category,venue,starts_at,ends_at,cover_image_url,entry_mode,organiser_id').eq('id',eventId).eq('status','published').eq('visibility','public').maybeSingle()
   if(e){if(active)setError(e.message);setLoading(false);return}
   if(!data){if(active){setEvent(null);setLoading(false)}return}
   if(!active)return
   setEvent(data as EventItem)
   if(data.entry_mode==='paid'){
    const {data:ticketRows,error:ticketError}=await supabase.from('event_ticket_types').select('id,name,description,price_kes,quantity').eq('event_id',eventId).order('created_at')
    if(ticketError){setError(ticketError.message)}else{setTypes((ticketRows||[]) as TicketType[]);setSelectedType(ticketRows?.[0]?.id||'')}
   }
   setLoading(false)
  })()
  return()=>{active=false}
 },[eventId])
 async function checkout(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(!supabase||!event||!selectedType)return
  setSaving(true);setError('')
  try{
   const {data,error:e2}=await supabase.functions.invoke('event-ticket-payments',{body:{action:'initialize',event_id:event.id,ticket_type_id:selectedType,quantity,attendee_name:buyer.name.trim(),attendee_email:buyer.email.trim(),attendee_phone:buyer.phone.trim()}})
   if(e2)throw e2;if(data?.error)throw new Error(data.error)
   if(!data?.authorization_url)throw new Error('Could not start Paystack checkout.')
   window.location.assign(data.authorization_url)
  }catch(cause){setError(cause instanceof Error?cause.message:'Could not start checkout.')}
  finally{setSaving(false)}
 }
 return <div className="events-page">
  <header className="events-topbar"><a href="#/events" className="events-brand"><img src={import.meta.env.BASE_URL+'chukalogo.png'} alt=""/><span>CHUKA <b>EVENTS</b></span></a><nav><a href="#/events">Discover</a><a href="#/clubs">Clubs</a></nav><a className="events-create-top" href="#/events"><ArrowLeft size={14}/> All events</a></header>
  <main className="events-main organiser-main">
   {loading?<div className="events-empty">Loading event…</div>:!event?<div className="events-empty"><h2>Event not found</h2><p>This event may have been cancelled or is no longer public.</p><a href="#/events">Back to events</a></div>:<>
    <section className="event-detail-hero"><div className="event-detail-cover">{event.cover_image_url?<img src={event.cover_image_url} alt=""/>:<div className="event-image-placeholder"><CalendarDays size={42}/><span>CHUKA EVENTS</span></div>}<span className="event-card-category">{event.category}</span></div><div className="event-detail-heading"><span className="events-kicker">CHUKA COMRADES EVENT</span><h1>{event.title}</h1><p>{event.summary}</p><div className="event-detail-meta"><span><CalendarDays size={16}/>{new Date(event.starts_at).toLocaleString()}</span><span><MapPin size={16}/>{event.venue}</span><span><Ticket size={16}/>{event.entry_mode==='free'?'Free entry':'Paid tickets'}</span></div>{event.entry_mode==='paid'&&<button className="events-submit" onClick={()=>setShowCheckout(true)} disabled={!types.length}>Get tickets</button>}</div></section>
    <div className="event-detail-grid"><section className="organiser-panel"><span className="events-kicker">EVENT DETAILS</span><h2>About this event</h2><p className="event-detail-description">{event.description||event.summary||'More details will be shared by the organiser.'}</p>{event.ends_at&&<p className="organiser-hint">Ends: {new Date(event.ends_at).toLocaleString()}</p>}</section>{event.entry_mode==='paid'&&<section className="organiser-panel"><span className="events-kicker">TICKETS</span><h2>Choose your ticket</h2>{types.map(t=><div className="event-detail-ticket" key={t.id}><div><b>{t.name}</b><p>{t.description||'Event admission ticket'}</p></div><strong>KSh {Number(t.price_kes).toLocaleString()}</strong></div>)}<p className="organiser-hint">5% Chuka Comrades commission is included in the ticket payment split. The organiser bears Paystack processing fees.</p></section>}</div>
   </>}
  </main><footer className="events-footer">© {new Date().getFullYear()} Chuka Comrades · Events and campus life.</footer>
  {showCheckout&&event&&<div className="events-modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowCheckout(false)}}><section className="events-modal"><button className="events-modal-close" onClick={()=>setShowCheckout(false)} aria-label="Close">×</button><span className="events-kicker">GUEST CHECKOUT</span><h2>Get tickets for {event.title}</h2><p>No account or Google sign-in is required.</p><form onSubmit={checkout}><label>Ticket type<select required value={selectedType} onChange={e=>setSelectedType(e.target.value)}>{types.map(t=><option key={t.id} value={t.id}>{t.name} — KSh {Number(t.price_kes).toLocaleString()}</option>)}</select></label><label>Quantity<input type="number" min="1" max="10" required value={quantity} onChange={e=>setQuantity(Math.max(1,Math.min(10,Number(e.target.value)||1)))}/></label><label>Full name<input required minLength={2} value={buyer.name} onChange={e=>setBuyer({...buyer,name:e.target.value})}/></label><label>Email<input type="email" required value={buyer.email} onChange={e=>setBuyer({...buyer,email:e.target.value})}/></label><label>Phone number<input type="tel" required minLength={9} value={buyer.phone} onChange={e=>setBuyer({...buyer,phone:e.target.value})}/></label>{error&&<p className="events-error" role="alert">{error}</p>}<button className="events-submit" disabled={saving||!selectedType}>{saving?'Connecting to Paystack…':'Continue to Paystack'}</button></form></section></div>}
 </div>
}
