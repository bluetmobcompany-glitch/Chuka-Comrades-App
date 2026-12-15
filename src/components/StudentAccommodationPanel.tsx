import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import { supabase } from '../lib/supabase';

type Props = { user: User };
type Place = { id?: string; room_number: string; hostel_listings?: { name: string; area: string } | null };
type Assignment = { id: string; status: string; start_date: string; hostel_rooms: Place | null };
type Booking = { id: string; status: string; occupants_count: number; requested_start: string; deposit_amount_kes: number; reservation_expires_at: string | null; hostel_rooms: Place | null };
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
  const [assignments, setAssignments] = useState<Assignment[]>([]); const [bookings, setBookings] = useState<Booking[]>([]); const [storageRequests, setStorageRequests] = useState<StorageRequest[]>([]);
  const [bookingInvites, setBookingInvites] = useState<BookingInvite[]>([]);
  const [storageRoom, setStorageRoom] = useState(''); const [items, setItems] = useState(''); const [storageStart, setStorageStart] = useState(''); const [storageEnd, setStorageEnd] = useState('');
  const [busy, setBusy] = useState(''); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const load = useCallback(async () => {
    if (!supabase) return setError('Supabase is not connected.');
    const [assignmentsResult, bookingsResult, storageResult, invitesResult] = await Promise.all([
      supabase.from('hostel_room_residents').select('id,status,start_date,hostel_rooms(id,room_number,hostel_listings(name,area))').eq('student_user_id', user.uid).in('status', ['invited','active']).order('created_at', { ascending: false }),
      supabase.from('hostel_bookings').select('id,status,occupants_count,requested_start,deposit_amount_kes,reservation_expires_at,hostel_rooms(id,room_number,hostel_listings(name,area))').eq('student_user_id', user.uid).in('status', ['requested','awaiting_deposit','confirmed']).order('created_at', { ascending: false }),
      supabase.from('hostel_holiday_storage_requests').select('id,status,items_description,storage_start,storage_end,fee_amount_kes,landlord_note,hostel_rooms(id,room_number,hostel_listings(name,area))').eq('student_user_id', user.uid).in('status', ['requested','awaiting_payment','paid','stored']).order('created_at', { ascending: false }),
      supabase.rpc('student_booking_invites'),
    ]);
    const firstError = assignmentsResult.error || bookingsResult.error || storageResult.error || invitesResult.error;
    if (firstError) { setError(firstError.message); return; }
    setAssignments(((assignmentsResult.data ?? []) as unknown as Array<Record<string, unknown>>).map((row) => ({ ...row, hostel_rooms: normalizePlace(row.hostel_rooms) })) as unknown as Assignment[]);
    setBookings(((bookingsResult.data ?? []) as unknown as Array<Record<string, unknown>>).map((row) => ({ ...row, hostel_rooms: normalizePlace(row.hostel_rooms) })) as unknown as Booking[]);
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
    {bookings.length > 0 && <section className="student-account-subsection"><h3>Whole-room booking requests</h3>{bookings.map((booking) => <article key={booking.id}><span className={`listing-status status-${booking.status}`}>{booking.status.replaceAll('_',' ')}</span><strong>{placeName(booking.hostel_rooms)}</strong><small>{booking.occupants_count} students · Move-in {new Date(`${booking.requested_start}T00:00:00`).toLocaleDateString('en-KE')} · Deposit KSh {booking.deposit_amount_kes.toLocaleString('en-KE')}</small>{booking.reservation_expires_at && <small>Pay deposit before {new Date(booking.reservation_expires_at).toLocaleString('en-KE')}</small>}</article>)}</section>}
    {storageRequests.length > 0 && <section className="student-account-subsection"><h3>Holiday storage requests</h3>{storageRequests.map((request) => <article key={request.id}><span className={`listing-status status-${request.status}`}>{request.status.replaceAll('_',' ')}</span><strong>{placeName(request.hostel_rooms)}</strong><small>{request.items_description}</small><small>{new Date(`${request.storage_start}T00:00:00`).toLocaleDateString('en-KE')} – {new Date(`${request.storage_end}T00:00:00`).toLocaleDateString('en-KE')}</small>{request.fee_amount_kes !== null && <small>Storage fee: KSh {request.fee_amount_kes.toLocaleString('en-KE')} · landlord: {request.landlord_note || 'No note'}</small>}</article>)}</section>}
    {!assignments.length && !bookings.length && !storageRequests.length && !bookingInvites.length && <div className="staff-empty"><strong>No room assignments yet</strong><p>Search available rooms above to send a booking request.</p></div>}
  </section>;
}
