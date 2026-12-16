import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { createPaymentProofLink } from '../lib/paymentProof';

type CaseRow = {
  case_id: string; source_type: string; source_id: string; student_user_id: string; student_name: string; registration_number: string;
  landlord_user_id: string; landlord_name: string; hostel_name: string; room_number: string; charge_label: string; amount_kes: number;
  payment_method: string; payment_reference: string | null; proof_path: string | null; source_status: string; student_note: string;
  case_status: string; manager_response: string | null; created_at: string; updated_at: string;
};

export default function ManagerPaymentCasesPanel() {
  const [cases, setCases] = useState<CaseRow[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [proofLinks, setProofLinks] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    if (!supabase) { setError('Supabase is not connected.'); setLoading(false); return; }
    setLoading(true); setError('');
    const { data, error: queryError } = await supabase.rpc('manager_payment_case_queue');
    if (queryError) setError(queryError.message);
    else setCases((data ?? []) as CaseRow[]);
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const updateCase = async (item: CaseRow, status: 'in_review' | 'resolved') => {
    if (!supabase) return;
    const response = notes[item.case_id]?.trim() || (status === 'in_review' ? 'The accommodation manager has started reviewing your payment concern.' : 'The manager reviewed your case. Please contact the accommodation office if you need further help.');
    setBusy(item.case_id); setError(''); setMessage('');
    const { error: updateError } = await supabase.rpc('manager_update_payment_case', { p_case_id: item.case_id, p_status: status, p_response: response });
    if (updateError) setError(updateError.message);
    else { setMessage(status === 'resolved' ? `Payment case resolved for ${item.student_name}.` : `Payment case moved to review for ${item.student_name}.`); setNotes((old) => ({ ...old, [item.case_id]: '' })); await load(); }
    setBusy('');
  };

  const prepareProof = async (item: CaseRow) => {
    if (!item.proof_path) return;
    setBusy(item.case_id); setError('');
    try { const url = await createPaymentProofLink(item.proof_path); setProofLinks((old) => ({ ...old, [item.case_id]: url })); }
    catch (proofError) { setError(proofError instanceof Error ? proofError.message : 'Could not open the payment proof.'); }
    setBusy('');
  };

  return <section className="manager-payment-cases">
    <header className="manager-payment-cases-head"><div><span className="eyebrow">PAYMENT OVERSIGHT</span><h2>Student payment cases</h2><p>Review disputed direct payments and attached evidence. The landlord remains responsible for confirming money received.</p></div><button className="button button-quiet" onClick={() => void load()}>Refresh cases</button></header>
    <div className="manager-payment-case-counts"><span><b>{cases.filter((item) => item.case_status === 'open').length}</b> Open</span><span><b>{cases.filter((item) => item.case_status === 'in_review').length}</b> In review</span><span><b>{cases.filter((item) => ['resolved', 'closed'].includes(item.case_status)).length}</b> Resolved</span></div>
    {error && <p className="form-error" role="alert">{error}</p>}{message && <p className="staff-success" role="status">{message}</p>}
    {loading ? <p className="staff-empty">Loading payment cases…</p> : cases.length === 0 ? <p className="staff-empty">No students have asked the manager to review a payment.</p> : <div className="manager-payment-case-list">{cases.map((item) => <article className="manager-payment-case-card" key={item.case_id}>
      <div className="manager-payment-case-title"><div><span className={`listing-status status-${item.case_status}`}>{item.case_status.replaceAll('_', ' ')}</span><h3>{item.hostel_name} · Room {item.room_number}</h3></div><small>{new Date(item.created_at).toLocaleString('en-KE')}</small></div>
      <div className="manager-payment-case-parties"><p><b>Student</b><br />{item.student_name} · {item.registration_number}</p><p><b>Landlord</b><br />{item.landlord_name}</p><p><b>Payment</b><br />{item.charge_label} · KSh {item.amount_kes.toLocaleString('en-KE')}</p><p><b>Reported by student</b><br />{item.payment_method.toUpperCase()} · {item.payment_reference || 'No transaction reference'} · landlord record: {item.source_status}</p></div>
      <blockquote className="manager-payment-student-note">{item.student_note}</blockquote>
      {item.proof_path && (proofLinks[item.case_id] ? <a className="button button-quiet payment-proof-link" href={proofLinks[item.case_id]} target="_blank" rel="noreferrer">View attached receipt ↗</a> : <button className="button button-quiet payment-proof-link" disabled={busy === item.case_id} onClick={() => void prepareProof(item)}>{busy === item.case_id ? 'Loading receipt…' : 'Open attached receipt'}</button>)}
      {item.manager_response && <p className="manager-payment-response"><b>Last manager response</b><br />{item.manager_response}</p>}
      {!['resolved', 'closed'].includes(item.case_status) && <div className="manager-payment-case-actions"><label>Response to student<textarea rows={2} value={notes[item.case_id] ?? ''} onChange={(event) => setNotes((old) => ({ ...old, [item.case_id]: event.target.value }))} placeholder="Add findings or next steps. Leave blank to send a standard status update." /></label><div><button className="button button-quiet" disabled={busy === item.case_id} onClick={() => void updateCase(item, 'in_review')}>Mark in review</button><button className="button button-green" disabled={busy === item.case_id} onClick={() => void updateCase(item, 'resolved')}>{busy === item.case_id ? 'Saving…' : 'Resolve case'}</button></div></div>}
    </article>)}</div>}
  </section>;
}
