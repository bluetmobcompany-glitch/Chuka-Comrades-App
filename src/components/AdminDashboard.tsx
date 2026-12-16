import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { supabase, supabaseReady } from '../lib/supabase';
import UserProfileMenu from './UserProfileMenu';
import AdminRoomInventory from './AdminRoomInventory';

type Props = { user: User; onSignOut: () => void };
function money(amount: number) {
  return new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES', maximumFractionDigits: 0 }).format(amount);
}

export default function AdminDashboard({ user, onSignOut }: Props) {
  const [totalCollected, setTotalCollected] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadSummary = useCallback(async () => {
    if (!supabaseReady || !supabase) {
      setError('Supabase is not configured for this app.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    const { data, error: queryError } = await supabase.rpc('admin_revenue_summary');
    if (queryError) setError(`${queryError.message}. Confirm you are signed in with the approved admin email.`);
    else setTotalCollected(Number(data ?? 0));
    setLoading(false);
  }, []);

  useEffect(() => { void loadSummary(); }, [loadSummary]);

  return <main className="staff-page admin-page">
    <header className="staff-header"><a className="brand" href={`${import.meta.env.BASE_URL}`}><span className="brand-mark"><img src={`${import.meta.env.BASE_URL}hostel-logo.png`} alt="Chuka Hostel" /></span><span className="brand-name">chuka<span>comrades</span><small>ACCOMMODATION</small></span></a><div className="staff-account"><span><small>System administrator</small><strong>{user.email}</strong></span><UserProfileMenu user={user} role="admin" onSignOut={onSignOut} /></div></header>
    <section className="staff-content"><span className="eyebrow">ADMINISTRATOR · SYSTEM OVERVIEW</span><h1>Money collected.</h1><p className="staff-lead">Review verified platform revenue and monitor room availability, hostel coverage and current occupancy.</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="revenue-total-card"><div><span>Total collected</span><strong>{loading ? 'Loading…' : money(totalCollected)}</strong></div><span className="revenue-mark">KSh</span></div>
      <div className="admin-note"><span>i</span><p><strong>Verified payments only</strong><small>Approved hostel fees are added after Paystack confirms payment. Configure the Paystack secret and webhook to begin collecting listing fees; student subscription payments are a later phase.</small></p><button className="button button-quiet" onClick={() => void loadSummary()}>Refresh totals</button></div>
      <AdminRoomInventory />
    </section>
  </main>;
}
