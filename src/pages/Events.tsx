import { useEffect, useMemo, useState, type FormEvent } from 'react'
import type { User } from 'firebase/auth'
import { CalendarDays, MapPin, Ticket, Users, Plus, Search, Sparkles } from 'lucide-react'
import QRCode from 'qrcode'
import { supabase } from '../lib/supabase'
import './Events.css'

type TicketType = { id: string; name: string; description?: string; price_kes: number; quantity: number | null }
type EventRow = {
  id: string; title: string; summary: string; category: string; venue: string
  starts_at: string; cover_image_url: string | null; entry_mode: 'free' | 'paid'
  event_ticket_types?: TicketType[]
}
type IssuedTicket = { ticket_code: string; attendee_name: string; qr_payload: string }
function TicketQr({ value }: { value: string }) {
  const [src,setSrc] = useState('')
  useEffect(()=>{let active=true;QRCode.toDataURL(value,{width:220,margin:1,errorCorrectionLevel:'M'}).then(url=>{if(active)setSrc(url)}).catch(()=>{});return()=>{active=false}},[value])
  return src ? <img className="guest-ticket-qr" src={src} alt="Ticket QR code"/> : <span>Preparing QR code…</span>
}
const categories = ['All','Entertainment','Sports','Academic','Technology','Business','Social','Religious','Charity','Other']
const refundStatusMessage=(status:string)=>status==='processed'?'Paystack confirms that the refund has been processed. Your bank may take up to 10 business days to show the funds.':status==='failed'?'Paystack reports that the refund failed. Your payment is recorded and needs support review.':status==='initiation_failed'?'The refund request could not be started automatically. Your payment is recorded for support follow-up.':status==='needs_attention'?'Paystack needs additional information to complete the refund. Please contact support.':'Your payment was received, but the order could not be fulfilled. The refund is pending with Paystack.'

