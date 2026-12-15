import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import UserProfileMenu from './UserProfileMenu';
import { supabase, supabaseReady } from '../lib/supabase';
import HostelListingForm from './HostelListingForm';
import LandlordRoomDirectory from './LandlordRoomDirectory';
import LandlordBookingStoragePanel from './LandlordBookingStoragePanel';
import { GoogleMapsLogo } from './BrandLogos';
import LandlordHostelEditor from './LandlordHostelEditor';
import LandlordStudentSupportPanel from './LandlordStudentSupportPanel';

type Props = { user: User; fullName: string; onSignOut: () => void };
type HostelListing = { id: string; name: string; area: string; address: string | null; google_maps_url: string | null; listing_status: string; created_at: string };

export default function LandlordDashboard({ user, fullName, onSignOut }: Props) {
  const [hostels, setHostels] = useState<HostelListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [listingFormOpen, setListingFormOpen] = useState(false);
  const [paymentBusy, setPaymentBusy] = useState('');
  const [editingHostelId, setEditingHostelId] = useState('');

  const loadHostels = useCallback(async () => {
    if (!supabaseReady || !supabase) {
      setError('Supabase is not configured for this app.');
      setLoading(false);
      return;
    }
    setLoading(true);
    const { data, error: queryError } = await supabase.from('hostel_listings')
      .select('id, name, area, address, google_maps_url, listing_status, created_at')
      .eq('landlord_user_id', user.uid).order('created_at', { ascending: false });
    if (queryError) setError(queryError.message);
    else { setHostels((data ?? []) as HostelListing[]); setError(''); }
    setLoading(false);
  }, [user.uid]);

  useEffect(() => { void loadHostels(); }, [loadHostels]);

  const approvedCount = hostels.filter((hostel) => hostel.listing_status === 'approved').length;
  const pendingCount = hostels.filter((hostel) => hostel.listing_status === 'pending').length;
  const awaitingPaymentCount = hostels.filter((hostel) => ['awaiting_payment', 'payment_in_progress'].includes(hostel.listing_status)).length;
  const continuePayment = async (hostelId: string) => {
    if (!supabase) return setError('Supabase is not configured.');
    setPaymentBusy(hostelId); setError('');
    const { data, error: paymentError } = await supabase.functions.invoke('start-listing-payment', { body: { hostelId, callbackUrl: window.location.href } });
    if (paymentError || data?.error || !data?.authorizationUrl) setError(data?.error || paymentError?.message || 'Could not start Paystack checkout.');
    else window.location.assign(data.authorizationUrl);
    setPaymentBusy('');
  };
  const firstName = (fullName || user.displayName || 'Landlord').trim().split(/\s+/)[0];

  return <main className="staff-page landlord-dashboard-page">
    <header className="staff-header"><a className="brand" href={`${import.meta.env.BASE_URL}`}><span className="brand-mark"><img src={`${import.meta.env.BASE_URL}hostel-logo.png`} alt="Chuka Hostel" /></span><span className="brand-name">chuka<span>comrades</span><small>ACCOMMODATION</small></span></a><div className="staff-account"><span><small>Verified landlord</small><strong>{user.email}</strong></span><UserProfileMenu user={user} role="landlord" onSignOut={onSignOut} /></div></header>
    <section className="staff-content">
      <div className="landlord-dashboard-welcome"><div><span className="eyebrow">LANDLORD DASHBOARD</span><h1>Welcome, {firstName}.</h1><p className="staff-lead">Your landlord profile has been verified by the Chuka Comrades accommodation manager.</p></div><span className="verified-landlord-badge"><b>✓</b> Verified</span></div>
      <div className="landlord-dashboard-stats"><article><small>Hostel listings</small><strong>{loading ? '—' : hostels.length}</strong></article><article><small>Approved listings</small><strong>{loading ? '—' : approvedCount}</strong></article><article><small>Awaiting manager review</small><strong>{loading ? '—' : pendingCount}</strong></article><article><small>Awaiting listing fee</small><strong>{loading ? '—' : awaitingPaymentCount}</strong></article></div>
      <LandlordRoomDirectory />
      <LandlordBookingStoragePanel />
      <LandlordStudentSupportPanel />
      <section className="landlord-listings-panel"><div className="landlord-listings-head"><div><span className="eyebrow">YOUR PROPERTIES</span><h2>Hostel listings</h2></div><div className="landlord-listing-actions"><button className="button button-quiet" type="button" onClick={() => void loadHostels()}>Refresh</button><button className="button button-dark" type="button" onClick={() => setListingFormOpen(true)}>＋ List a hostel</button></div></div>
        {error && <p className="form-error" role="alert">{error}</p>}
        {loading ? <p className="staff-empty">Loading your hostel listings…</p> : hostels.length === 0 ? <div className="staff-empty landlord-empty-state"><span className="landlord-empty-icon">⌂</span><strong>No hostels listed yet</strong><p>Your approved account is ready. Add your property details, then create room-by-room listings.</p></div> : <div className="landlord-hostel-list">{hostels.map((hostel) => <article className="landlord-hostel-card" key={hostel.id}><div className="landlord-hostel-icon">⌂</div><div className="landlord-hostel-info"><strong>{hostel.name}</strong><small>{hostel.area}{hostel.address ? ` · ${hostel.address}` : ''}</small><time dateTime={hostel.created_at}>Added {new Date(hostel.created_at).toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' })}</time></div><span className={`listing-status status-${hostel.listing_status}`}>{hostel.listing_status.replaceAll('_', ' ')}</span>{hostel.google_maps_url && <a className="landlord-hostel-map maps-brand-link" href={hostel.google_maps_url} target="_blank" rel="noreferrer"><GoogleMapsLogo size={22} /><span>Open map</span><b>↗</b></a>}{['approved','pending'].includes(hostel.listing_status) && <button type="button" className="button button-quiet" onClick={() => setEditingHostelId(hostel.id)}>Edit / delete</button>}{['awaiting_payment', 'payment_in_progress'].includes(hostel.listing_status) && <button className="button button-dark" disabled={paymentBusy === hostel.id} onClick={() => void continuePayment(hostel.id)}>{paymentBusy === hostel.id ? 'Opening…' : 'Continue payment'}</button>}</article>)}</div>}
      </section>
      <aside className="landlord-fee-reminder"><span>KSh</span><p><strong>Room listing fees</strong><small>Your first room listing is free once. Each additional room is KSh 200, collected when you submit the hostel for review.</small></p></aside>
    </section>
    {listingFormOpen && <HostelListingForm userId={user.uid} onClose={() => setListingFormOpen(false)} onCreated={() => { setListingFormOpen(false); void loadHostels(); }} />}
    {editingHostelId && <LandlordHostelEditor hostelId={editingHostelId} onClose={() => setEditingHostelId('')} onChanged={() => { void loadHostels(); }} />}
  </main>;
}
