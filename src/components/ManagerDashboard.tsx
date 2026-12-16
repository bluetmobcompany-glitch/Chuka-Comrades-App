import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import type { FormEvent } from 'react';
import { supabase, supabaseReady } from '../lib/supabase';
import UserProfileMenu from './UserProfileMenu';
import { GoogleMapsLogo } from './BrandLogos';
import ManagerIssuePanel from './ManagerIssuePanel';
import ManagerPaymentCasesPanel from './ManagerPaymentCasesPanel';
import ManagerRoomAssignments from './ManagerRoomAssignments';

type Props = { user: User; onSignOut: () => void };
type Review = {
  user_id: string;
  full_name: string;
  phone: string;
  whatsapp: string;
  selfie_path: string;
  id_front_path: string;
  id_back_path: string;
  ownership_proof_path: string;
  created_at: string;
};
type DocumentLinks = Record<string, string>;
type DirectoryResult = { entity_type: 'student' | 'landlord' | 'hostel'; entity_id: string; display_name: string; email: string | null; identifier: string | null; summary: string | null; phone: string | null; whatsapp: string | null; status: string | null; area: string | null; google_maps_url: string | null; avatar_path: string | null };
type HostelReviewRoom = { id: string; room_number: string; room_type: string; deposit_kes: number; rent_kes: number; rent_period: string; sharing_capacity: number };
type HostelReview = { id: string; landlord_user_id: string; name: string; area: string; address: string | null; google_maps_url: string | null; nearby_landmark: string | null; walking_distance_minutes: number | null; house_rules: string; provided_items: string; rent_inclusions: string; created_at: string; hostel_rooms: HostelReviewRoom[] };

const documentNames: Array<[keyof Pick<Review, 'selfie_path' | 'id_front_path' | 'id_back_path' | 'ownership_proof_path'>, string]> = [
  ['selfie_path', 'Selfie'], ['id_front_path', 'ID · front'], ['id_back_path', 'ID · back'], ['ownership_proof_path', 'Ownership proof'],
];

