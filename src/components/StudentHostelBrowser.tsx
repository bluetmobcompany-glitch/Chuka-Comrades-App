import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import { supabase } from '../lib/supabase';
import { GoogleMapsLogo } from './BrandLogos';

type Filters = { area: string; roomType: string; minPrice: string; maxPrice: string; rentPeriod: string; distance: string; facilities: string[] };
type Media = { id: string; media_type: string; storage_path: string };
type Room = { id: string; room_number: string; room_type: string; deposit_kes: number; rent_kes: number; rent_period: string; sharing_capacity: number; availability_status: string; hostel_room_media: Media[] };
type Hostel = { id: string; name: string; area: string; address: string | null; google_maps_url: string | null; nearby_landmark: string | null; walking_distance_minutes: number | null; house_rules: string; provided_items: string; rent_inclusions: string; hostel_rooms: Room[] };
type Props = { user: User; filters: Filters; onClose: () => void };

export default function StudentHostelBrowser({ user, filters, onClose }: Props) {
  const [hostels, setHostels] = useState<Hostel[]>([]); const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [sent, setSent] = useState('');
  const [bookingRoom, setBookingRoom] = useState(''); const [groupSize, setGroupSize] = useState('1'); const [groupRegistrations, setGroupRegistrations] = useState(''); const [startDate, setStartDate] = useState(''); const [message, setMessage] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => {
    let current = true;
    const load = async () => {
      if (!supabase) { setError('Accommodation search is not connected.'); setLoading(false); return; }
      const { error: expiryError } = await supabase.rpc('student_release_expired_room_reservations');
      if (!current) return;
      if (expiryError) { setError(expiryError.message); setLoading(false); return; }
      const { data, error: queryError } = await supabase.from('hostel_listings').select('id,name,area,address,google_maps_url,nearby_landmark,walking_distance_minutes,house_rules,provided_items,rent_inclusions,hostel_rooms(id,room_number,room_type,deposit_kes,rent_kes,rent_period,sharing_capacity,availability_status,hostel_room_media(id,media_type,storage_path))').eq('listing_status','approved').order('name');
      if (!current) return;
      if (queryError) setError(queryError.message); else setHostels((data ?? []) as Hostel[]);
      setLoading(false);
    };
    void load(); return () => { current = false; };
  }, []);
  const visibleHostels = useMemo(() => hostels.map((hostel) => ({ ...hostel, rooms: (hostel.hostel_rooms ?? []).filter((room) => {
    if (room.availability_status !== 'available') return false;
    if (filters.roomType && room.room_type !== filters.roomType) return false;
    if (filters.rentPeriod && room.rent_period !== filters.rentPeriod) return false;
    if (filters.minPrice && room.rent_kes < Number(filters.minPrice)) return false;
    if (filters.maxPrice && room.rent_kes > Number(filters.maxPrice)) return false;
    const minutes = hostel.walking_distance_minutes ?? 0;
    if (filters.distance === '0-1' && minutes > 15) return false;
    if (filters.distance === '1-2' && (minutes < 15 || minutes > 30)) return false;
    if (filters.distance === '2-5' && (minutes < 30 || minutes > 75)) return false;
    if (filters.distance === '5+' && minutes < 75) return false;
    const description = `${hostel.provided_items ?? ''} ${hostel.rent_inclusions ?? ''}`.toLowerCase();
    if (filters.facilities.some((item) => !description.includes(item.toLowerCase()))) return false;
    return true;
  }) })).filter((hostel) => (!filters.area || hostel.area === filters.area) && hostel.rooms.length > 0), [filters, hostels]);

  const requestRoom = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError(''); setSent('');
    if (!supabase) return setError('Booking requests are not connected.');
    setBusy(true);
    const registrationNumbers = groupRegistrations.split(/[\n,;]+/).map((value) => value.trim()).filter(Boolean);
    if (registrationNumbers.length !== Number(groupSize) - 1) { setBusy(false); return setError('Enter one registration number for every other student in the group. Do not include your own.'); }
    const { error: bookingError } = await supabase.rpc('student_request_whole_room_group', { p_room_id: bookingRoom, p_occupants_count: Number(groupSize), p_requested_start: startDate, p_message: message.trim() || null, p_registration_numbers: registrationNumbers });
    if (bookingError) setError(bookingError.message);
    else { setSent('Your group request was sent. Each invited student must accept before the landlord can reserve the room; the deposit must then be paid.'); setBookingRoom(''); setGroupRegistrations(''); setMessage(''); }
    setBusy(false);
  };

  return <div className="listing-modal-backdrop student-browser-backdrop"><section className="student-browser-modal" role="dialog" aria-modal="true" aria-labelledby="student-browser-title">
    <header className="listing-form-header"><div><span className="eyebrow">CHUKA COMRADES · OFF-CAMPUS HOSTELS</span><h2 id="student-browser-title">Rooms available in Chuka</h2><p>Real room numbers from approved hostel listings. Send a request to book the entire room together.</p></div><button className="listing-close" type="button" onClick={onClose} aria-label="Close room search">×</button></header>
    <div className="student-browser-content">{error && <p className="form-error" role="alert">{error}</p>}{sent && <p className="staff-success" role="status">{sent}</p>}
      {loading ? <div className="staff-empty">Searching approved rooms…</div> : visibleHostels.length === 0 ? <div className="staff-empty"><strong>No available rooms match those filters</strong><p>Try a wider rent range, another area or fewer facilities.</p></div> : <div className="student-hostel-results">{visibleHostels.map((hostel) => <article className="student-hostel-result" key={hostel.id}>
        <div className="student-hostel-result-head"><div><span className="eyebrow">{hostel.area}</span><h3>{hostel.name}</h3><p>{hostel.address || hostel.nearby_landmark || 'Chuka University area'}{hostel.walking_distance_minutes ? ` · about ${hostel.walking_distance_minutes} min walk` : ''}</p></div>{hostel.google_maps_url && <a className="landlord-hostel-map maps-brand-link" href={hostel.google_maps_url} target="_blank" rel="noreferrer"><GoogleMapsLogo size={24} /><span>Open map</span><b>↗</b></a>}</div>
        <div className="student-room-results">{hostel.rooms.map((room) => {
          const cover = room.hostel_room_media?.find((item) => item.media_type === 'image');
          const coverUrl = cover && supabase ? supabase.storage.from('hostel-listings').getPublicUrl(cover.storage_path).data.publicUrl : '';
          const photos = (room.hostel_room_media ?? []).filter((item) => item.media_type === 'image');
          const video = room.hostel_room_media?.find((item) => item.media_type === 'video');
          const videoUrl = video && supabase ? supabase.storage.from('hostel-listings').getPublicUrl(video.storage_path).data.publicUrl : '';
          const allPhotoUrls = photos.map((item) => supabase ? supabase.storage.from('hostel-listings').getPublicUrl(item.storage_path).data.publicUrl : '').filter(Boolean);
          return <article className="student-room-result" key={room.id}>
            <div className="student-room-gallery">{coverUrl ? <img className="student-room-cover" src={coverUrl} alt={`${hostel.name}, room ${room.room_number}`} /> : <div className="student-room-cover student-room-no-image"><img src={`${import.meta.env.BASE_URL}hostel-logo.png`} alt=""/><span>Room photos coming soon</span></div>}
              {allPhotoUrls.length > 1 && <div className="student-room-thumbnails" aria-label="More room photos">{allPhotoUrls.slice(1).map((url, index) => <a href={url} target="_blank" rel="noreferrer" key={url} aria-label={`Open room photo ${index + 2}`}><img src={url} alt={`${room.room_number}, photo ${index + 2}`} loading="lazy"/></a>)}</div>}
              {videoUrl && <details className="student-room-video"><summary><span>▶</span> Watch room walkthrough</summary><video controls preload="metadata" playsInline src={videoUrl}>Your browser does not support this video.</video></details>}
            </div>
            <div className="student-room-copy"><div className="student-room-topline"><div><span className="room-number-label">ROOM {room.room_number}</span><h4>{room.room_type}</h4></div><span className="room-available-pill"><i/> Available</span></div>
              <strong className="student-room-rent">KSh {room.rent_kes.toLocaleString('en-KE')} <small>/ {room.rent_period === 'monthly' ? 'month' : 'semester'}</small></strong>
              <div className="student-room-facts"><span><small>Deposit</small><strong>KSh {room.deposit_kes.toLocaleString('en-KE')}</strong></span><span><small>Room capacity</small><strong>{room.sharing_capacity} {room.sharing_capacity === 1 ? 'person' : 'people'}</strong></span><span><small>Walk to campus</small><strong>{hostel.walking_distance_minutes ? `~${hostel.walking_distance_minutes} min` : 'Ask landlord'}</strong></span></div>
              {(hostel.provided_items || hostel.rent_inclusions) && <p className="student-room-inclusions"><b>In the room</b>{hostel.provided_items || 'Details available on request'}{hostel.rent_inclusions && <><i> · </i><b>Rent includes</b> {hostel.rent_inclusions}</>}</p>}
              {(hostel.house_rules || hostel.nearby_landmark) && <details className="student-room-house-details"><summary>House details and sharing rules</summary><p>{hostel.house_rules || 'Ask the landlord about house rules.'}</p>{hostel.nearby_landmark && <small>Nearby: {hostel.nearby_landmark}</small>}</details>}
              <button className="button button-dark student-room-request-button" type="button" onClick={() => { setBookingRoom(room.id); setGroupSize('1'); }}>Request this whole room <span>→</span></button>
            {bookingRoom === room.id && <form className="student-room-request-form" onSubmit={(event) => void requestRoom(event)}><strong>Request {room.room_number} as one group</strong><label>Number of students in your group<input required type="number" min="1" max={room.sharing_capacity} value={groupSize} onChange={(event) => setGroupSize(event.target.value)} /></label>{Number(groupSize)>1 && <label>Other students’ registration numbers<textarea required rows={3} value={groupRegistrations} onChange={(event) => setGroupRegistrations(event.target.value)} placeholder="One registration number per line. Do not include yours." /><small>Every invited student must have a Chuka Comrades student account and accept before the landlord can reserve this room.</small></label>}<label>Planned move-in date<input required type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} /></label><label>Note to landlord<textarea rows={2} value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Add a question or note" /></label><div><button type="button" className="button button-quiet" onClick={() => setBookingRoom('')}>Cancel</button><button className="button button-green" disabled={busy}>{busy ? 'Sending…' : 'Send booking request'}</button></div></form>}
            </div>
          </article>;
        })}</div>
      </article>)}</div>}
    </div>
    <footer className="student-browser-footer"><span>Signed in as {user.email}</span><button className="button button-quiet" onClick={onClose}>Close search</button></footer>
  </section></div>;
}
