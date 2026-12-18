import { useEffect, useState, type FormEvent } from 'react';
import { supabase, supabaseReady } from '../lib/supabase';
import { GoogleMapsLogo } from './BrandLogos';
import PesapalCheckout from './PesapalCheckout';
import { pesapalReturnUrls } from '../lib/pesapalFlow';

type RoomDraft = { room_number: string; room_type: string; provided_items: string; deposit_kes: string; rent_kes: string; rent_period: 'monthly' | 'semester'; sharing_capacity: string; availability_status: 'available' | 'occupied' | 'unavailable'; images: File[]; video: File | null };
const areas = ['Marine', 'Chuka Town', 'Mungoni', 'Slaughter', 'Lowlands'];
const roomTypes = ['Bedsitter', 'Single room', 'One-room', 'Shared room'];
const blankRoom = (): RoomDraft => ({ room_number: '', room_type: 'Bedsitter', provided_items: '', deposit_kes: '', rent_kes: '', rent_period: 'monthly', sharing_capacity: '1', availability_status: 'available', images: [], video: null });
const safeName = (value: string) => value.replace(/[^a-zA-Z0-9._-]/g, '-');

type Props = { userId: string; onClose: () => void; onCreated: () => void };
type Checkout = { listingId: string; amountKes: number };
type MediaUploadTask = { id: string; storagePath: string; roomId: string; file: File; mediaType: 'image' | 'video' };
export default function HostelListingForm({ userId, onClose, onCreated }: Props) {
  const [name, setName] = useState(''); const [area, setArea] = useState(areas[0]); const [address, setAddress] = useState(''); const [maps, setMaps] = useState('');
  const [landmark, setLandmark] = useState(''); const [walking, setWalking] = useState(''); const [rules, setRules] = useState(''); const [provided, setProvided] = useState(''); const [included, setIncluded] = useState('');
  const [rooms, setRooms] = useState<RoomDraft[]>([blankRoom()]); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const [paymentListingId, setPaymentListingId] = useState('');
  const [pendingMedia, setPendingMedia] = useState<MediaUploadTask[]>([]);
  const [checkout, setCheckout] = useState<Checkout | null>(null);
  const [landlordPhone, setLandlordPhone] = useState('');
  const [freeRoomEligible, setFreeRoomEligible] = useState(false);
  const [freeRoomHostel, setFreeRoomHostel] = useState<string | null>(null);
  const [freeRoomCheckError, setFreeRoomCheckError] = useState('');
  const [checkingFreeRoom, setCheckingFreeRoom] = useState(true);
  const listingFee = Math.max(0, rooms.length - (freeRoomEligible ? 1 : 0)) * 200;
  useEffect(() => {
    let current = true;
    const checkCredit = async () => {
      if (!supabase) { if (current) setCheckingFreeRoom(false); return; }
      const { data, error: creditError } = await supabase.rpc('landlord_free_room_status');
      if (!current) return;
      const status = Array.isArray(data) ? data[0] : null;
      setFreeRoomEligible(!creditError && Boolean(status?.free_room_available));
      setFreeRoomHostel(status?.credited_hostel_name ?? null);
      if (creditError || !status) { const reason = creditError?.message || 'No eligibility status was returned.'; setFreeRoomCheckError(reason); setError(`Could not confirm your free room entitlement: ${reason}`); }
      setCheckingFreeRoom(false);
    };
    void checkCredit();
    return () => { current = false; };
  }, [userId]);
  useEffect(() => {
    let current = true;
    void supabase?.from('landlord_profiles').select('phone').eq('user_id', userId).maybeSingle()
      .then(({ data }) => { if (current) setLandlordPhone(data?.phone ?? ''); });
    return () => { current = false; };
  }, [userId]);
  const updateRoom = (index: number, changes: Partial<RoomDraft>) => setRooms((old) => old.map((room, i) => i === index ? { ...room, ...changes } : room));
  const chooseImages = (index: number, files: FileList | null) => {
    if (!files) return;
    const selected = Array.from(files);
    if (selected.length > 5) return setError('Choose up to five photos for each room.');
    if (selected.some((file) => !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024)) return setError('Room photos must be JPG, PNG or WebP under 10 MB each.');
    setError(''); updateRoom(index, { images: selected });
  };
  const chooseVideo = (index: number, file?: File) => {
    if (!file) return;
    if (!['video/mp4', 'video/webm', 'video/quicktime'].includes(file.type) || file.size > 50 * 1024 * 1024) return setError('Choose an MP4, WebM or MOV walkthrough video under 50 MB.');
    setError(''); updateRoom(index, { video: file });
  };

  const submitFreeListing = async (listingId: string) => {
    if (!supabase) throw new Error('Supabase is not configured.');
    const { data, error: paymentError } = await supabase.functions.invoke('start-listing-payment', { body: { hostelId: listingId, billingPhone: landlordPhone, ...pesapalReturnUrls('landlord_listing') } });
    if (paymentError) {
      let detail = paymentError.message || 'Could not submit the listing.';
      const response = paymentError.context;
      if (response instanceof Response) {
        const body = await response.clone().json().catch(() => null) as { error?: string; message?: string } | null;
        detail = body?.error || body?.message || detail;
      }
      throw new Error(detail);
    }
    if (data?.error) throw new Error(data.error);
    if (!data?.freeRoomApplied) throw new Error('This listing requires a payment before it can be sent for review.');
    onCreated();
  };
  const beginPaidCheckout = async (billingPhone: string) => {
    if (!supabase || !checkout) throw new Error('Could not prepare this listing payment.');
    const { data, error: paymentError } = await supabase.functions.invoke('start-listing-payment', { body: { hostelId: checkout.listingId, billingPhone, ...pesapalReturnUrls('landlord_listing') } });
    if (paymentError) {
      let detail = paymentError.message || 'Could not submit the listing.';
      if (paymentError.context instanceof Response) {
        const body = await paymentError.context.clone().json().catch(() => null) as { error?: string; message?: string } | null;
        detail = body?.error || body?.message || detail;
      }
      throw new Error(detail);
    }
    if (data?.error) throw new Error(data.error);
    if (!data?.authorizationUrl) throw new Error('Pesapal did not return a checkout link.');
    return { authorizationUrl: data.authorizationUrl as string, amountKes: Number(data.amountKes) || checkout.amountKes, billingPhone: data.billingPhone as string | undefined };
  };
  const uploadPendingMedia = async (tasks: MediaUploadTask[]) => {
    if (!supabase) throw new Error('Supabase is not configured.');
    const bucket = supabase.storage.from('hostel-listings');
    for (const task of tasks) {
      const { error: uploadError } = await bucket.upload(task.storagePath, task.file, { contentType: task.file.type, upsert: true });
      if (uploadError) throw uploadError;
      const { error: metadataError } = await supabase.from('hostel_room_media').upsert(
        { room_id: task.roomId, media_type: task.mediaType, storage_path: task.storagePath },
        { onConflict: 'storage_path', ignoreDuplicates: true },
      );
      if (metadataError) throw metadataError;
      setPendingMedia((current) => current.filter((item) => item.id !== task.id));
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError('');
    if (!supabaseReady || !supabase) return setError('Supabase is not configured.');
    if (freeRoomCheckError) return setError('Your free-room eligibility could not be confirmed. Refresh the page and try again before paying.');
    if (paymentListingId) {
      if (pendingMedia.length) {
        setBusy(true);
        try { await uploadPendingMedia(pendingMedia); setError(''); }
        catch (failure) { setError(failure instanceof Error ? failure.message : 'Some room photos or video could not be uploaded. Retry before paying.'); }
        finally { setBusy(false); }
        return;
      }
      if (listingFee === 0) {
        setBusy(true);
        try { await submitFreeListing(paymentListingId); setError(''); }
        catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not submit your free room for review.'); }
        finally { setBusy(false); }
        return;
      }
      setCheckout({ listingId: paymentListingId, amountKes: listingFee }); return;
    }
    if (!maps.startsWith('https://www.google.') && !maps.startsWith('https://maps.google.') && !maps.startsWith('https://maps.app.goo.gl/')) return setError('Add a valid Google Maps link beginning with https://.');
    if (!rooms.length || rooms.some((room) => !room.room_number.trim() || Number(room.rent_kes) <= 0 || Number(room.deposit_kes) < 0)) return setError('Add a room number, rent and valid deposit for every room.');
    const uniqueNumbers = rooms.map((room) => room.room_number.trim().toUpperCase());
    if (new Set(uniqueNumbers).size !== uniqueNumbers.length) return setError('Each room number must be unique within this hostel.');
    setBusy(true);
    try {
      const { data: created, error: listingError } = await supabase.rpc('landlord_create_hostel_listing', {
        p_listing: {
          name: name.trim(), area, address: address.trim() || null, google_maps_url: maps.trim(), nearby_landmark: landmark.trim() || null,
          walking_distance_minutes: walking ? Number(walking) : null, house_rules: rules.trim(), provided_items: provided.trim(), rent_inclusions: included.trim(),
        },
        p_rooms: rooms.map((draft) => ({ room_number: draft.room_number.trim().toUpperCase(), room_type: draft.room_type, deposit_kes: Number(draft.deposit_kes), rent_kes: Number(draft.rent_kes), rent_period: draft.rent_period, sharing_capacity: Number(draft.sharing_capacity), availability_status: draft.availability_status, provided_items: draft.provided_items.trim() })),
      });
      if (listingError || !created?.listing_id || !Array.isArray(created.rooms)) throw listingError ?? new Error('Hostel and rooms could not be saved.');
      const completedRooms: { id: string; room: RoomDraft }[] = rooms.map((room, index) => ({ id: created.rooms[index]?.id, room })).filter((entry) => Boolean(entry.id));
      if (completedRooms.length !== rooms.length) throw new Error('Some room records were not returned. Contact support before retrying this listing.');
      const listing = { id: created.listing_id as string };
      const mediaTasks = completedRooms.flatMap(({ id: roomId, room }) => [
        ...room.images.map((file) => ({ file, mediaType: 'image' as const })),
        ...(room.video ? [{ file: room.video, mediaType: 'video' as const }] : []),
      ].map(({ file, mediaType }) => ({
        id: crypto.randomUUID(), roomId, file, mediaType,
        storagePath: `${userId}/${listing.id}/${roomId}/${crypto.randomUUID()}-${safeName(file.name)}`,
      })));
      setPaymentListingId(listing.id);
      setPendingMedia(mediaTasks);
      await uploadPendingMedia(mediaTasks);
      if (listingFee === 0) await submitFreeListing(listing.id);
      else setCheckout({ listingId: listing.id, amountKes: listingFee });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Something went wrong while saving this listing.');
    } finally { setBusy(false); }
  };

  return <><div className="listing-modal-backdrop"><section className="listing-modal" role="dialog" aria-modal="true" aria-labelledby="listing-title">
    <header className="listing-form-header"><div><span className="eyebrow">APPROVED LANDLORDS</span><h2 id="listing-title">List a hostel</h2><p>Add the property details, then list each available room by its real room number.</p></div><button type="button" className="listing-close" onClick={onClose} aria-label="Close listing form">×</button></header>
    <form onSubmit={submit} className="listing-form">
      {paymentListingId ? <p className="listing-payment-note">{pendingMedia.length ? `${pendingMedia.length} room photo or video file(s) still need to upload. Retry the upload before continuing.` : 'Your hostel details, rooms, and media are saved. Continue to send the listing for manager review.'}</p> : <>
      <section className="listing-form-section"><h3>Hostel details</h3><div className="listing-form-grid">
        <label>Hostel name<input required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Greenview Hostel" /></label>
        <label>Chuka area<select value={area} onChange={(e) => setArea(e.target.value)}>{areas.map((item) => <option key={item}>{item}</option>)}</select></label>
        <label>Street / directions<input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Optional directions" /></label>
        <label><span className="maps-field-label"><GoogleMapsLogo size={20} /> Google Maps link</span><input required type="url" value={maps} onChange={(e) => setMaps(e.target.value)} placeholder="https://maps.app.goo.gl/..." /></label>
        <label>Nearby landmark<input value={landmark} onChange={(e) => setLandmark(e.target.value)} placeholder="e.g. near the main gate" /></label>
        <label>Approx. walking time to campus (minutes)<input type="number" min="1" max="240" value={walking} onChange={(e) => setWalking(e.target.value)} placeholder="e.g. 12" /></label>
        <label className="listing-full-width">Room sharing rules<textarea required rows={3} value={rules} onChange={(e) => setRules(e.target.value)} placeholder="Quiet hours, visitors, sharing arrangements…" /></label>
        <label>Provided in the room<textarea rows={3} value={provided} onChange={(e) => setProvided(e.target.value)} placeholder="Water, bed, Wi-Fi…" /></label>
        <label>Included in the rent<textarea rows={3} value={included} onChange={(e) => setIncluded(e.target.value)} placeholder="Utilities or services covered by rent…" /></label>
      </div></section>
      <section className="listing-form-section"><div className="room-section-heading"><div><h3>Rooms and prices</h3><p>Use the exact room identifier students will see, such as A001.</p></div><button type="button" className="button button-quiet" onClick={() => setRooms((old) => [...old, blankRoom()])}>＋ Add room</button></div>
        {rooms.map((room, index) => { const isFree = freeRoomEligible && index === 0; return <article className="room-draft-card" key={index}><div className="room-draft-title"><strong>Room {index + 1} · {isFree ? 'FREE' : 'KSh 200 listing fee'}</strong>{rooms.length > 1 && <button type="button" onClick={() => setRooms((old) => old.filter((_, i) => i !== index))}>Remove</button>}</div>
          <div className="listing-form-grid"><label>Room number<input required value={room.room_number} onChange={(e) => updateRoom(index, { room_number: e.target.value })} placeholder="A001" /></label><label>Room type<select value={room.room_type} onChange={(e) => updateRoom(index, { room_type: e.target.value })}>{roomTypes.map((item) => <option key={item}>{item}</option>)}</select></label>
            <label>Rent (KSh)<input required type="number" min="1" value={room.rent_kes} onChange={(e) => updateRoom(index, { rent_kes: e.target.value })} /></label><label>Rent period<select value={room.rent_period} onChange={(e) => updateRoom(index, { rent_period: e.target.value as RoomDraft['rent_period'] })}><option value="monthly">Per month</option><option value="semester">Per semester</option></select></label>
            <label>Deposit (KSh)<input required type="number" min="0" value={room.deposit_kes} onChange={(e) => updateRoom(index, { deposit_kes: e.target.value })} /></label><label>Sharing capacity<input required type="number" min="1" max="12" value={room.sharing_capacity} onChange={(e) => updateRoom(index, { sharing_capacity: e.target.value })} /></label>
            <label className="listing-full-width">Items provided in this specific room<textarea rows={2} value={room.provided_items} onChange={(e) => updateRoom(index, { provided_items: e.target.value })} placeholder="e.g. Bed, mattress, desk, Wi-Fi router" /></label>
            <label>Current room status<select value={room.availability_status} onChange={(e) => updateRoom(index, { availability_status: e.target.value as RoomDraft['availability_status'] })}><option value="available">Available for booking</option><option value="occupied">Already occupied</option><option value="unavailable">Not currently available</option></select></label>
            <label className="listing-full-width">Room photos · up to 5<input type="file" accept="image/*" multiple onChange={(e) => chooseImages(index, e.target.files)} /><small>{room.images.length} photo{room.images.length === 1 ? '' : 's'} selected, max 10 MB each.</small></label>
            <label className="listing-full-width">Walkthrough video · optional, one per room<input type="file" accept="video/*" onChange={(e) => chooseVideo(index, e.target.files?.[0])} /><small>{room.video ? room.video.name : 'Max 50 MB.'}</small></label>
          </div></article>; })}
      </section> </>}
      <aside className={`listing-fee-total${freeRoomEligible ? ' listing-fee-free' : ''}`}><span>Listing fee</span><strong>{checkingFreeRoom ? 'Checking…' : freeRoomCheckError ? 'Unable to check' : `KSh ${listingFee.toLocaleString('en-KE')}`}</strong><small>{checkingFreeRoom ? 'Checking whether your one-time free room is available…' : freeRoomCheckError ? 'We will not start a charge until the free-room status is confirmed.' : freeRoomEligible ? `Your one-time free room is available. ${rooms.length === 1 ? 'This room is free.' : `1 room is free; ${rooms.length - 1} additional room(s) × KSh 200 = KSh ${listingFee.toLocaleString('en-KE')}.`}` : `Your free room was allocated to ${freeRoomHostel || 'a previous hostel listing'}. This submission has ${rooms.length} chargeable room(s) × KSh 200 = KSh ${listingFee.toLocaleString('en-KE')}.`} {listingFee > 0 ? 'Pesapal checkout is required before manager review.' : 'Submit to send the free room to the manager for review.'}</small></aside>
      {error && <p className="form-error" role="alert">{error}</p>}
      <footer className="listing-form-actions"><button type="button" className="button button-quiet" onClick={onClose} disabled={busy}>Close</button><button type="submit" className="button button-dark" disabled={busy || checkingFreeRoom || Boolean(freeRoomCheckError)}>{busy ? pendingMedia.length ? 'Uploading room media…' : 'Submitting listing…' : pendingMedia.length ? `Retry ${pendingMedia.length} media upload${pendingMedia.length === 1 ? '' : 's'} →` : paymentListingId ? `Continue to ${listingFee ? `pay KSh ${listingFee.toLocaleString('en-KE')}` : 'submit free room'} →` : checkingFreeRoom ? 'Checking free-room status…' : listingFee ? `Continue to pay KSh ${listingFee.toLocaleString('en-KE')} →` : 'Submit free room for review →'}</button></footer>
    </form>
  </section></div>{checkout && <PesapalCheckout title="Hostel listing fee" description="This listing will be sent to the accommodation manager after Pesapal confirms payment." amountKes={checkout.amountKes} phoneNumber={landlordPhone} onStartCheckout={beginPaidCheckout} onClose={() => setCheckout(null)} />}</>;
}