import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import { supabase } from '../lib/supabase';
import { removePaymentProof, uploadPaymentProof } from '../lib/paymentProof';

type Props = { user: User };
type Place = { id?: string; room_number: string; hostel_listings?: { name: string; area: string } | null };
type Assignment = { id: string; status: string; start_date: string; hostel_rooms: Place | null };
type Booking = { id: string; status: string; occupants_count: number; requested_start: string; deposit_amount_kes: number; reservation_expires_at: string | null; hostel_rooms: Place | null; mpesa_instructions: string | null; bank_instructions: string | null; cash_instructions: string | null };
type BookingDeposit = { id: string; booking_id: string; amount_kes: number; payment_method: string; payment_reference: string | null; proof_path: string | null; status: string; landlord_note: string | null; submitted_at: string };
type StorageRequest = { id: string; status: string; items_description: string; storage_start: string; storage_end: string; fee_amount_kes: number | null; landlord_note: string | null; hostel_rooms: Place | null };
type BookingInvite = { member_id: string; booking_id: string; hostel_name: string; room_number: string; requester_name: string; requested_start: string; occupants_count: number; member_status: string };

function normalizePlace(value: unknown): Place | null {
  const room = Array.isArray(value) ? value[0] : value;
  if (!room || typeof room !== 'object') return null;
  const row = room as Record<string, unknown>;
  const hostelValue = row.hostel_listings;
  const hostel = Array.isArray(hostelValue) ? hostelValue[0] : hostelValue;
  return { ...(row as unknown as Place), hostel_listings: hostel && typeof hostel === 'object' ? hostel as Place['hostel_listings'] : null };
}

