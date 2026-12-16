import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { supabase } from '../lib/supabase';

type Room = {
  room_id: string; hostel_id: string; hostel_name: string; listing_status: string; area: string; landlord_name: string;
  room_number: string; room_type: string; rent_kes: number; rent_period: string; deposit_kes: number;
  sharing_capacity: number; availability_status: string; resident_count: number; resident_names: string;
  registration_numbers: string; rent_due_kes: number; rent_status: string;
};
const money = (amount: number) => `KSh ${amount.toLocaleString('en-KE')}`;

export default function AdminRoomInventory() {
  const [rooms, setRooms] = useState<Room[]>([]);
  const [search, setSearch] = useState('');
  const [availability, setAvailability] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searched, setSearched] = useState('');
  const [searchedAvailability, setSearchedAvailability] = useState('all');

  const load = useCallback(async (term = '', status = 'all') => {
    if (!supabase) { setError('Supabase is not configured.'); setLoading(false); return; }
    setLoading(true); setError('');
    const { data, error: queryError } = await supabase.rpc('admin_room_inventory', { p_search: term, p_availability: status });
    if (queryError) { setError(`${queryError.message}. Confirm the admin room inventory migration is applied.`); setRooms([]); }
    else setRooms((data ?? []) as Room[]);
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);
  const groups = useMemo(() => rooms.reduce<Record<string, Room[]>>((result, room) => { (result[room.hostel_id] ??= []).push(room); return result; }, {}), [rooms]);
  const totals = useMemo(() => ({ rooms: rooms.length, occupied: rooms.filter((room) => room.resident_count > 0).length, vacant: rooms.filter((room) => room.resident_count === 0).length, due: rooms.filter((room) => room.rent_due_kes > 0).length }), [rooms]);
  const submit = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); const term = search.trim(); setSearched(term); setSearchedAvailability(availability); void load(term, availability); };

  return <section className="admin-room-inventory">
    <div className="admin-inventory-heading"><div><span className="eyebrow">PROPERTY OVERVIEW</span><h2>Room inventory</h2><p>See room availability, current residents and rent balances across the hostels.</p></div><button className="button button-quiet" type="button" onClick={() => void load(searched, searchedAvailability)}>Refresh rooms</button></div>
    <div className="admin-inventory-stats"><article><span>Total rooms</span><strong>{loading ? '—' : totals.rooms}</strong></article><article><span>Rooms with residents</span><strong>{loading ? '—' : totals.occupied}</strong></article><article><span>Vacant rooms</span><strong>{loading ? '—' : totals.vacant}</strong></article><article><span>Rooms with rent due</span><strong>{loading ? '—' : totals.due}</strong></article></div>
    <form className="admin-inventory-filters" onSubmit={submit}><label><span>Search hostel, room, landlord or student</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="e.g. Marine, A001, student name or registration" /></label><label><span>Room availability</span><select value={availability} onChange={(event) => setAvailability(event.target.value)}><option value="all">All room statuses</option><option value="available">Available</option><option value="reserved">Reserved</option><option value="occupied">Occupied</option><option value="unavailable">Unavailable</option><option value="maintenance">Maintenance</option></select></label><button className="button button-dark" disabled={loading}>{loading ? 'Loading…' : 'Apply filters'}</button></form>
    {error && <p className="form-error" role="alert">{error}</p>}
    {!loading && !error && rooms.length === 0 && <div className="staff-empty"><strong>No rooms match these filters</strong><p>Try another area, room number or student registration.</p></div>}
    <div className="admin-hostel-inventory-list">{Object.entries(groups).map(([hostelId, hostelRooms]) => { const first = hostelRooms[0]; return <section className="admin-hostel-inventory" key={hostelId}>
      <header><div><span className="eyebrow">{first.area} · {first.listing_status.replaceAll('_',' ')}</span><h3>{first.hostel_name}</h3><p>Landlord · {first.landlord_name}</p></div><span className="admin-room-count">{hostelRooms.length} {hostelRooms.length === 1 ? 'room' : 'rooms'}</span></header>
      <div className="admin-inventory-table-wrap"><table className="admin-inventory-table"><thead><tr><th>Room</th><th>Availability</th><th>Rent & deposit</th><th>Occupants</th><th>Rent tracker</th></tr></thead><tbody>{hostelRooms.map((room) => <tr key={room.room_id}>
        <td data-label="Room"><strong className="admin-room-number">{room.room_number}</strong><small className="admin-room-type">{room.room_type}</small></td>
        <td data-label="Availability"><span className={`listing-status status-${room.availability_status}`}>{room.availability_status.replaceAll('_',' ')}</span></td>
        <td data-label="Rent & deposit"><strong>{money(room.rent_kes)} <small>/ {room.rent_period === 'monthly' ? 'month' : 'semester'}</small></strong><span className="admin-table-deposit">Deposit {money(room.deposit_kes)}</span></td>
        <td data-label="Occupants"><div className="admin-table-occupancy"><strong>{room.resident_count} <small>of {room.sharing_capacity}</small></strong><span className="admin-occupancy-track"><i style={{ width: `${Math.min(100, room.resident_count / Math.max(1, room.sharing_capacity) * 100)}%` }}/></span></div>{room.resident_count > 0 ? <div className="admin-table-residents"><span>{room.resident_names}</span><small>{room.registration_numbers}</small></div> : <span className="admin-table-vacant">No resident linked</span>}</td>
        <td data-label="Rent tracker"><span className={`admin-rent-status ${room.rent_due_kes > 0 ? 'is-due' : room.resident_count > 0 ? 'is-clear' : ''}`}>{room.rent_status}</span>{room.rent_due_kes > 0 && <strong className="admin-table-due">{money(room.rent_due_kes)} due</strong>}</td>
      </tr>)}</tbody></table></div>
    </section>; })}</div>
  </section>;
}
