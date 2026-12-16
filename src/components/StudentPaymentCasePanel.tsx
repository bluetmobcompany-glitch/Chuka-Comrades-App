import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import { supabase } from '../lib/supabase';

type Report = { id: string; source_type: 'rent' | 'booking_deposit'; amount_kes: number; payment_method: string; payment_reference: string | null; status: string; submitted_at: string };
type PaymentCase = { id: string; source_type: string; source_id: string; student_note: string; status: string; manager_response: string | null; created_at: string; updated_at: string };

export default function StudentPaymentCasePanel({ user }: { user: User }) {
  const [reports, setReports] = useState<Report[]>([]);
  const [cases, setCases] = useState<PaymentCase[]>([]);
  const [openFor, setOpenFor] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    if (!supabase) { setError('Supabase is not connected.'); setLoading(false); return; }
    setLoading(true); setError('');
    const [rentResult, bookingResult, caseResult] = await Promise.all([
      supabase.from('student_room_payment_submissions').select('id,amount_kes,payment_method,payment_reference,status,submitted_at').eq('student_user_id', user.uid).in('status', ['confirmed', 'rejected']).order('submitted_at', { ascending: false }),
      supabase.from('hostel_booking_deposit_submissions').select('id,amount_kes,payment_method,payment_reference,status,submitted_at').eq('student_user_id', user.uid).in('status', ['confirmed', 'rejected']).order('submitted_at', { ascending: false }),
      supabase.from('student_payment_cases').select('id,source_type,source_id,student_note,status,manager_response,created_at,updated_at').eq('student_user_id', user.uid).order('created_at', { ascending: false }),
    ]);
    const loadError = rentResult.error || bookingResult.error || caseResult.error;
    if (loadError) setError(loadError.message);
    else {
      setReports([
        ...((rentResult.data ?? []) as Omit<Report, 'source_type'>[]).map((item) => ({ ...item, source_type: 'rent' as const })),
        ...((bookingResult.data ?? []) as Omit<Report, 'source_type'>[]).map((item) => ({ ...item, source_type: 'booking_deposit' as const })),
      ].sort((a, b) => b.submitted_at.localeCompare(a.submitted_at)));
      setCases((caseResult.data ?? []) as PaymentCase[]);
    }
    setLoading(false);
  }, [user.uid]);
  useEffect(() => { void load(); }, [load]);

  const submitCase = async (event: FormEvent<HTMLFormElement>, report: Report) => {
    event.preventDefault(); if (!supabase) return;
    setBusy(report.id); setError(''); setMessage('');
    const { error: submitError } = await supabase.rpc('student_open_payment_case', { p_source_type: report.source_type, p_source_id: report.id, p_note: note.trim() });
    if (submitError) setError(submitError.message);
    else { setMessage('Your payment concern was sent to the accommodation manager.'); setOpenFor(''); setNote(''); await load(); }
    setBusy('');
  };

  return <section className="student-payment-case-panel">
    <header className="student-support-head"><div><span className="eyebrow">ACCOMMODATION MANAGER</span><h2>Payment concerns</h2><p>Ask the manager to review a rejected payment report or a payment you believe was recorded incorrectly.</p></div><button className="button button-quiet" onClick={() => void load()}>Refresh</button></header>
    {error && <p className="form-error" role="alert">{error}</p>}{message && <p className="staff-success" role="status">{message}</p>}
    <section className="student-support-section"><h3>Payment reports</h3>{loading?<p className="staff-empty">Loading payment reports…</p>:reports.length===0?<p className="staff-empty">No confirmed or rejected payment reports to review.</p>:reports.map((report)=>{const currentCase=cases.find((item)=>item.source_type===report.source_type&&item.source_id===report.id&&['open','in_review'].includes(item.status));return <article className="student-payment-case-report" key={`${report.source_type}-${report.id}`}><div><strong>{report.source_type==='booking_deposit'?'Booking deposit':'Rent or room deposit'} · KSh {report.amount_kes.toLocaleString('en-KE')}</strong><small>{report.payment_method.toUpperCase()} · {report.payment_reference||'No transaction reference'} · {new Date(report.submitted_at).toLocaleDateString('en-KE')}</small></div><span className={`listing-status status-${report.status}`}>{report.status}</span>{currentCase?<small className="payment-case-open-label">Manager case {currentCase.status.replaceAll('_',' ')} · opened {new Date(currentCase.created_at).toLocaleDateString('en-KE')}</small>:<>{openFor===report.id?<form className="student-payment-case-form" onSubmit={(event)=>void submitCase(event,report)}><label>What should the manager review?<textarea required minLength={10} maxLength={2000} rows={3} value={note} onChange={(event)=>setNote(event.target.value)} placeholder="Explain what happened and what you want reviewed" /></label><div><button type="button" className="button button-quiet" onClick={()=>{setOpenFor('');setNote('');}}>Cancel</button><button className="button button-dark" disabled={busy===report.id}>{busy===report.id?'Sending…':'Send to manager'}</button></div></form>:<button className="button button-quiet" onClick={()=>{setOpenFor(report.id);setNote('');}}>Ask manager to review</button>}</>}</article>;})}</section>
    <section className="student-support-section"><h3>Manager case history</h3>{cases.length===0?<p className="staff-empty">No payment cases yet.</p>:cases.map((item)=><article className="student-payment-case-history" key={item.id}><div><strong>{item.source_type==='booking_deposit'?'Booking deposit case':'Rent payment case'}</strong><small>Opened {new Date(item.created_at).toLocaleDateString('en-KE')} · Updated {new Date(item.updated_at).toLocaleDateString('en-KE')}</small></div><span className={`listing-status status-${item.status}`}>{item.status.replaceAll('_',' ')}</span><p><b>Your report:</b> {item.student_note}</p>{item.manager_response&&<p><b>Manager response:</b> {item.manager_response}</p>}</article>)}</section>
  </section>;
}
