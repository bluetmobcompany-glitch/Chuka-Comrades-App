import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import { supabase } from '../lib/supabase';
import { LayoutDashboard, Building2, DoorOpen, MessageSquare, Wallet, Plus, MapPin, BedDouble, Eye, EyeOff, Pencil, Trash2, RefreshCw, LogOut, CheckCircle2 } from 'lucide-react';
import './LandlordDashboard.css';

type Hostel = { id:string; name:string; area:string; address:string|null; nearby_landmark:string|null; google_maps_url:string|null; description:string; house_rules:string; included_in_rent:string; house_rules_document_url:string|null; utilities_included:string[]; listing_status:'published'|'hidden'; created_at:string };
type Room = { id:string; hostel_id:string; room_number:string; room_type:string; rent_kes:number; rent_period:'monthly'|'semester'; deposit_kes:number; sharing_capacity:number; availability_status:'available'|'occupied'|'unavailable'; provided_items:string[] };
type Request = { id:string; hostel_id:string|null; student_name:string; student_phone:string; request_type:string; message:string; status:string; created_at:string };
type Page = 'overview'|'properties'|'rooms'|'requests'|'payments';
const areas=['Mungoni','Marine','Slaughter','Ndagani','Lowlands','Juveras','Chuka Town','Custom'];
const types=['Single room','Two bed room','Bedsitter','One bedroom'];
const blankRoom=()=>({room_number:'',room_type:'Bedsitter',rent_kes:'',rent_period:'monthly',deposit_kes:'',sharing_capacity:'1',availability_status:'available',provided_items:[] as string[]});
export default function LandlordDashboard({user,onSignOut}:{user:User;onSignOut:()=>void}) {
 const [page,setPage]=useState<Page>('overview'); const [hostels,setHostels]=useState<Hostel[]>([]); const [rooms,setRooms]=useState<Room[]>([]); const [requests,setRequests]=useState<Request[]>([]);
 const [loading,setLoading]=useState(true); const [saving,setSaving]=useState(false); const [error,setError]=useState(''); const [notice,setNotice]=useState('');
 const [showForm,setShowForm]=useState(false); const [editing,setEditing]=useState<Hostel|null>(null); const [selectedHostel,setSelectedHostel]=useState('');
 const [name,setName]=useState(''); const [area,setArea]=useState('Marine'); const [landmark,setLandmark]=useState(''); const [maps,setMaps]=useState(''); const [locationStatus,setLocationStatus]=useState(''); const [description,setDescription]=useState(''); const [rules,setRules]=useState(''); const [rulesFile,setRulesFile]=useState<File|null>(null); const [includedInRent,setIncludedInRent]=useState(''); const [roomDrafts,setRoomDrafts]=useState([blankRoom()]);
 const [payment,setPayment]=useState<any>({mpesa_enabled:false,mpesa_method:'phone',mpesa_phone_number:'',mpesa_till_number:'',mpesa_paybill_number:'',mpesa_account_number:'',mpesa_account_name:'',bank_enabled:false,bank_name:'',bank_account_name:'',bank_account_number:'',cash_enabled:false});
 const [requestFilter,setRequestFilter]=useState('all');
 const load=useCallback(async()=>{
  if(!supabase){setError('The property service is not configured.');setLoading(false);return;}
  setLoading(true);setError('');
  const [h,r,q,p]=await Promise.all([
   supabase.from('hostel_listings').select('*').eq('landlord_user_id',user.uid).order('created_at',{ascending:false}),
   supabase.from('hostel_rooms').select('*').order('room_number'),
   supabase.from('hostel_student_requests').select('*').eq('landlord_user_id',user.uid).order('created_at',{ascending:false}).limit(100),
   supabase.from('landlord_payment_instructions').select('*').eq('landlord_user_id',user.uid).maybeSingle()
  ]);
  if(h.error||r.error||q.error){setError(h.error?.message||r.error?.message||q.error?.message||'Could not load dashboard data.');}
  setHostels((h.data||[]) as Hostel[]); setRooms(((r.data||[]) as Room[]).filter(x=>(h.data||[]).some(y=>y.id===x.hostel_id)));
  setRequests((q.data||[]) as Request[]); if(p.data)setPayment((v:any)=>({...v,...p.data})); setLoading(false);
 },[user.uid]);
 useEffect(()=>{void load()},[load]);
 useEffect(()=>{
  if(!supabase)return;
  const searchParams=new URLSearchParams(window.location.search);
  const hashQuery=window.location.hash.includes('?')?window.location.hash.split('?').slice(1).join('?'):'';
  const hashParams=new URLSearchParams(hashQuery);
  const reference=searchParams.get('reference')||hashParams.get('reference');
  const returning=searchParams.get('hostel_payment')==='1'||hashParams.get('hostel_payment')==='1';
  if(!reference||!returning)return;
  let active=true;
  setSaving(true);setError('');setNotice('Confirming your Paystack payment…');
  void supabase.functions.invoke('hostel-paystack',{body:{action:'verify',reference}}).then(async({data,error})=>{
   if(!active)return;
   if(error||!data?.success){setNotice('');setError(data?.error||error?.message||'Payment has not been confirmed. You can retry publishing from My hostels.');}
   else{setError('');setNotice('Payment confirmed. Your hostel is now published.');await load();}
   setSaving(false);
  }).catch(err=>{if(active){setSaving(false);setNotice('');setError(err instanceof Error?err.message:'Could not confirm payment.')}})
   .finally(()=>{const cleanHash=window.location.hash.split('?')[0];window.history.replaceState({},document.title,window.location.pathname+cleanHash)});
  return()=>{active=false};
 },[load]);
 const available=rooms.filter(r=>r.availability_status==='available').length; const occupied=rooms.filter(r=>r.availability_status==='occupied').length; const roomFeeCount=roomDrafts.filter(r=>r.room_number.trim()&&Number(r.rent_kes)>0).length;
 const openRequests=requests.filter(r=>r.status==='open'||r.status==='in_progress').length;
 const money=(n:number)=>new Intl.NumberFormat('en-KE',{style:'currency',currency:'KES',maximumFractionDigits:0}).format(n);
 const openNew=()=>{setEditing(null);setName('');setArea('Marine');setLandmark('');setMaps('');setLocationStatus('');setDescription('');setRules('');setRulesFile(null);setIncludedInRent('');setRoomDrafts([blankRoom()]);setError('');setShowForm(true)};
 const openEdit=(h:Hostel)=>{setEditing(h);setName(h.name);setArea(h.area||'');setLandmark(h.nearby_landmark||'');setMaps(h.google_maps_url||'');setLocationStatus(h.google_maps_url?'Saved property location':'');setDescription(h.description||'');setRules(h.house_rules||'');setRulesFile(null);setIncludedInRent(h.included_in_rent||'');setRoomDrafts([blankRoom()]);setError('');setShowForm(true)};
 const captureLiveLocation=()=>{if(!navigator.geolocation){setError('Live location is not supported by this browser.');return;}setLocationStatus('Requesting your location…');setError('');navigator.geolocation.getCurrentPosition(position=>{const {latitude,longitude}=position.coords;setMaps('https://www.google.com/maps?q='+latitude+','+longitude);setLocationStatus('Live location captured successfully.');},geoError=>{setLocationStatus('');setError(geoError.code===1?'Location permission was denied. Allow location access in your browser and try again.':geoError.code===2?'Your location could not be determined. Try again in an area with better GPS signal.':'Location request timed out. Please try again.');},{enableHighAccuracy:true,timeout:15000,maximumAge:0})};
 const submitListing=async(e:FormEvent)=>{
  e.preventDefault();if(!supabase)return;setSaving(true);setError('');setNotice('');
  let uploadedPath:string|undefined;
  let uploadedPublicUrl:string|undefined;
  let listingSaved=false;
  try{
   const id=editing?.id||crypto.randomUUID();
   const validRooms=roomDrafts.filter(r=>r.room_number.trim()&&Number(r.rent_kes)>0);
   if(!editing&&!validRooms.length)throw new Error('Add at least one room with a room number and rent.');
   if(rulesFile){
    const allowed=['application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document'];
    if(!allowed.includes(rulesFile.type))throw new Error('Upload a PDF, DOC or DOCX document.');
    if(rulesFile.size>10*1024*1024)throw new Error('House rules document must be 10 MB or smaller.');
    const safeName=rulesFile.name.replace(/[^a-zA-Z0-9._-]/g,'-');
    uploadedPath=user.uid+'/'+id+'/house-rules-'+Date.now()+'-'+safeName;
    const uploadForm = new FormData();
    uploadForm.append('listing_id', id);
    uploadForm.append('file', rulesFile, rulesFile.name);
    const {data:uploadData,error:uploadError}=await supabase.functions.invoke('hostel-house-rules-upload',{body:uploadForm});
    if(uploadError)throw new Error(uploadData?.error||uploadError.message||'Could not upload the house rules document.');
    if(!uploadData?.success||!uploadData?.path||!uploadData?.public_url)throw new Error(uploadData?.error||'House rules upload did not complete.');
    uploadedPath=uploadData.path;
    uploadedPublicUrl=uploadData.public_url;
   }
   const documentUrl=uploadedPath?uploadedPublicUrl||null:editing?.house_rules_document_url||null;
   const finalArea=area.trim();if(!finalArea)throw new Error('Enter or select the hostel area.');
   const payload={id,name:name.trim(),area:finalArea,address:null,nearby_landmark:landmark.trim()||null,google_maps_url:maps.trim()||null,description:description.trim(),house_rules:rules.trim(),included_in_rent:includedInRent.trim(),house_rules_document_url:documentUrl,listing_status:editing?.listing_status||'hidden'};
   if(editing){
    const {error}=await supabase.from('hostel_listings').update(payload).eq('id',editing.id).eq('landlord_user_id',user.uid);
    if(error)throw error;
    setShowForm(false);setNotice('Property details updated.');await load();
   } else {
    const {error}=await supabase.from('hostel_listings').insert({...payload,landlord_user_id:user.uid});
    if(error)throw error;
    listingSaved=true;
    const rows=validRooms.map(r=>({hostel_id:id,room_number:r.room_number.trim(),room_type:r.room_type,rent_kes:Number(r.rent_kes),rent_period:r.rent_period,deposit_kes:Number(r.deposit_kes)||0,sharing_capacity:Number(r.sharing_capacity)||1,availability_status:r.availability_status,provided_items:r.provided_items}));
    const {error:roomError}=await supabase.from('hostel_rooms').insert(rows);
    if(roomError)throw roomError;
    const {data:checkout,error:checkoutError}=await supabase.functions.invoke('hostel-paystack',{body:{action:'initialize',hostel_id:id}});
    if(checkoutError)throw new Error(checkoutError.message||'Could not start Paystack checkout.');
    if(!checkout?.success)throw new Error(checkout?.error||'Could not start Paystack checkout.');
    if(checkout.published){
     setShowForm(false);setNotice('Payment already completed for these rooms. Your hostel is now published.');await load();
    } else {
     window.location.assign(checkout.authorization_url);
     return;
    }
   }
  }catch(x){
   if(uploadedPath&&!listingSaved&&supabase)await supabase.functions.invoke('hostel-house-rules-upload',{body:{action:'delete',path:uploadedPath}});
   setError(x instanceof Error?x.message:'Could not save this property.');
  }finally{setSaving(false)}
 };
 const toggleListing=async(h:Hostel)=>{
  if(!supabase)return;
  if(h.listing_status==='hidden'){
   setSaving(true);setError('');setNotice('');
   const {data,error}=await supabase.functions.invoke('hostel-paystack',{body:{action:'initialize',hostel_id:h.id}});
   setSaving(false);
   if(error||!data?.success){setError(data?.error||error?.message||'Could not start hostel publishing payment.');return;}
   if(data.published){setNotice('Hostel published. Its room listing fee has already been paid.');await load();return;}
   window.location.assign(data.authorization_url);return;
  }
  const {error}=await supabase.from('hostel_listings').update({listing_status:'hidden'}).eq('id',h.id).eq('landlord_user_id',user.uid);
  if(error)setError(error.message);else{setNotice('Property hidden from students.');await load()}
 };
 const deleteListing=async(h:Hostel)=>{if(!supabase||!window.confirm('Delete '+h.name+' and its room records?'))return;const {error}=await supabase.from('hostel_listings').delete().eq('id',h.id).eq('landlord_user_id',user.uid);if(error)setError(error.message);else{setNotice('Property deleted.');await load()}};
 const updateRoom=async(id:string,field:string,value:string)=>{if(!supabase)return;const {error}=await supabase.from('hostel_rooms').update({[field]:value}).eq('id',id);if(error)setError(error.message);else await load()};
 const savePayment=async(e:FormEvent)=>{e.preventDefault();if(!supabase)return;setSaving(true);setError('');const {error}=await supabase.from('landlord_payment_instructions').upsert({...payment,landlord_user_id:user.uid,updated_at:new Date().toISOString()},{onConflict:'landlord_user_id'});if(error)setError(error.message);else setNotice('Payment instructions saved.');setSaving(false)};
 const updateRequest=async(id:string,status:string)=>{if(!supabase)return;const {error}=await supabase.from('hostel_student_requests').update({status,updated_at:new Date().toISOString()}).eq('id',id);if(error)setError(error.message);else await load()};
 const nav=[['overview','Overview',LayoutDashboard],['properties','My hostels',Building2],['rooms','Rooms',DoorOpen],['requests','Student requests',MessageSquare],['payments','Payment details',Wallet]] as const;
 const filteredRequests=useMemo(()=>requests.filter(r=>requestFilter==='all'||r.status===requestFilter),[requests,requestFilter]);
 return <div className="ld-shell"><aside className="ld-sidebar"><a className="ld-brand" href={import.meta.env.BASE_URL}><img src={import.meta.env.BASE_URL+'hostel-logo.svg'} /><span><b>Chuka House</b><small>LANDLORD PORTAL</small></span></a><div className="ld-account"><div className="ld-avatar">{(user.displayName||user.email||'L').slice(0,1).toUpperCase()}</div><div><b>{user.displayName||'Landlord'}</b><small>Verified landlord</small></div><CheckCircle2 size={17}/></div><nav>{nav.map(([id,label,Icon])=><button key={id} className={page===id?'active':''} onClick={()=>{setPage(id);setError('');setNotice('')}}><Icon size={18}/>{label}{id==='requests'&&openRequests>0&&<i>{openRequests}</i>}</button>)}</nav><button className="ld-signout" onClick={onSignOut}><LogOut size={17}/> Sign out</button></aside>
 <main className="ld-main"><header className="ld-top"><div><span>CHUKA HOUSE CONNECT</span><h1>{nav.find(n=>n[0]===page)?.[1]}</h1></div><button className="ld-refresh" onClick={()=>void load()}><RefreshCw size={16}/> Refresh</button></header>
 {error&&<div className="ld-alert error">{error}</div>}{notice&&<div className="ld-alert success">{notice}</div>}
 {loading?<div className="ld-loading">Loading your property workspace…</div>:<>
 {page==='overview'&&<><section className="ld-welcome"><div><span className="ld-kicker">YOUR LANDLORD WORKSPACE</span><h2>Welcome back, {(user.displayName||'Landlord').split(' ')[0]}.</h2><p>Manage your hostels, rooms and student enquiries from one place.</p><button onClick={openNew}><Plus size={17}/> Add a hostel</button></div><div className="ld-welcome-art"><Building2 size={82}/></div></section><section className="ld-stats"><article><span>Properties</span><b>{hostels.length}</b><small>All your hostels</small></article><article><span>Available rooms</span><b>{available}</b><small>Ready for students</small></article><article><span>Occupied rooms</span><b>{occupied}</b><small>Currently occupied</small></article><article><span>Open requests</span><b>{openRequests}</b><small>Need your attention</small></article></section><section className="ld-panel"><div className="ld-panel-head"><div><h3>Your properties</h3><p>Publish hostels after paying KSh 200 for each room you add.</p></div><button className="ld-outline" onClick={()=>setPage('properties')}>View all</button></div><PropertyCards hostels={hostels} rooms={rooms} onEdit={openEdit} onToggle={toggleListing} onDelete={deleteListing}/></section></>}
 {page==='properties'&&<section className="ld-panel"><div className="ld-panel-head"><div><h3>Manage your hostels</h3><p>Add multiple properties and update their public details at any time.</p></div><button onClick={openNew}><Plus size={16}/> Add hostel</button></div><PropertyCards hostels={hostels} rooms={rooms} onEdit={openEdit} onToggle={toggleListing} onDelete={deleteListing}/></section>}
 {page==='rooms'&&<section className="ld-panel"><div className="ld-panel-head"><div><h3>Room directory</h3><p>Update room availability and keep rent details current.</p></div><select value={selectedHostel} onChange={e=>setSelectedHostel(e.target.value)}><option value="">All hostels</option>{hostels.map(h=><option key={h.id} value={h.id}>{h.name}</option>)}</select></div><div className="ld-table-wrap"><table><thead><tr><th>Room</th><th>Property</th><th>Type</th><th>Rent</th><th>Availability</th></tr></thead><tbody>{rooms.filter(r=>!selectedHostel||r.hostel_id===selectedHostel).map(r=><tr key={r.id}><td><b>{r.room_number}</b></td><td>{hostels.find(h=>h.id===r.hostel_id)?.name||'—'}</td><td>{r.room_type}</td><td>{money(r.rent_kes)} / {r.rent_period==='monthly'?'month':'semester'}</td><td><select value={r.availability_status} onChange={e=>void updateRoom(r.id,'availability_status',e.target.value)}><option value="available">Available</option><option value="occupied">Occupied</option><option value="unavailable">Unavailable</option></select></td></tr>)}</tbody></table>{rooms.length===0&&<Empty title="No rooms added yet" detail="Add a hostel with its first set of rooms to get started."/ >}</div></section>}
 {page==='requests'&&<section className="ld-panel"><div className="ld-panel-head"><div><h3>Student requests</h3><p>Enquiries and requests connected to your properties.</p></div><select value={requestFilter} onChange={e=>setRequestFilter(e.target.value)}><option value="all">All requests</option><option value="open">Open</option><option value="in_progress">In progress</option><option value="resolved">Resolved</option><option value="closed">Closed</option></select></div>{filteredRequests.length?<div className="ld-request-list">{filteredRequests.map(r=><article key={r.id}><div><b>{r.student_name}</b><small>{r.request_type.replace('_',' ')} · {r.student_phone} · {new Date(r.created_at).toLocaleString()}</small><p>{r.message}</p></div><div className="ld-request-actions"><span>{r.status.replace('_',' ')}</span><select value={r.status} onChange={e=>void updateRequest(r.id,e.target.value)}><option value="open">Open</option><option value="in_progress">In progress</option><option value="resolved">Resolved</option><option value="closed">Closed</option></select><a href={'https://wa.me/'+r.student_phone.replace(/\D/g,'')+'?text='+encodeURIComponent('Hello '+r.student_name+', regarding your hostel enquiry.')} target="_blank" rel="noreferrer">WhatsApp</a></div></article>)}</div>:<Empty title="No student requests yet" detail="New enquiries about your properties will appear here."/>}</section>}
 {page==='payments'&&<section className="ld-panel"><div className="ld-panel-head"><div><h3>Rent & deposit payment details</h3><p>Students can use these instructions to pay you directly. Chuka Comrades does not collect rent on your behalf.</p></div></div><form className="ld-payment-form" onSubmit={savePayment}><label className="ld-check"><input type="checkbox" checked={payment.mpesa_enabled} onChange={e=>setPayment((p:any)=>({...p,mpesa_enabled:e.target.checked}))}/> Accept M-Pesa</label>{payment.mpesa_enabled&&<><label>Payment method<select value={payment.mpesa_method||'phone'} onChange={e=>setPayment((p:any)=>({...p,mpesa_method:e.target.value}))}><option value="phone">M-Pesa phone number</option><option value="till">Buy Goods Till</option><option value="paybill">Paybill</option></select></label>{payment.mpesa_method==='phone'?<label>Phone number<input value={payment.mpesa_phone_number||''} onChange={e=>setPayment((p:any)=>({...p,mpesa_phone_number:e.target.value}))} placeholder="2547XXXXXXXX"/></label>:payment.mpesa_method==='till'?<label>Till number<input value={payment.mpesa_till_number||''} onChange={e=>setPayment((p:any)=>({...p,mpesa_till_number:e.target.value}))}/></label>:<div className="ld-form-grid"><label>Paybill number<input value={payment.mpesa_paybill_number||''} onChange={e=>setPayment((p:any)=>({...p,mpesa_paybill_number:e.target.value}))}/></label><label>Account number<input value={payment.mpesa_account_number||''} onChange={e=>setPayment((p:any)=>({...p,mpesa_account_number:e.target.value}))}/></label></div>}<label>Account name<input value={payment.mpesa_account_name||''} onChange={e=>setPayment((p:any)=>({...p,mpesa_account_name:e.target.value}))}/></label></>}<label className="ld-check"><input type="checkbox" checked={payment.bank_enabled} onChange={e=>setPayment((p:any)=>({...p,bank_enabled:e.target.checked}))}/> Accept bank transfer</label>{payment.bank_enabled&&<div className="ld-form-grid"><label>Bank name<input value={payment.bank_name||''} onChange={e=>setPayment((p:any)=>({...p,bank_name:e.target.value}))}/></label><label>Account name<input value={payment.bank_account_name||''} onChange={e=>setPayment((p:any)=>({...p,bank_account_name:e.target.value}))}/></label><label>Account number<input value={payment.bank_account_number||''} onChange={e=>setPayment((p:any)=>({...p,bank_account_number:e.target.value}))}/></label></div>}<label className="ld-check"><input type="checkbox" checked={payment.cash_enabled} onChange={e=>setPayment((p:any)=>({...p,cash_enabled:e.target.checked}))}/> Accept cash in person</label><button disabled={saving}>{saving?'Saving…':'Save payment instructions'}</button></form></section>}
 </>}
 </main>
 {showForm&&<div className="ld-modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowForm(false)}}><form className="ld-modal" onSubmit={submitListing}><div className="ld-modal-head"><div><span className="ld-kicker">PROPERTY DETAILS</span><h2>{editing?'Edit hostel':'Add a new hostel'}</h2><p>Your hostel goes live after the room listing fee is paid.</p></div><button type="button" onClick={()=>setShowForm(false)}>×</button></div><div className="ld-form-grid"><label>Hostel / property name<input required minLength={3} maxLength={120} value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. Green View Hostels"/></label><label>Area<input list="ld-area-suggestions" required value={area} onChange={e=>setArea(e.target.value)} placeholder="Start typing an area…"/><datalist id="ld-area-suggestions">{areas.filter(a=>a!=='Custom').map(a=><option key={a} value={a}/>)}<option value="Chuka Town"/><option value="Near Chuka University"/><option value="Along Chuka–Meru Road"/><option value="Along Chuka–Embu Road"/><option value="Kairuni"/><option value="Karingani"/><option value="Kathwana"/></datalist><small>Type any area name. Matching suggestions will appear below; you can also enter a new area.</small></label><label>Nearby landmark<input value={landmark} onChange={e=>setLandmark(e.target.value)} placeholder="Near campus gate…"/></label><div className="ld-wide ld-location-field"><span className="ld-field-title">Google Maps location</span><p>Use your phone or computer location to pin the hostel entrance or building.</p><button type="button" className="ld-location-button" onClick={captureLiveLocation}><MapPin size={16}/> Get live location</button>{locationStatus&&<small>{locationStatus}</small>}{maps&&<a href={maps} target="_blank" rel="noreferrer">View captured location on Google Maps</a>}</div><label className="ld-wide">Description<textarea value={description} onChange={e=>setDescription(e.target.value)} rows={3} placeholder="Describe the property and its facilities"/></label><label className="ld-wide">House rules<textarea value={rules} onChange={e=>setRules(e.target.value)} rows={3} placeholder="Write the hostel rules here…"/></label><div className="ld-wide ld-document-field"><label>House rules document (optional)<input type="file" accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={e=>setRulesFile(e.target.files?.[0]||null)}/></label><small>PDF, DOC or DOCX · Maximum 10 MB</small>{rulesFile&&<span>Selected: {rulesFile.name}</span>}{editing?.house_rules_document_url&&!rulesFile&&<a href={editing.house_rules_document_url} target="_blank" rel="noreferrer">View currently uploaded document</a>}</div><label className="ld-wide">What is provided and included in the rent?<textarea value={includedInRent} onChange={e=>setIncludedInRent(e.target.value)} rows={3} placeholder="Write what the rent covers, e.g. water, Wi-Fi, electricity, garbage collection, bed, mattress…"/></label></div>{!editing&&<div className="ld-room-drafts"><div className="ld-panel-head"><div><h3>Rooms to list</h3><p>KSh 200 per room. Your total is calculated before Paystack checkout.</p><strong className="ld-room-fee-total">{roomFeeCount} rooms × KSh 200 = KSh {roomFeeCount*200}</strong></div><button type="button" className="ld-outline" onClick={()=>setRoomDrafts(v=>[...v,blankRoom()])}><Plus size={15}/> Add room</button></div>{roomDrafts.map((r,i)=><div className="ld-room-draft" key={i}><label>Room number<input required value={r.room_number} onChange={e=>setRoomDrafts(v=>v.map((x,j)=>j===i?{...x,room_number:e.target.value}:x))} placeholder="A01"/></label><label>Room type<select value={r.room_type} onChange={e=>setRoomDrafts(v=>v.map((x,j)=>j===i?{...x,room_type:e.target.value}:x))}>{types.map(t=><option key={t}>{t}</option>)}</select></label><label>Rent (KES)<input type="number" min="1" required value={r.rent_kes} onChange={e=>setRoomDrafts(v=>v.map((x,j)=>j===i?{...x,rent_kes:e.target.value}:x))}/></label><label>Period<select value={r.rent_period} onChange={e=>setRoomDrafts(v=>v.map((x,j)=>j===i?{...x,rent_period:e.target.value}:x))}><option value="monthly">Monthly</option><option value="semester">Per semester</option></select></label><label>Deposit (KES)<input type="number" min="0" value={r.deposit_kes} onChange={e=>setRoomDrafts(v=>v.map((x,j)=>j===i?{...x,deposit_kes:e.target.value}:x))}/></label><label>Capacity<input type="number" min="1" max="10" value={r.sharing_capacity} onChange={e=>setRoomDrafts(v=>v.map((x,j)=>j===i?{...x,sharing_capacity:e.target.value}:x))}/></label>{roomDrafts.length>1&&<button type="button" className="ld-remove-room" onClick={()=>setRoomDrafts(v=>v.filter((_,j)=>j!==i))}>Remove room</button>}</div>)}</div>}<div className="ld-modal-actions"><button type="button" className="ld-outline" onClick={()=>setShowForm(false)}>Cancel</button><button disabled={saving}>{saving?'Processing…':editing?'Save changes':'Continue to payment'}</button></div>{error&&<div className="ld-alert error">{error}</div>}</form></div>}
 </div>
}
function PropertyCards({hostels,rooms,onEdit,onToggle,onDelete}:{hostels:Hostel[];rooms:Room[];onEdit:(h:Hostel)=>void;onToggle:(h:Hostel)=>void;onDelete:(h:Hostel)=>void}){
 if(!hostels.length)return <Empty title="Your hostel portfolio starts here" detail="Create your first property and add rooms for Chuka students."/>
 return <div className="ld-property-grid">{hostels.map(h=>{const own=rooms.filter(r=>r.hostel_id===h.id);return <article className="ld-property" key={h.id}><div className="ld-property-cover"><Building2 size={35}/><span className={h.listing_status}>{h.listing_status}</span></div><div className="ld-property-body"><h4>{h.name}</h4><p><MapPin size={14}/>{h.area}{h.nearby_landmark?' · '+h.nearby_landmark:''}</p><div className="ld-property-meta"><span><BedDouble size={15}/>{own.length} rooms</span><span>{own.filter(r=>r.availability_status==='available').length} available</span></div><div className="ld-property-actions"><button onClick={()=>onEdit(h)}><Pencil size={14}/> Edit</button><button onClick={()=>onToggle(h)}>{h.listing_status==='published'?<EyeOff size={14}/>:<Eye size={14}/>} {h.listing_status==='published'?'Hide':'Publish'}</button><button className="danger" onClick={()=>onDelete(h)}><Trash2 size={14}/></button></div></div></article>})}</div>
}
function Empty({title,detail}:{title:string;detail:string}){return <div className="ld-empty"><Building2 size={30}/><b>{title}</b><p>{detail}</p></div>}
