import { useEffect, useState, type ReactNode } from 'react'
import { supabase } from '../lib/supabase'
import { auth } from '../lib/firebase'
import { BookOpen, CheckCircle2, Clock3, LockKeyhole } from 'lucide-react'
import './ChukaHubAccess.css'

type Access = { access:boolean; trial:boolean; ends_at?:string|null; paid_until?:string|null }
export default function ChukaHubAccess({children}:{children:ReactNode}) {
 const [opened,setOpened]=useState(false),[loading,setLoading]=useState(false),[access,setAccess]=useState<Access|null>(null),[error,setError]=useState(''),[message,setMessage]=useState('')
 const [busy,setBusy]=useState(false)
 async function call(action:string,extra:Record<string,string>={}) {
  if(!supabase||!auth?.currentUser)throw new Error('Please sign in to open Chuka Hub.')
  const token=await auth.currentUser.getIdToken()
  const {data,error}=await supabase.functions.invoke('chuka-hub-payments',{body:{action,...extra},headers:{Authorization:`Bearer ${token}`}})
  if(error)throw new Error(data?.error||error.message)
  if(data?.error)throw new Error(data.error)
  return data
 }
 async function refresh(action='start_trial',extra:Record<string,string>={}) {
  setLoading(true);setError('')
  try{const data=await call(action,extra);if(data.access!==undefined)setAccess(data);return data}
  catch(e){setError(e instanceof Error?e.message:'Could not check Hub access.');return null}
  finally{setLoading(false)}
 }
 useEffect(()=>{
  const params=new URLSearchParams(window.location.search)
  const hashQuery=window.location.hash.split('?')[1]||''
  const reference=params.get('reference')||new URLSearchParams(hashQuery).get('reference')
  if(reference?.startsWith('chuka-hub-')){
   setOpened(true);setBusy(true)
   void call('verify',{reference}).then(data=>{setAccess({access:true,trial:false,paid_until:data.paid_until});setMessage('Payment confirmed. Chuka Hub is now unlocked.');window.history.replaceState({},'',window.location.pathname+'#/dashboard')}).catch(e=>setError(e instanceof Error?e.message:'Payment verification failed.')).finally(()=>setBusy(false))
  }
 },[])
 async function openHub(){
  setOpened(true);await refresh('start_trial')
 }
 async function pay(){
  setBusy(true);setError('')
  try{const data=await call('initialize');if(data.authorization_url)window.location.assign(data.authorization_url);else throw new Error('Could not start Paystack checkout.')}
  catch(e){setError(e instanceof Error?e.message:'Could not start payment.');setBusy(false)}
 }
 const active=Boolean(access?.access)
 const expiry=access?.ends_at||access?.paid_until
 return <section className="hub-access-shell">
 {!opened?<div className="hub-entry-card"><span className="hub-entry-icon"><BookOpen size={24}/></span><div><small>CHUKA HUB</small><h2>Your student support centre</h2><p>Academic tools, class resources and student support in one place.</p></div><button type="button" onClick={()=>void openHub()} disabled={loading}>{loading?'Opening…':'Open Chuka Hub'}</button></div>
 :loading&&!access?<div className="hub-access-card"><p>Checking your Chuka Hub access…</p></div>
 :active?<>{message&&<p className="hub-access-success" role="status"><CheckCircle2 size={16}/>{message}</p>}{access?.trial&&<div className="hub-trial-note"><Clock3 size={16}/> Your 7-day free trial is active{expiry? ` until ${new Date(expiry).toLocaleDateString()}`:''}.</div>}{children}</>
 :<div className="hub-access-card"><span className="hub-entry-icon"><LockKeyhole size={24}/></span><small>CHUKA HUB ACCESS</small><h2>Your free trial has ended</h2><p>Unlock the student-support features for <strong>KSh 100 per semester</strong>. Your subscription lasts 120 days.</p><button type="button" onClick={()=>void pay()} disabled={busy}>{busy?'Preparing payment…':'Subscribe for KSh 100'}</button><button className="hub-recheck" type="button" onClick={()=>void refresh()} disabled={loading}>Check access again</button></div>}
 {error&&<p className="hub-access-error" role="alert">{error}</p>}
 </section>
}