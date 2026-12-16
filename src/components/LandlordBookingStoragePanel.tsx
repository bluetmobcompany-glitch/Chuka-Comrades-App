import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { supabase } from '../lib/supabase';

type GroupMember = { name: string; registration_number: string; phone: string; status: string; is_requester: boolean };
type BookingRequest = { booking_id: string; room_id: string; hostel_name: string; area: string; room_number: string; student_user_id: string; student_name: string; registration_number: string; phone: string; whatsapp: string; occupants_count: number; requested_start: string; message: string | null; status: string; deposit_amount_kes: number; reservation_expires_at: string | null; created_at: string; group_members: GroupMember[] };
type StorageRequest = { request_id: string; room_id: string; hostel_name: string; room_number: string; student_user_id: string; student_name: string; registration_number: string; phone: string; whatsapp: string; items_description: string; storage_start: string; storage_end: string; fee_amount_kes: number | null; status: string; landlord_note: string | null; created_at: string };

export default function LandlordBookingStoragePanel() {
  const [bookings, setBookings] = useState<BookingRequest[]>([]); const [storage, setStorage] = useState<StorageRequest[]>([]); const [error, setError] = useState(''); const [message, setMessage] = useState(''); const [busy, setBusy] = useState('');
  const [feeByRequest, setFeeByRequest] = useState<Record<string,string>>({}); const [noteByRequest, setNoteByRequest] = useState<Record<string,string>>({});
  const load = useCallback(async () => {
    if (!supabase) return setError('Supabase is not connected.');
    const [bookingResult, storageResult] = await Promise.all([supabase.rpc('landlord_booking_queue_grouped'), supabase.rpc('landlord_storage_queue')]);
    const firstError = bookingResult.error || storageResult.error;
    if (firstError) { setError(firstError.message); return; }
    setBookings((bookingResult.data ?? []) as BookingRequest[]); setStorage((storageResult.data ?? []) as StorageRequest[]); setError('');
  }, []);
  useEffect(() => { void load(); }, [load]);
  const decideBooking = async (item: BookingRequest, accept: boolean) => {
    if (!supabase) return; setBusy(item.booking_id); setError(''); setMessage('');
    const { error: decisionError } = await supabase.rpc('landlord_decide_room_booking', { p_booking_id: item.booking_id, p_accept: accept });
    if (decisionError) setError(decisionError.message); else { setMessage(accept ? `Room ${item.room_number} is reserved for 24 hours while the deposit is completed.` : `Request for room ${item.room_number} declined.`); await load(); }
    setBusy('');
  };
  const decideStorage = async (event: FormEvent<HTMLFormElement>, item: StorageRequest, approve: boolean) => {
    event.preventDefault(); if (!supabase) return; setBusy(item.request_id); setError(''); setMessage('');
    const fee = Number(feeByRequest[item.request_id]);
    const { error: decisionError } = await supabase.rpc('landlord_decide_holiday_storage', { p_request_id: item.request_id, p_approve: approve, p_fee_kes: approve ? fee : null, p_note: noteByRequest[item.request_id]?.trim() || null });
    if (decisionError) setError(decisionError.message); else { setMessage(approve ? `Storage request approved at KSh ${fee.toLocaleString('en-KE')}.` : 'Storage request declined.'); await load(); }
    setBusy('');
  };
  const finishStorage = async (item: StorageRequest, action: 'stored' | 'collected') => {
    if (!supabase) return; setBusy(item.request_id); setError('');
    const { error: finishError } = await supabase.rpc('landlord_finish_holiday_storage', { p_request_id: item.request_id, p_action: action });
    if (finishError) setError(finishError.message); else { setMessage(action === 'stored' ? 'Items are recorded as stored.' : 'Items are recorded as collected.'); await load(); }
    setBusy('');
  };

  return <section className="landlord-booking-storage-panel"><header className="landlord-booking-storage-head"><div><span className="eyebrow">ROOM REQUESTS & HOLIDAY STORAGE</span><h2>Manage student requests.</h2><p>Accept one whole-room request at a time. A storage request needs your approval and a fee quote.</p></div><button className="button button-quiet" onClick={() => void load()}>Refresh</button></header>
    {error && <p className="form-error" role="alert">{error}</p>}{message && <p className="staff-success" role="status">{message}</p>}
    <section className="landlord-ops-subsection"><div className="landlord-ops-subhead"><h3>Whole-room bookings</h3><span>{bookings.filter((item) => item.status === 'requested').length} new request{bookings.filter((item) => item.status === 'requested').length === 1 ? '' : 's'}</span></div>
      {bookings.length === 0 ? <p className="staff-empty">No room requests yet. New requests are available for review here.</p> : bookings.map((item) => <article className="landlord-request-card" key={item.booking_id}><div className="landlord-request-title"><div><span className={`listing-status status-${item.status}`}>{item.status.replaceAll('_',' ')}</span><h4>{item.hostel_name} · {item.room_number}</h4></div><small>{new Date(item.created_at).toLocaleDateString('en-KE')}</small></div><p><strong>{item.student_name}</strong> · Reg. {item.registration_number} · {item.phone} · WhatsApp {item.whatsapp}</p><p>{item.occupants_count} students in the group · Move-in {new Date(`${item.requested_start}T00:00:00`).toLocaleDateString('en-KE')} · Deposit KSh {item.deposit_amount_kes.toLocaleString('en-KE')}</p>{item.group_members?.length > 0 && <div className="booking-group-roster"><strong>Group roster</strong>{item.group_members.map((member) => <div key={member.registration_number}><span>{member.name} · {member.registration_number}</span><span className={`listing-status status-${member.status}`}>{member.is_requester ? 'requester' : member.status}</span></div>)}</div>}{item.message && <blockquote>{item.message}</blockquote>}{item.reservation_expires_at && <small>Reservation expires {new Date(item.reservation_expires_at).toLocaleString('en-KE')}</small>}{item.status === 'requested' && <div className="landlord-request-actions"><button className="button button-quiet review-reject" disabled={busy === item.booking_id} onClick={() => void decideBooking(item,false)}>Decline</button><button className="button button-green" disabled={busy === item.booking_id || item.group_members?.some((member) => member.status !== 'accepted')} onClick={() => void decideBooking(item,true)}>{busy === item.booking_id ? 'Saving…' : item.group_members?.some((member) => member.status !== 'accepted') ? 'Waiting for group confirmations' : 'Accept and reserve room'}</button></div>}{item.reservation_expires_at && <small>Reservation expires {new Date(item.reservation_expires_at).toLocaleString('en-KE')}</small>}{item.status === 'awaiting_deposit' && <small className="booking-payment-next-step">Arrange this reservation deposit directly with the student. Chuka Comrades does not collect rent or deposits.</small>}</article>)}
    </section>
    <section className="landlord-ops-subsection"><div className="landlord-ops-subhead"><h3>Long-holiday storage</h3><span>{storage.filter((item) => item.status === 'requested').length} requests awaiting approval</span></div>
      {storage.length === 0 ? <p className="staff-empty">Students with confirmed room assignments can request item storage here.</p> : storage.map((item) => <article className="landlord-request-card" key={item.request_id}><div className="landlord-request-title"><div><span className={`listing-status status-${item.status}`}>{item.status.replaceAll('_',' ')}</span><h4>{item.hostel_name} · Room {item.room_number}</h4></div><small>{new Date(item.created_at).toLocaleDateString('en-KE')}</small></div><p><strong>{item.student_name}</strong> · Reg. {item.registration_number} · {item.phone}</p><p>{new Date(`${item.storage_start}T00:00:00`).toLocaleDateString('en-KE')} – {new Date(`${item.storage_end}T00:00:00`).toLocaleDateString('en-KE')}</p><blockquote>{item.items_description}</blockquote>
        {item.status === 'requested' && <form className="storage-approval-form" onSubmit={(event) => void decideStorage(event,item,true)}><label>Storage fee (KSh)<input required type="number" min="1" value={feeByRequest[item.request_id] ?? ''} onChange={(event) => setFeeByRequest((old) => ({ ...old, [item.request_id]: event.target.value }))} /></label><label>Note to student<input value={noteByRequest[item.request_id] ?? ''} onChange={(event) => setNoteByRequest((old) => ({ ...old, [item.request_id]: event.target.value }))} /></label><button className="button button-green" disabled={busy === item.request_id}>{busy === item.request_id ? 'Saving…' : 'Approve and set fee'}</button><button type="button" className="button button-quiet review-reject" disabled={busy === item.request_id} onClick={(event) => { const form = event.currentTarget.form; if (form) { event.preventDefault(); void decideStorage(new Event('submit') as unknown as FormEvent<HTMLFormElement>,item,false); } }}>Decline</button></form>}
        {item.status === 'awaiting_payment' && <small className="booking-payment-next-step">Fee KSh {item.fee_amount_kes?.toLocaleString('en-KE')} · waiting for secure Paystack checkout.</small>}
        {item.status === 'paid' && <button className="button button-green" onClick={() => void finishStorage(item,'stored')} disabled={busy === item.request_id}>Mark items stored</button>}
        {item.status === 'stored' && <button className="button button-quiet" onClick={() => void finishStorage(item,'collected')} disabled={busy === item.request_id}>Mark items collected</button>}
      </article>)}
    </section>
  </section>;
}