export default function StudentAccommodationPanel({ user }: Props) {
  const [assignments, setAssignments] = useState<Assignment[]>([]); const [bookings, setBookings] = useState<Booking[]>([]); const [bookingDeposits, setBookingDeposits] = useState<BookingDeposit[]>([]); const [storageRequests, setStorageRequests] = useState<StorageRequest[]>([]);
  const [bookingInvites, setBookingInvites] = useState<BookingInvite[]>([]);
  const [depositBooking, setDepositBooking] = useState(''); const [depositMethod, setDepositMethod] = useState('mpesa'); const [depositReference, setDepositReference] = useState(''); const [depositProofFile, setDepositProofFile] = useState<File|null>(null);
  const [storageRoom, setStorageRoom] = useState(''); const [items, setItems] = useState(''); const [storageStart, setStorageStart] = useState(''); const [storageEnd, setStorageEnd] = useState('');
  const [busy, setBusy] = useState(''); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const load = useCallback(async () => {
    if (!supabase) return setError('Supabase is not connected.');
    const [assignmentsResult, bookingsResult, storageResult, invitesResult] = await Promise.all([
      supabase.from('hostel_room_residents').select('id,status,start_date,hostel_rooms(id,room_number,hostel_listings(name,area))').eq('student_user_id', user.uid).in('status', ['invited','active']).order('created_at', { ascending: false }),
      supabase.rpc('student_room_booking_history'),
      supabase.from('hostel_holiday_storage_requests').select('id,status,items_description,storage_start,storage_end,fee_amount_kes,landlord_note,hostel_rooms(id,room_number,hostel_listings(name,area))').eq('student_user_id', user.uid).in('status', ['requested','awaiting_payment','paid','stored']).order('created_at', { ascending: false }),
      supabase.rpc('student_booking_invites'),
    ]);
    const firstError = assignmentsResult.error || bookingsResult.error || storageResult.error || invitesResult.error;
    if (firstError) { setError(firstError.message); return; }
    setAssignments(((assignmentsResult.data ?? []) as unknown as Array<Record<string, unknown>>).map((row) => ({ ...row, hostel_rooms: normalizePlace(row.hostel_rooms) })) as unknown as Assignment[]);
    const bookingRows=((bookingsResult.data ?? []) as unknown as Array<Record<string, unknown>>).map((row) => ({
      ...row,
      hostel_rooms: { id: String(row.room_id), room_number: String(row.room_number), hostel_listings: { name: String(row.hostel_name), area: String(row.area) } },
    })) as unknown as Booking[];
    setBookings(bookingRows);
    const bookingIds=bookingRows.map((booking)=>booking.id);
    if(bookingIds.length){const depositResult=await supabase.from('hostel_booking_deposit_submissions').select('id,booking_id,amount_kes,payment_method,payment_reference,proof_path,status,landlord_note,submitted_at').in('booking_id',bookingIds).order('submitted_at',{ascending:false});if(depositResult.error){setError(depositResult.error.message);return;}setBookingDeposits((depositResult.data??[]) as BookingDeposit[]);}else setBookingDeposits([]);
    setStorageRequests(((storageResult.data ?? []) as unknown as Array<Record<string, unknown>>).map((row) => ({ ...row, hostel_rooms: normalizePlace(row.hostel_rooms) })) as unknown as StorageRequest[]);
    setBookingInvites((invitesResult.data ?? []) as BookingInvite[]); setError('');
  }, [user.uid]);
  useEffect(() => { void load(); }, [load]);
  const respond = async (id: string, accepted: boolean) => {
    if (!supabase) return; setBusy(id); setError(''); setNotice('');
    const { error: responseError } = await supabase.rpc('student_respond_room_assignment', { p_assignment_id: id, p_accept: accepted });
    if (responseError) setError(responseError.message); else { setNotice(accepted ? 'Room assignment confirmed.' : 'Room assignment declined.'); await load(); }
    setBusy('');
  };
  const respondToBookingInvite = async (invite: BookingInvite, accepted: boolean) => {
    if (!supabase) return; setBusy(invite.member_id); setError(''); setNotice('');
    const { error: inviteError } = await supabase.rpc('student_respond_booking_invitation', { p_member_id: invite.member_id, p_accept: accepted });
    if (inviteError) setError(inviteError.message); else { setNotice(accepted ? 'You accepted the shared-room invitation.' : 'You declined the shared-room invitation.'); await load(); }
    setBusy('');
  };
  const submitBookingDeposit = async (event: FormEvent<HTMLFormElement>, booking: Booking) => {
    event.preventDefault(); if (!supabase) return; setBusy(booking.id); setError(''); setNotice('');
    let proofPath:string|null=null;
    try {
      if(depositProofFile)proofPath=await uploadPaymentProof(user.uid,depositProofFile);
      const { error: paymentError } = await supabase.rpc('student_submit_booking_deposit', { p_booking_id: booking.id, p_method: depositMethod, p_reference: depositReference.trim() || null, p_proof_path: proofPath });
      if (paymentError) { if(proofPath)await removePaymentProof(proofPath); setError(paymentError.message); }
      else { setNotice('Deposit payment report sent to the landlord. The room is confirmed after the landlord verifies receipt.'); setDepositBooking(''); setDepositReference(''); setDepositProofFile(null); await load(); }
    } catch(uploadError) { if(proofPath)await removePaymentProof(proofPath);setError(uploadError instanceof Error?uploadError.message:'The receipt could not be uploaded.'); }
    setBusy('');
  };
  const requestStorage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if (!supabase) return; setBusy(storageRoom); setError(''); setNotice('');
    const { error: requestError } = await supabase.rpc('student_request_holiday_storage', { p_room_id: storageRoom, p_items_description: items.trim(), p_storage_start: storageStart, p_storage_end: storageEnd });
    if (requestError) setError(requestError.message); else { setNotice('Storage request sent. The landlord must approve it and set the fee before storage is confirmed.'); setStorageRoom(''); setItems(''); await load(); }
    setBusy('');
  };
  const placeName = (place: Place | null) => place?.hostel_listings ? `${place.hostel_listings.name} · Room ${place.room_number} · ${place.hostel_listings.area}` : `Room ${place?.room_number ?? '—'}`;

  return <section className="student-accommodation-panel"><div className="student-account-panel-heading"><div><span className="eyebrow">YOUR ACCOMMODATION</span><h2>Room requests and stays</h2><p>Confirm room assignments, follow booking requests, and ask to store items during long holidays.</p></div><button className="button button-quiet" onClick={() => void load()}>Refresh</button></div>
    {error && <p className="form-error" role="alert">{error}</p>}{notice && <p className="staff-success" role="status">{notice}</p>}
    {assignments.map((assignment) => <article className="student-assignment-card" key={assignment.id}><div><span className={`listing-status status-${assignment.status}`}>{assignment.status.replaceAll('_',' ')}</span><h3>{placeName(assignment.hostel_rooms)}</h3><small>Move-in {new Date(`${assignment.start_date}T00:00:00`).toLocaleDateString('en-KE')}</small></div>{assignment.status === 'invited' ? <div className="student-assignment-actions"><button className="button button-quiet" disabled={busy === assignment.id} onClick={() => void respond(assignment.id,false)}>Decline</button><button className="button button-green" disabled={busy === assignment.id} onClick={() => void respond(assignment.id,true)}>{busy === assignment.id ? 'Saving…' : 'Confirm room'}</button></div> : <button className="button button-quiet" onClick={() => setStorageRoom(storageRoom === assignment.hostel_rooms?.id ? '' : assignment.hostel_rooms?.id ?? '')}>Request holiday storage</button>}
      {storageRoom === assignment.hostel_rooms?.id && assignment.status === 'active' && <form className="student-storage-form" onSubmit={(event) => void requestStorage(event)}><label>Items to store<textarea required rows={3} value={items} onChange={(event) => setItems(event.target.value)} placeholder="List each item and relevant condition" /></label><div><label>Storage starts<input required type="date" value={storageStart} onChange={(event) => setStorageStart(event.target.value)} /></label><label>Storage ends<input required type="date" value={storageEnd} onChange={(event) => setStorageEnd(event.target.value)} /></label></div><button className="button button-dark" disabled={busy === assignment.hostel_rooms?.id}>{busy === assignment.hostel_rooms?.id ? 'Sending…' : 'Send storage request'}</button></form>}
    </article>)}
    {bookingInvites.length > 0 && <section className="student-account-subsection"><h3>Shared-room invitations</h3>{bookingInvites.map((invite) => <article key={invite.member_id}><span className="listing-status status-invited">awaiting your response</span><strong>{invite.hostel_name} · Room {invite.room_number}</strong><small>{invite.requester_name} invited you to book with a group of {invite.occupants_count}. Move-in {new Date(`${invite.requested_start}T00:00:00`).toLocaleDateString('en-KE')}.</small><div className="student-assignment-actions"><button className="button button-quiet" disabled={busy===invite.member_id} onClick={() => void respondToBookingInvite(invite,false)}>Decline</button><button className="button button-green" disabled={busy===invite.member_id} onClick={() => void respondToBookingInvite(invite,true)}>{busy===invite.member_id?'Saving…':'Accept invitation'}</button></div></article>)}</section>}
    {bookings.length > 0 && <section className="student-account-subsection"><h3>Whole-room booking requests</h3>{bookings.map((booking) => {const latestDeposit=bookingDeposits.find((deposit)=>deposit.booking_id===booking.id);const methods=[{id:'mpesa',label:'M-Pesa',details:booking.mpesa_instructions},{id:'bank',label:'Bank transfer',details:booking.bank_instructions},{id:'cash',label:'Cash',details:booking.cash_instructions}].filter((method)=>Boolean(method.details));return <article className="student-booking-card" key={booking.id}><span className={`listing-status status-${booking.status}`}>{booking.status.replaceAll('_',' ')}</span><strong>{placeName(booking.hostel_rooms)}</strong><small>{booking.occupants_count} students · Move-in {new Date(`${booking.requested_start}T00:00:00`).toLocaleDateString('en-KE')} · Deposit KSh {booking.deposit_amount_kes.toLocaleString('en-KE')}</small>{booking.reservation_expires_at&&booking.status==='awaiting_deposit'&&<small className="booking-deposit-deadline">Reservation held until {new Date(booking.reservation_expires_at).toLocaleString('en-KE')}</small>}{booking.status==='awaiting_deposit'&&booking.deposit_amount_kes>0&&<><div className="booking-deposit-instructions"><strong>Pay the landlord directly</strong>{methods.length?methods.map((method)=><p key={method.id}><b>{method.label}</b> · {method.details}</p>):<p>The landlord has not added payment instructions yet. Contact them to arrange payment.</p>}<small>After paying, report the payment here. The landlord must confirm receipt before the room is secured.</small></div>{latestDeposit?.status==='pending'&&<p className="booking-deposit-pending">Your KSh {latestDeposit.amount_kes.toLocaleString('en-KE')} {latestDeposit.payment_method.toUpperCase()} report was sent{latestDeposit.payment_reference?` · Reference ${latestDeposit.payment_reference}`:''}. Waiting for landlord confirmation.</p>}{latestDeposit?.status==='rejected'&&<p className="form-error">Landlord could not confirm the last report{latestDeposit.landlord_note?`: ${latestDeposit.landlord_note}`:'. Submit a new report after checking your payment details.'}</p>}{latestDeposit?.status==='expired'&&<p className="form-error">The reservation expired before the deposit was confirmed. Contact the landlord before sending another payment.</p>}{methods.length>0&&booking.status==='awaiting_deposit'&&latestDeposit?.status!=='pending'&&<>{depositBooking===booking.id?<form className="booking-deposit-form" onSubmit={(event)=>void submitBookingDeposit(event,booking)}><label>Payment method<select value={depositMethod} onChange={(event)=>setDepositMethod(event.target.value)}>{methods.map((method)=><option key={method.id} value={method.id}>{method.label}</option>)}</select></label><label>Transaction reference<input required={depositMethod!=='cash'} value={depositReference} onChange={(event)=>setDepositReference(event.target.value)} placeholder={depositMethod==='cash'?'Optional receipt or note':'M-Pesa code or bank reference'} /></label><label>Attach receipt (JPG, PNG, WebP or PDF · max 5 MB)<input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(event)=>setDepositProofFile(event.target.files?.[0]??null)} /></label><small>Report the full deposit of KSh {booking.deposit_amount_kes.toLocaleString('en-KE')}.</small><button className="button button-dark" disabled={busy===booking.id}>{busy===booking.id?'Sending…':'Send deposit for confirmation'}</button></form>:<button className="button button-quiet" onClick={()=>{setDepositMethod(methods[0]?.id??'mpesa');setDepositBooking(booking.id);}}>I’ve paid — report deposit</button>}</>}</>}{booking.status==='confirmed'&&<small className="booking-deposit-confirmed">Deposit confirmed. Your room is secured and assigned.</small>}{bookingDeposits.filter((deposit)=>deposit.booking_id===booking.id&&['confirmed','cancelled'].includes(deposit.status)).map((deposit)=><small key={deposit.id}>Deposit report {deposit.status} · KSh {deposit.amount_kes.toLocaleString('en-KE')}{deposit.landlord_note?` · ${deposit.landlord_note}`:''}</small>)}</article>;})}</section>}
    {storageRequests.length > 0 && <section className="student-account-subsection"><h3>Holiday storage requests</h3>{storageRequests.map((request) => <article key={request.id}><span className={`listing-status status-${request.status}`}>{request.status.replaceAll('_',' ')}</span><strong>{placeName(request.hostel_rooms)}</strong><small>{request.items_description}</small><small>{new Date(`${request.storage_start}T00:00:00`).toLocaleDateString('en-KE')} – {new Date(`${request.storage_end}T00:00:00`).toLocaleDateString('en-KE')}</small>{request.fee_amount_kes !== null && <small>Storage fee: KSh {request.fee_amount_kes.toLocaleString('en-KE')} · landlord: {request.landlord_note || 'No note'}</small>}</article>)}</section>}
    {!assignments.length && !bookings.length && !storageRequests.length && !bookingInvites.length && <div className="staff-empty"><strong>No room assignments yet</strong><p>Search available rooms above to send a booking request.</p></div>}
  </section>;
}