export default function ManagerDashboard({ user, onSignOut }: Props) {
  const [reviews, setReviews] = useState<Review[]>([]);
  const [links, setLinks] = useState<DocumentLinks>({});
  const [rejectionNote, setRejectionNote] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [searchText, setSearchText] = useState('');
  const [searchType, setSearchType] = useState('all');
  const [searchResults, setSearchResults] = useState<DirectoryResult[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [searchPerformed, setSearchPerformed] = useState(false);
  const [hostelReviews, setHostelReviews] = useState<HostelReview[]>([]);
  const [hostelPhotos, setHostelPhotos] = useState<Record<string, string[]>>({});
  const [hostelVideos, setHostelVideos] = useState<Record<string, string>>({});
  const [hostelNotes, setHostelNotes] = useState<Record<string, string>>({});
  const [hostelBusyId, setHostelBusyId] = useState('');
  const [hostelError, setHostelError] = useState('');
  const [hostelMessage, setHostelMessage] = useState('');

  const loadReviews = useCallback(async () => {
    if (!supabaseReady || !supabase) {
      setError('Supabase is not configured for this app.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    const { data, error: queryError } = await supabase.from('landlord_profiles')
      .select('user_id, full_name, phone, whatsapp, selfie_path, id_front_path, id_back_path, ownership_proof_path, created_at')
      .eq('verification_status', 'pending').order('created_at', { ascending: true });
    if (queryError) {
      setError(`${queryError.message}. Confirm the landlord review migration is applied and this is the approved manager account.`);
      setReviews([]);
      setLoading(false);
      return;
    }
    const items = (data ?? []) as Review[];
    setReviews(items);
    const allPaths = items.flatMap((item) => documentNames.map(([key]) => item[key]));
    if (allPaths.length) {
      const { data: signed, error: signedError } = await supabase.storage.from('landlord-verification').createSignedUrls(allPaths, 600);
      if (signedError) setError(`Could not open verification documents: ${signedError.message}`);
      else {
        const urlMap: DocumentLinks = {};
        for (const item of signed ?? []) if (item.path && item.signedUrl) urlMap[item.path] = item.signedUrl;
        setLinks(urlMap);
      }
    } else setLinks({});
    setLoading(false);
  }, []);

  useEffect(() => { void loadReviews(); }, [loadReviews]);

  const loadHostelReviews = useCallback(async () => {
    if (!supabase) return setHostelError('Supabase is not configured.');
    const { data, error: queryError } = await supabase.from('hostel_listings')
      .select('id, landlord_user_id, name, area, address, google_maps_url, nearby_landmark, walking_distance_minutes, house_rules, provided_items, rent_inclusions, created_at, hostel_rooms(id, room_number, room_type, deposit_kes, rent_kes, rent_period, sharing_capacity)')
      .eq('listing_status', 'pending').order('created_at', { ascending: true });
    if (queryError) { setHostelError(queryError.message); return; }
    const listings = (data ?? []) as HostelReview[];
    setHostelReviews(listings); setHostelError('');
    const roomIds = listings.flatMap((item) => item.hostel_rooms.map((room) => room.id));
    if (!roomIds.length) { setHostelPhotos({}); setHostelVideos({}); return; }
    const { data: media } = await supabase.from('hostel_room_media').select('room_id, storage_path, media_type').in('room_id', roomIds);
    const photos: Record<string, string[]> = {};
    const videos: Record<string, string> = {};
    for (const item of media ?? []) {
      const url = supabase.storage.from('hostel-listings').getPublicUrl(item.storage_path).data.publicUrl;
      if (item.media_type === 'image') photos[item.room_id] = [...(photos[item.room_id] ?? []), url];
      else videos[item.room_id] = url;
    }
    setHostelPhotos(photos); setHostelVideos(videos);
  }, []);

  useEffect(() => { void loadHostelReviews(); }, [loadHostelReviews]);

  const decideHostel = async (item: HostelReview, decision: 'approved' | 'rejected') => {
    if (!supabase) return;
    const note = hostelNotes[item.id]?.trim() ?? '';
    if (decision === 'rejected' && !note) { setHostelError('Add a short reason before rejecting a hostel listing.'); return; }
    setHostelBusyId(item.id); setHostelError(''); setHostelMessage('');
    const { error: updateError } = await supabase.from('hostel_listings').update({ listing_status: decision, listing_review_note: decision === 'rejected' ? note : null, listing_reviewed_at: new Date().toISOString(), listing_reviewed_by: user.email, updated_at: new Date().toISOString() }).eq('id', item.id).eq('listing_status', 'pending');
    if (updateError) setHostelError(`Could not save the hostel review: ${updateError.message}`);
    else { setHostelMessage(`${item.name} has been ${decision}.`); await loadHostelReviews(); }
    setHostelBusyId('');
  };

  const searchDirectory = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const term = searchText.trim();
    if (term.length < 2) { setSearchError('Enter at least two characters to search.'); return; }
    if (!supabase) { setSearchError('Supabase is not configured for this app.'); return; }
    setSearchLoading(true);
    setSearchError('');
    setSearchPerformed(true);
    const { data, error: queryError } = await supabase.rpc('manager_directory_search', { search_text: term, entity_filter: searchType });
    if (queryError) {
      setSearchResults([]);
      setSearchError(`${queryError.message}. Confirm the directory-search migration is applied and you are signed in with the approved manager email.`);
    } else setSearchResults((data ?? []) as DirectoryResult[]);
    setSearchLoading(false);
  };

  const decide = async (item: Review, decision: 'approved' | 'rejected') => {
    if (!supabase) return;
    const note = rejectionNote[item.user_id]?.trim() ?? '';
    if (decision === 'rejected' && !note) {
      setError('Add a short reason before rejecting an application.');
      return;
    }
    setBusyId(item.user_id);
    setError('');
    setMessage('');
    const now = new Date().toISOString();
    const { error: updateError } = await supabase.from('landlord_profiles').update({
      verification_status: decision,
      reviewer_note: decision === 'rejected' ? note : null,
      reviewed_at: now,
      reviewed_by: user.email,
      updated_at: now,
    }).eq('user_id', item.user_id).eq('verification_status', 'pending');
    if (updateError) setError(`Could not save the review: ${updateError.message}`);
    else {
      setMessage(`${item.full_name} has been ${decision}.`);
      await loadReviews();
    }
    setBusyId('');
  };

  return <main className="staff-page">
    <header className="staff-header"><a className="brand" href={`${import.meta.env.BASE_URL}`}><span className="brand-mark"><img src={`${import.meta.env.BASE_URL}hostel-logo.png`} alt="Chuka Hostel" /></span><span className="brand-name">chuka<span>comrades</span><small>ACCOMMODATION</small></span></a><div className="staff-account"><span><small>Accommodation manager</small><strong>{user.email}</strong></span><UserProfileMenu user={user} role="manager" onSignOut={onSignOut} /></div></header>
    <section className="staff-content"><span className="eyebrow">LANDLORD VERIFICATION</span><h1>Review applications.</h1><p className="staff-lead">Check each landlord’s identity and ownership documents. Approve verified accounts or reject with a reason so they can correct and resubmit.</p>
      <section className="directory-search"><div><span className="eyebrow">MANAGER DIRECTORY</span><h2>Find a student, landlord, or hostel.</h2><p>Search by student name or registration number, landlord name or phone, or hostel name and area.</p></div>
        <form className="directory-search-form" onSubmit={(event) => void searchDirectory(event)}><label className="directory-search-input"><span aria-hidden="true">⌕</span><input value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder="Name, registration number, phone, hostel…" aria-label="Search students landlords and hostels" /></label><select value={searchType} onChange={(event) => setSearchType(event.target.value)} aria-label="Search category"><option value="all">All records</option><option value="student">Students</option><option value="landlord">Landlords</option><option value="hostel">Hostels</option></select><button className="button button-dark" disabled={searchLoading}>{searchLoading ? 'Searching…' : 'Search'} <span>→</span></button></form>
        {searchError && <p className="form-error" role="alert">{searchError}</p>}
        {searchPerformed && !searchLoading && !searchError && searchResults.length === 0 && <div className="directory-empty">No matching records found.</div>}
        {searchResults.length > 0 && <div className="directory-results" aria-live="polite">{searchResults.map((result) => { const avatar = result.avatar_path && supabase ? supabase.storage.from('user-avatars').getPublicUrl(result.avatar_path).data.publicUrl : ''; return <article className="directory-result" key={`${result.entity_type}-${result.entity_id}`}><span className={`directory-avatar directory-avatar-${result.entity_type}`}>{avatar ? <img src={avatar} alt="" /> : result.display_name.slice(0, 1).toUpperCase()}</span><div className="directory-main"><span className="directory-kind">{result.entity_type}</span><strong>{result.display_name}</strong>{result.email && <small className="directory-email"><span aria-hidden="true">✉</span> {result.email}</small>}<small>{result.identifier}{result.area ? ` · ${result.area}` : ''}</small><p>{result.summary}</p>{result.phone && <small>Phone: {result.phone}{result.whatsapp ? ` · WhatsApp: ${result.whatsapp}` : ''}</small>}</div><div className="directory-status">{result.status && <span>{result.status.replaceAll('_', ' ')}</span>}{result.google_maps_url && <a className="maps-brand-link" href={result.google_maps_url} target="_blank" rel="noreferrer"><GoogleMapsLogo size={20} /><span>Open map</span><b>↗</b></a>}</div></article>; })}</div>}
      </section>
      <div className="staff-queue-summary"><span className="queue-count">{reviews.length}</span><span><strong>Pending applications</strong><small>Oldest applications appear first</small></span><button className="button button-quiet" onClick={() => void loadReviews()}>Refresh</button></div>
      {error && <p className="form-error" role="alert">{error}</p>}{message && <p className="staff-success" role="status">{message}</p>}
      {loading ? <p className="staff-empty">Loading applications…</p> : reviews.length === 0 ? <div className="staff-empty"><strong>No pending landlord applications</strong><p>New applications will appear here when landlords submit their profiles.</p></div> : <div className="review-list">{reviews.map((item) => <article className="review-card" key={item.user_id}>
        <div className="review-card-head"><div><span className="pending-pill">Pending review</span><h2>{item.full_name}</h2><p>{item.phone} · WhatsApp {item.whatsapp}</p></div><time dateTime={item.created_at}>Submitted {new Date(item.created_at).toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' })}</time></div>
        <div className="review-documents">{documentNames.map(([key, title]) => { const path = item[key]; const url = links[path]; return <a key={key} className="review-document" href={url ?? '#'} target="_blank" rel="noreferrer" aria-disabled={!url}><span>▧</span><strong>{title}</strong><small>{url ? 'Open secure document ↗' : 'Preparing document…'}</small></a>; })}</div>
        <label className="auth-field review-rejection">Rejection reason (required to reject)<textarea value={rejectionNote[item.user_id] ?? ''} onChange={(event) => setRejectionNote((current) => ({ ...current, [item.user_id]: event.target.value }))} placeholder="Explain what the landlord needs to correct" rows={2} /></label>
        <div className="review-actions"><button className="button button-quiet review-reject" disabled={busyId === item.user_id} onClick={() => void decide(item, 'rejected')}>{busyId === item.user_id ? 'Saving…' : 'Reject and return'}</button><button className="button button-green" disabled={busyId === item.user_id} onClick={() => void decide(item, 'approved')}>{busyId === item.user_id ? 'Saving…' : 'Approve landlord'} <span>✓</span></button></div>
      </article>)}</div>}
      <section className="hostel-review-section"><div className="hostel-review-heading"><div><span className="eyebrow">HOSTEL LISTINGS</span><h2>Review rooms before they go live.</h2><p>One room listing is free per landlord; the fee for additional rooms is KSh 200 per room.</p></div><button className="button button-quiet" onClick={() => void loadHostelReviews()}>Refresh</button></div>
        <div className="staff-queue-summary"><span className="queue-count">{hostelReviews.length}</span><span><strong>Hostels awaiting review</strong><small>Students can see listings after approval.</small></span></div>
        {hostelError && <p className="form-error" role="alert">{hostelError}</p>}{hostelMessage && <p className="staff-success" role="status">{hostelMessage}</p>}
        {hostelReviews.length === 0 ? <div className="staff-empty"><strong>No paid hostels to review</strong><p>Submitted and paid hostel listings will appear here.</p></div> : <div className="review-list">{hostelReviews.map((item) => <article className="review-card hostel-review-card" key={item.id}>
          <div className="review-card-head"><div><span className="pending-pill">Submitted · Pending review</span><h2>{item.name}</h2><p>{item.area}{item.address ? ` · ${item.address}` : ''}</p><p>{item.nearby_landmark || 'Landmark not provided'}{item.walking_distance_minutes ? ` · ${item.walking_distance_minutes} min walk` : ''}</p></div>{item.google_maps_url && <a className="landlord-hostel-map maps-brand-link" href={item.google_maps_url} target="_blank" rel="noreferrer"><GoogleMapsLogo size={22} /><span>Open map</span><b>↗</b></a>}</div>
          <div className="hostel-review-details"><p><strong>Sharing rules</strong><br />{item.house_rules}</p><p><strong>Provided in rooms</strong><br />{item.provided_items || 'Not specified'}</p><p><strong>Included in rent</strong><br />{item.rent_inclusions || 'Not specified'}</p></div>
          <div className="hostel-review-rooms">{item.hostel_rooms.map((room) => <div className="hostel-review-room" key={room.id}><strong>{room.room_number} · {room.room_type}</strong><span>KSh {room.rent_kes.toLocaleString('en-KE')} / {room.rent_period === 'monthly' ? 'month' : 'semester'} · Deposit KSh {room.deposit_kes.toLocaleString('en-KE')} · Sleeps {room.sharing_capacity}</span>{hostelPhotos[room.id]?.length ? <div className="hostel-review-photos">{hostelPhotos[room.id].map((url) => <a href={url} target="_blank" rel="noreferrer" key={url}><img src={url} alt={`${room.room_number} room`} /></a>)}</div> : <small>No room photos supplied</small>}{hostelVideos[room.id] && <video className="hostel-review-video" controls preload="metadata" src={hostelVideos[room.id]}>Walkthrough video</video>}</div>)}</div>
          <label className="auth-field review-rejection">Rejection reason (required to reject)<textarea value={hostelNotes[item.id] ?? ''} onChange={(event) => setHostelNotes((current) => ({ ...current, [item.id]: event.target.value }))} placeholder="Explain what the landlord needs to correct" rows={2} /></label>
          <div className="review-actions"><button className="button button-quiet review-reject" disabled={hostelBusyId === item.id} onClick={() => void decideHostel(item, 'rejected')}>{hostelBusyId === item.id ? 'Saving…' : 'Reject listing'}</button><button className="button button-green" disabled={hostelBusyId === item.id} onClick={() => void decideHostel(item, 'approved')}>{hostelBusyId === item.id ? 'Saving…' : 'Approve listing'} <span>✓</span></button></div>
        </article>)}</div>}
      </section>
      <ManagerRoomAssignments />
      <ManagerPaymentCasesPanel />
      <ManagerIssuePanel />
    </section>
  </main>;
}