export default function Events({ user }: { user: User | null }) {
  const [events,setEvents] = useState<EventRow[]>([])
  const [loading,setLoading] = useState(true)
  const [query,setQuery] = useState('')
  const [category,setCategory] = useState('All')
  const [showCreate,setShowCreate] = useState(false)
  const [saving,setSaving] = useState(false)
  const [notice,setNotice] = useState('')
  const [error,setError] = useState('')
  const [form,setForm] = useState({title:'',summary:'',description:'',category:'Social',venue:'',starts_at:'',ends_at:'',entry_mode:'free' as 'free'|'paid',ticket_name:'Regular',ticket_price:'',ticket_quantity:''})
  const [checkoutEvent,setCheckoutEvent] = useState<EventRow|null>(null)
  const [ticketTypeId,setTicketTypeId] = useState('')
  const [ticketQuantity,setTicketQuantity] = useState(1)
  const [buyer,setBuyer] = useState({name:'',email:'',phone:''})
  const [paymentReference,setPaymentReference] = useState('')
  const [showTicketLookup,setShowTicketLookup] = useState(false)
  const [activationReference,setActivationReference] = useState('')
  const [activationComplete,setActivationComplete] = useState(false)
  const [issuedTickets,setIssuedTickets] = useState<IssuedTicket[]>([])
  const [paymentBusy,setPaymentBusy] = useState(false)
  const [paymentError,setPaymentError] = useState('')

  async function loadEvents() {
    setLoading(true)
    if (!supabase) { setEvents([]); setLoading(false); return }
    const {data} = await supabase.from('events').select('id,title,summary,category,venue,starts_at,cover_image_url,entry_mode,event_ticket_types(id,name,description,price_kes,quantity)').eq('status','published').eq('visibility','public').order('starts_at',{ascending:true})
    setEvents((data || []) as EventRow[])
    setLoading(false)
  }
  useEffect(()=>{void loadEvents()},[])
  useEffect(()=>{const params=new URLSearchParams(window.location.search);const ref=params.get('reference');const activation=params.get('activation_reference');if(ref){setPaymentReference(ref);setPaymentError('Payment return detected. Enter the email used at checkout to retrieve your tickets.')}if(activation){setActivationReference(activation);void verifyActivation(activation)}},[])
  async function verifyActivation(reference:string){if(!supabase)return;setPaymentBusy(true);setPaymentError('');try{const {data,error:invokeError}=await supabase.functions.invoke('event-ticket-payments',{body:{action:'verify_activation',reference}});if(invokeError)throw invokeError;if(data?.error)throw new Error(data.error);if(data?.refund_required){setActivationComplete(false);setPaymentError(refundStatusMessage(data.refund_status));return;}setActivationComplete(true);setNotice('KSh 200 activation payment confirmed. Your event is now public.');await loadEvents();}catch(cause){setPaymentError(cause instanceof Error?cause.message:'Could not verify activation payment.')}finally{setPaymentBusy(false)}}
  const openCheckout=(event:EventRow)=>{const first=event.event_ticket_types?.[0];setCheckoutEvent(event);setTicketTypeId(first?.id||'');setTicketQuantity(1);setIssuedTickets([]);setPaymentError('');setBuyer({name:'',email:'',phone:''})}
  async function startCheckout(e:FormEvent<HTMLFormElement>){e.preventDefault();if(!supabase||!checkoutEvent||!ticketTypeId){setPaymentError('This event has no available ticket category.');return}setPaymentBusy(true);setPaymentError('');try{const {data,error:invokeError}=await supabase.functions.invoke('event-ticket-payments',{body:{action:'initialize',event_id:checkoutEvent.id,ticket_type_id:ticketTypeId,quantity:ticketQuantity,attendee_name:buyer.name.trim(),attendee_email:buyer.email.trim(),attendee_phone:buyer.phone.trim()}});if(invokeError)throw invokeError;if(data?.error||!data?.authorization_url)throw new Error(data?.error||'Could not start Paystack checkout.');window.location.assign(data.authorization_url)}catch(cause){setPaymentError(cause instanceof Error?cause.message:'Could not start checkout.')}finally{setPaymentBusy(false)}}
  async function retrieveTickets(e:FormEvent<HTMLFormElement>){e.preventDefault();if(!supabase||!paymentReference)return;setPaymentBusy(true);setPaymentError('');setIssuedTickets([]);try{const {data:verified,error:verifyError}=await supabase.functions.invoke('event-ticket-payments',{body:{action:'verify',reference:paymentReference,attendee_email:buyer.email.trim()}});if(verifyError)throw verifyError;if(verified?.error)throw new Error(verified.error);if(verified?.refund_required){setPaymentError(refundStatusMessage(verified.refund_status));return;}const {data:result,error:ticketError}=await supabase.functions.invoke('event-ticket-payments',{body:{action:'my_tickets',reference:paymentReference,attendee_email:buyer.email.trim()}});if(ticketError)throw ticketError;if(result?.error)throw new Error(result.error);setIssuedTickets((result?.tickets||[]) as IssuedTicket[]);if(!result?.tickets?.length)throw new Error('Payment is confirmed, but tickets are not available yet. Please try again shortly.')}catch(cause){setPaymentError(cause instanceof Error?cause.message:'Could not retrieve tickets.')}finally{setPaymentBusy(false)}}
  const filtered = useMemo(()=>events.filter(item=>(category==='All'||item.category===category)&&(!query.trim()||[item.title,item.summary,item.venue,item.category].some(v=>v?.toLowerCase().includes(query.trim().toLowerCase())))),[events,category,query])

  async function createEvent(e:FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!user || !supabase) {setError('Sign in to create an event.');return}
    setSaving(true);setError('');setNotice('')
    try {
      const start = new Date(form.starts_at)
      const end = form.ends_at ? new Date(form.ends_at) : null
      if (Number.isNaN(start.getTime()) || (end && end<=start)) throw new Error('Check the event date and end time.')
      if (form.entry_mode==='paid' && (!Number(form.ticket_price)||Number(form.ticket_price)<=0)) throw new Error('Enter a valid ticket price.')
      const {data,error:insertError}=await supabase.from('events').insert({
        organiser_id:user.uid,title:form.title.trim(),summary:form.summary.trim(),description:form.description.trim(),
        category:form.category,venue:form.venue.trim(),starts_at:start.toISOString(),ends_at:end?.toISOString()||null,
        entry_mode:form.entry_mode,visibility:'public',status:form.entry_mode==='free'?'activation_pending':'draft'
      }).select('id').single()
      if(insertError) throw insertError
      if(form.entry_mode==='paid'){
        const {error:ticketError}=await supabase.from('event_ticket_types').insert({event_id:data.id,name:form.ticket_name.trim()||'Regular',price_kes:Number(form.ticket_price),quantity:form.ticket_quantity?Number(form.ticket_quantity):null})
        if(ticketError) throw ticketError
        const {error:publishError}=await supabase.from('events').update({status:'published'}).eq('id',data.id).eq('organiser_id',user.uid)
        if(publishError) throw publishError
        setNotice('Your event is public. Ticket checkout opens once you connect your Paystack settlement account.')
      } else {
        const {data:activation,error:activationError}=await supabase.functions.invoke('event-ticket-payments',{body:{action:'initialize_activation',event_id:data.id}})
        if(activationError) throw activationError
        if(activation?.error||!activation?.authorization_url) throw new Error(activation?.error||'Could not start the KSh 200 activation payment.')
        window.location.assign(activation.authorization_url)
        return
      }
      setShowCreate(false)
      setForm({title:'',summary:'',description:'',category:'Social',venue:'',starts_at:'',ends_at:'',entry_mode:'free',ticket_name:'Regular',ticket_price:'',ticket_quantity:''})
      await loadEvents()
    } catch(cause) {setError(cause instanceof Error?cause.message:'Could not save this event.')}
    finally {setSaving(false)}
  }

  return <div className="events-page">
    <header className="events-topbar">
      <a href="#" className="events-brand"><img src={import.meta.env.BASE_URL+'chukalogo.png'} alt=""/><span>CHUKA <b>EVENTS</b></span></a>
      <nav><a href="#/events">Discover</a><a href="#/clubs">Clubs</a>{user&&<><a href="#/events/manage">My events</a><a href="#/events/scan">Staff scanner</a></>}</nav><button className="events-retrieve-link" onClick={()=>{setPaymentReference('');setShowTicketLookup(true);setPaymentError('');setIssuedTickets([])}}>Retrieve tickets</button>
      <button className="events-create-top" onClick={()=>user?setShowCreate(true):setError('Sign in to create an event.')}><Plus size={16}/> Create event</button>
    </header>
    <main className="events-main">
      <section className="events-hero">
        <div className="events-hero-copy"><span className="events-kicker"><Sparkles size={14}/> CHUKA COMRADES PRESENTS</span><h1>Find your <em>people.</em><br/>Be part of something.</h1><p>Discover campus happenings, find new communities and never miss the moments that matter.</p><div className="events-hero-stats"><span><CalendarDays size={16}/> Campus & city events</span><span><Ticket size={16}/> Digital tickets</span><span><Users size={16}/> Clubs & communities</span></div></div>
        <div className="events-hero-art"><div className="events-orbit events-orbit-one"/><div className="events-orbit events-orbit-two"/><div className="events-art-card"><CalendarDays size={36}/><b>YOUR NEXT<br/>GOOD MEMORY</b><small>starts here</small></div></div>
      </section>
      <section className="events-discover">
        <div className="events-section-heading"><div><span className="events-kicker">WHAT'S HAPPENING</span><h2>Discover events</h2><p>Good plans start with knowing what's on.</p></div><label className="events-search"><Search size={17}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search events or venues"/></label></div>
        <div className="events-categories">{categories.map(item=><button key={item} className={category===item?'active':''} onClick={()=>setCategory(item)}>{item}</button>)}</div>
        {notice&&<p className="events-notice">{notice}</p>}{error&&<p className="events-error" role="alert">{error}</p>}
        {loading?<div className="events-empty">Loading events…</div>:filtered.length?<div className="events-grid">{filtered.map(item=><article className="event-card" key={item.id}><div className="event-card-image">{item.cover_image_url?<img src={item.cover_image_url} alt=""/>:<div className="event-image-placeholder"><CalendarDays size={36}/><span>CHUKA EVENTS</span></div>}<span className="event-card-category">{item.category}</span></div><div className="event-card-body"><div className="event-date"><CalendarDays size={14}/>{new Date(item.starts_at).toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'})}</div><h3><a href={'#/events/view/'+item.id}>{item.title}</a></h3><p>{item.summary}</p><a className="event-detail-link" href={'#/events/view/'+item.id}>View event details →</a><div className="event-card-meta"><span><MapPin size={14}/>{item.venue}</span><b>{item.entry_mode==='free'?'Free entry':'Paid tickets'}</b></div>{item.entry_mode==='paid'&&<button className="events-submit event-buy-button" type="button" onClick={()=>openCheckout(item)}>Get tickets <Ticket size={15}/></button>}</div></article>)}</div>:<div className="events-empty"><CalendarDays size={30}/><h3>No events found</h3><p>Try another search or be the first to create an event.</p><button onClick={()=>user?setShowCreate(true):setError('Sign in to create an event.')}>Create an event</button></div>}
      </section>
    </main>
    <footer className="events-footer">© {new Date().getFullYear()} Chuka Comrades · Events, clubs and campus life.</footer>
    {(checkoutEvent||paymentReference||activationReference||showTicketLookup)&&<div className="events-modal-backdrop"><section className="events-modal"><button className="events-modal-close" onClick={()=>{setCheckoutEvent(null);setPaymentReference('');setActivationReference('');setShowTicketLookup(false);setIssuedTickets([]);if(window.location.search.includes('reference=')||window.location.search.includes('activation_reference=')){history.replaceState(null,'',window.location.pathname+window.location.hash)}}} aria-label="Close">×</button><span className="events-kicker">{activationReference?'EVENT ACTIVATION':(paymentReference||showTicketLookup)?'YOUR TICKETS':'GUEST CHECKOUT'}</span><h2>{activationReference?'Activate your event':(paymentReference||showTicketLookup)?'Retrieve your tickets':checkoutEvent?.title}</h2>{activationReference?<><p>Complete the KSh 200 activation payment to publish your non-ticketed event.</p>{paymentBusy&&<p>Verifying your Paystack payment…</p>}{activationComplete&&<p className="events-notice">Payment confirmed. Your event is now public.</p>}{paymentError&&<p className="events-error" role="alert">{paymentError}</p>}{!activationComplete&&!paymentBusy&&<button className="events-submit" onClick={()=>void verifyActivation(activationReference)}>Check payment again</button>}</>:(paymentReference||showTicketLookup)?<><p>Enter the order reference shown on your Paystack checkout/receipt and the same email address used for the purchase. No account or Google sign-in is required.</p><form onSubmit={retrieveTickets}><label>Order reference<input required value={paymentReference} onChange={e=>setPaymentReference(e.target.value.trim())} placeholder="evt-..."/></label><label>Purchase email<input type="email" required value={buyer.email} onChange={e=>setBuyer({...buyer,email:e.target.value})} placeholder="you@example.com"/></label>{paymentError&&<p className="events-error" role="alert">{paymentError}</p>}<button className="events-submit" disabled={paymentBusy}>{paymentBusy?'Checking payment…':'Verify payment & get tickets'}</button></form>{issuedTickets.length>0&&<div className="guest-ticket-results"><h3>Your tickets</h3>{issuedTickets.map(ticket=><div className="guest-ticket" key={ticket.ticket_code}><b>{ticket.ticket_code}</b><span>{ticket.attendee_name}</span><small>Present this QR code at the event gate. Keep it private.</small><TicketQr value={ticket.qr_payload}/></div>)}</div>}</>:<><p>Buy securely with Paystack. You do not need to create an account.</p><form onSubmit={startCheckout}><label>Ticket type<select required value={ticketTypeId} onChange={e=>setTicketTypeId(e.target.value)}>{(checkoutEvent?.event_ticket_types||[]).map(type=><option key={type.id} value={type.id}>{type.name} — KSh {Number(type.price_kes).toLocaleString()}{type.quantity!==null?' ('+type.quantity+' total)':''}</option>)}</select></label><label>Quantity<input type="number" min="1" max="10" required value={ticketQuantity} onChange={e=>setTicketQuantity(Math.max(1,Math.min(10,Number(e.target.value)||1)))}/></label><label>Your full name<input required minLength={2} value={buyer.name} onChange={e=>setBuyer({...buyer,name:e.target.value})}/></label><label>Email address<input type="email" required value={buyer.email} onChange={e=>setBuyer({...buyer,email:e.target.value})} placeholder="For payment confirmation and ticket retrieval"/></label><label>Phone number<input type="tel" required minLength={9} value={buyer.phone} onChange={e=>setBuyer({...buyer,phone:e.target.value})} placeholder="+254 7xx xxx xxx"/></label>{paymentError&&<p className="events-error" role="alert">{paymentError}</p>}<div className="events-modal-policy"><b>Payment split</b><span>5% platform commission on each successful ticket sale. The organiser receives 95%; the organiser bears Paystack processing fees.</span></div><button className="events-submit" disabled={paymentBusy||!ticketTypeId}>{paymentBusy?'Connecting to Paystack…':'Continue to Paystack'}</button></form></>}</section></div>}
    {showCreate&&<div className="events-modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowCreate(false)}}><section className="events-modal"><button className="events-modal-close" onClick={()=>setShowCreate(false)} aria-label="Close">×</button><span className="events-kicker">EVENT ORGANISER</span><h2>Create an event</h2><p>Anyone can organise an event. Complete the details and it will be published according to its entry type.</p><form onSubmit={createEvent}>
      <label>Event name<input required minLength={3} maxLength={140} value={form.title} onChange={e=>setForm({...form,title:e.target.value})}/></label>
      <label>Short description<input maxLength={300} value={form.summary} onChange={e=>setForm({...form,summary:e.target.value})}/></label>
      <div className="events-form-row"><label>Category<select value={form.category} onChange={e=>setForm({...form,category:e.target.value})}>{categories.slice(1).map(c=><option key={c}>{c}</option>)}</select></label><label>Venue<input required value={form.venue} onChange={e=>setForm({...form,venue:e.target.value})}/></label></div>
      <div className="events-form-row"><label>Starts<input type="datetime-local" required value={form.starts_at} onChange={e=>setForm({...form,starts_at:e.target.value})}/></label><label>Ends (optional)<input type="datetime-local" value={form.ends_at} onChange={e=>setForm({...form,ends_at:e.target.value})}/></label></div>
      <label>Event details<textarea rows={4} value={form.description} onChange={e=>setForm({...form,description:e.target.value})}/></label>
      <label>Entry type<select value={form.entry_mode} onChange={e=>setForm({...form,entry_mode:e.target.value as 'free'|'paid'})}><option value="free">Free / non-ticketed — KSh 200 activation</option><option value="paid">Paid tickets — 5% commission</option></select></label>
      {form.entry_mode==='paid'&&<div className="events-form-row"><label>Ticket name<input value={form.ticket_name} onChange={e=>setForm({...form,ticket_name:e.target.value})}/></label><label>Ticket price (KSh)<input type="number" min="1" step="1" required value={form.ticket_price} onChange={e=>setForm({...form,ticket_price:e.target.value})}/></label></div>}
      {form.entry_mode==='paid'&&<label>Ticket quantity (optional)<input type="number" min="1" value={form.ticket_quantity} onChange={e=>setForm({...form,ticket_quantity:e.target.value})}/></label>}
      <div className="events-modal-policy"><b>Payment rules</b><span>Free event: KSh 200 activation. Paid event: 5% per successful ticket sale; no activation fee. Organiser bears Paystack processing fees.</span></div>
      <button className="events-submit" disabled={saving}>{saving?'Saving event…':'Create event'}</button>
    </form></section></div>}
  </div>
}
