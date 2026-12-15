import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import type { FormEvent } from 'react';
import { supabase, supabaseReady } from '../lib/supabase';
import UserProfileMenu from './UserProfileMenu';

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
        {searchResults.length > 0 && <div className="directory-results" aria-live="polite">{searchResults.map((result) => { const avatar = result.avatar_path && supabase ? supabase.storage.from('user-avatars').getPublicUrl(result.avatar_path).data.publicUrl : ''; return <article className="directory-result" key={`${result.entity_type}-${result.entity_id}`}><span className={`directory-avatar directory-avatar-${result.entity_type}`}>{avatar ? <img src={avatar} alt="" /> : result.display_name.slice(0, 1).toUpperCase()}</span><div className="directory-main"><span className="directory-kind">{result.entity_type}</span><strong>{result.display_name}</strong>{result.email && <small className="directory-email"><span aria-hidden="true">✉</span> {result.email}</small>}<small>{result.identifier}{result.area ? ` · ${result.area}` : ''}</small><p>{result.summary}</p>{result.phone && <small>Phone: {result.phone}{result.whatsapp ? ` · WhatsApp: ${result.whatsapp}` : ''}</small>}</div><div className="directory-status">{result.status && <span>{result.status.replaceAll('_', ' ')}</span>}{result.google_maps_url && <a href={result.google_maps_url} target="_blank" rel="noreferrer">Open map ↗</a>}</div></article>; })}</div>}
      </section>
      <div className="staff-queue-summary"><span className="queue-count">{reviews.length}</span><span><strong>Pending applications</strong><small>Oldest applications appear first</small></span><button className="button button-quiet" onClick={() => void loadReviews()}>Refresh</button></div>
      {error && <p className="form-error" role="alert">{error}</p>}{message && <p className="staff-success" role="status">{message}</p>}
      {loading ? <p className="staff-empty">Loading applications…</p> : reviews.length === 0 ? <div className="staff-empty"><strong>No pending landlord applications</strong><p>New applications will appear here when landlords submit their profiles.</p></div> : <div className="review-list">{reviews.map((item) => <article className="review-card" key={item.user_id}>
        <div className="review-card-head"><div><span className="pending-pill">Pending review</span><h2>{item.full_name}</h2><p>{item.phone} · WhatsApp {item.whatsapp}</p></div><time dateTime={item.created_at}>Submitted {new Date(item.created_at).toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' })}</time></div>
        <div className="review-documents">{documentNames.map(([key, title]) => { const path = item[key]; const url = links[path]; return <a key={key} className="review-document" href={url ?? '#'} target="_blank" rel="noreferrer" aria-disabled={!url}><span>▧</span><strong>{title}</strong><small>{url ? 'Open secure document ↗' : 'Preparing document…'}</small></a>; })}</div>
        <label className="auth-field review-rejection">Rejection reason (required to reject)<textarea value={rejectionNote[item.user_id] ?? ''} onChange={(event) => setRejectionNote((current) => ({ ...current, [item.user_id]: event.target.value }))} placeholder="Explain what the landlord needs to correct" rows={2} /></label>
        <div className="review-actions"><button className="button button-quiet review-reject" disabled={busyId === item.user_id} onClick={() => void decide(item, 'rejected')}>{busyId === item.user_id ? 'Saving…' : 'Reject and return'}</button><button className="button button-green" disabled={busyId === item.user_id} onClick={() => void decide(item, 'approved')}>{busyId === item.user_id ? 'Saving…' : 'Approve landlord'} <span>✓</span></button></div>
      </article>)}</div>}
    </section>
  </main>;
}
