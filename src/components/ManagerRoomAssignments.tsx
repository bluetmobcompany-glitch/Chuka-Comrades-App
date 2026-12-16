import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { supabase } from '../lib/supabase';

type Assignment = {
  assignment_id: string;
  student_name: string;
  registration_number: string;
  student_phone: string | null;
  student_whatsapp: string | null;
  hostel_name: string;
  area: string;
  room_number: string;
  assignment_status: string;
  start_date: string;
  landlord_name: string;
  landlord_phone: string | null;
};

export default function ManagerRoomAssignments() {
  const [items, setItems] = useState<Assignment[]>([]);
  const [term, setTerm] = useState('');
  const [appliedTerm, setAppliedTerm] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async (search: string) => {
    if (!supabase) { setError('Supabase is not configured.'); setLoading(false); return; }
    setLoading(true); setError('');
    const { data, error: queryError } = await supabase.rpc('manager_room_assignments', { search_text: search.trim() });
    if (queryError) { setError(`${queryError.message}. Apply the manager room assignments migration and confirm you are signed in to the approved manager account.`); setItems([]); }
    else setItems((data ?? []) as Assignment[]);
    setLoading(false);
  }, []);

  useEffect(() => { void load(''); }, [load]);
  const submit = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); setAppliedTerm(term.trim()); void load(term); };

  return <section className="manager-room-assignments">
    <header className="manager-room-assignments-head"><div><span className="eyebrow">STUDENT ACCOMMODATION</span><h2>Room assignments</h2><p>Find where a student is staying and see room invitations awaiting confirmation.</p></div><button className="button button-quiet" type="button" onClick={() => void load(appliedTerm)}>Refresh</button></header>
    <form className="manager-room-search" onSubmit={submit}><label><span>Search student, registration, hostel, room or landlord</span><input value={term} onChange={(event) => setTerm(event.target.value)} placeholder="e.g. Jane, REG123, Marine or A001" /></label><button className="button button-dark" disabled={loading}>{loading ? 'Searching…' : 'Search'}</button></form>
    {error && <p className="form-error" role="alert">{error}</p>}
    {!loading && !error && items.length === 0 && <div className="staff-empty"><strong>No room assignments found</strong><p>{appliedTerm ? 'Try a different name, registration number, hostel or room.' : 'Active resident assignments and pending student confirmations will appear here.'}</p></div>}
    <div className="manager-room-assignment-list" aria-live="polite">{items.map((item) => <article className="manager-room-assignment-card" key={item.assignment_id}>
      <div className="manager-room-student"><strong>{item.student_name}</strong><small>Registration · {item.registration_number}</small><small>{item.student_phone || 'No phone'}{item.student_whatsapp ? ` · WhatsApp ${item.student_whatsapp}` : ''}</small></div>
      <div className="manager-room-place"><strong>{item.hostel_name} · Room {item.room_number}</strong><small>{item.area} · Landlord {item.landlord_name}{item.landlord_phone ? ` · ${item.landlord_phone}` : ''}</small><small>{item.assignment_status === 'active' ? 'Resident since' : 'Invitation sent'} {new Date(`${item.start_date}T00:00:00`).toLocaleDateString('en-KE')}</small></div>
      <span className={`listing-status status-${item.assignment_status}`}>{item.assignment_status === 'invited' ? 'awaiting student confirmation' : 'active resident'}</span>
    </article>)}</div>
  </section>;
}
