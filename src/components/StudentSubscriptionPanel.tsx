import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { supabase, supabaseReady } from '../lib/supabase';

type Plan = 'monthly' | 'semester';
type AccessStatus = {
  trial_ends_at: string;
  paid_until: string | null;
  has_access: boolean;
  access_type: 'trial' | 'paid' | 'expired';
  selected_plan: Plan;
};
type SubscriptionPayment = {
  payment_reference: string;
  subscription_plan: Plan;
  amount_kes: number;
  status: 'pending' | 'succeeded' | 'failed' | 'refunded';
  paid_at: string | null;
  created_at: string;
  provider_tracking_id: string | null;
};
type Props = { user: User; onAccessChange: (hasAccess: boolean | null) => void };

function formatDate(value: string) {
  return new Date(value).toLocaleDateString('en-KE', { day: 'numeric', month: 'long', year: 'numeric' });
}

async function errorMessage(error: unknown) {
  if (error && typeof error === 'object' && 'context' in error && error.context instanceof Response) {
    const payload = await error.context.clone().json().catch(() => null) as { error?: string; message?: string } | null;
    if (payload?.error || payload?.message) return payload.error || payload.message || '';
  }
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
}

export default function StudentSubscriptionPanel({ onAccessChange }: Props) {
  const [status, setStatus] = useState<AccessStatus | null>(null);
  const [payments, setPayments] = useState<SubscriptionPayment[]>([]);
  const [plan, setPlan] = useState<Plan>('monthly');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadStatus = useCallback(async () => {
    if (!supabaseReady || !supabase) {
      setError('Subscription access is not available because Supabase is not configured.');
      setStatus(null);
      setLoading(false);
      onAccessChange(false);
      return;
    }
    setLoading(true);
    setError('');
    const { data, error: statusError } = await supabase.rpc('student_subscription_status');
    if (statusError) {
      setError(`Could not check your subscription access: ${statusError.message}`);
      setStatus(null);
      onAccessChange(false);
    } else {
      const row = (Array.isArray(data) ? data[0] : data) as AccessStatus | undefined;
      setStatus(row ?? null);
      if (row) {
        setPlan(row.selected_plan);
        onAccessChange(row.has_access);
      } else {
        setError('Your student subscription record could not be found. Please contact the accommodation manager.');
        onAccessChange(false);
      }
    }
    const { data: paymentRows } = await supabase.rpc('student_subscription_payment_history');
    setPayments((paymentRows ?? []) as SubscriptionPayment[]);
    setLoading(false);
  }, [onAccessChange]);

  useEffect(() => { void loadStatus(); }, [loadStatus]);
  const syncPendingPayments = useCallback(async () => {
    const client = supabase;
    if (!client) return;
    const pending = payments.filter((payment) => payment.status === 'pending' && payment.provider_tracking_id);
    if (pending.length === 0) return;
    await Promise.all(pending.map((payment) => client.functions.invoke('pesapal-payment-ipn', {
      body: { OrderTrackingId: payment.provider_tracking_id, OrderMerchantReference: payment.payment_reference, OrderNotificationType: 'CALLBACK' },
    })));
    await loadStatus();
  }, [payments, loadStatus]);
  useEffect(() => {
    if (!payments.some((payment) => payment.status === 'pending' && payment.provider_tracking_id)) return;
    const timer = window.setInterval(() => void syncPendingPayments(), 30000);
    return () => window.clearInterval(timer);
  }, [payments, syncPendingPayments]);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const trackingId = params.get('OrderTrackingId');
    const reference = params.get('OrderMerchantReference');
    if (!trackingId || !reference || !supabase) return;
    let active = true;
    setNotice('Checking your Pesapal payment…');
    void supabase.functions.invoke('pesapal-payment-ipn', { body: { OrderTrackingId: trackingId, OrderMerchantReference: reference, OrderNotificationType: 'CALLBACK' } })
      .then(async ({ data, error: verifyError }) => {
        if (!active) return;
        if (verifyError || data?.error) setNotice('Pesapal returned you to Chuka Comrades. Your payment is being checked; refresh status in a moment.');
        else setNotice('Pesapal payment checked. Your accommodation access will update when payment is confirmed.');
        await loadStatus();
        window.history.replaceState({}, '', `${window.location.pathname}${window.location.hash}`);
      });
    return () => { active = false; };
  }, [loadStatus]);

  const startCheckout = async () => {
    if (!supabase) return setError('Supabase is not configured.');
    setBusy(true);
    setError('');
    const { data, error: checkoutError } = await supabase.functions.invoke('start-student-subscription', {
      body: { plan, callbackUrl: window.location.href },
    });
    if (checkoutError || data?.error || !data?.authorizationUrl) {
      setError(data?.error || await errorMessage(checkoutError) || 'Could not start Pesapal checkout.');
      setBusy(false);
      return;
    }
    window.location.assign(data.authorizationUrl);
  };

  const trialDaysLeft = status?.trial_ends_at
    ? Math.max(0, Math.ceil((new Date(status.trial_ends_at).getTime() - Date.now()) / 86400000))
    : 0;

  return <section className={`student-subscription-card${status?.has_access ? ' access-active' : ' access-required'}`} aria-labelledby="student-subscription-title">
    <div className="student-subscription-heading"><div><span className="eyebrow">STUDENT ACCESS</span><h2 id="student-subscription-title">Your accommodation plan</h2></div><button type="button" className="button button-quiet" onClick={() => void loadStatus()} disabled={loading}>{loading ? 'Checking…' : 'Refresh status'}</button></div>
    {loading && !status ? <p className="student-subscription-state">Checking your free trial or subscription…</p> : status?.access_type === 'trial' ? <div className="student-subscription-state"><strong>Your 7-day free period is active.</strong><span>{trialDaysLeft} {trialDaysLeft === 1 ? 'day' : 'days'} remaining · ends {formatDate(status.trial_ends_at)}.</span></div> : status?.access_type === 'paid' && status.paid_until ? <div className="student-subscription-state"><strong>Your access is active.</strong><span>{status.selected_plan === 'monthly' ? 'Monthly plan' : 'Semester plan'} · paid through {formatDate(status.paid_until)}.</span></div> : <div className="student-subscription-state"><strong>Choose a plan to continue.</strong><span>Your free period has ended. Access resumes once Pesapal confirms your payment.</span></div>}
    <div className="student-subscription-plans" role="radiogroup" aria-label="Choose student subscription plan">
      <button type="button" className={`student-subscription-plan${plan === 'monthly' ? ' selected' : ''}`} role="radio" aria-checked={plan === 'monthly'} onClick={() => setPlan('monthly')}><span>Monthly</span><strong>KSh 300</strong><small>1 month of access</small></button>
      <button type="button" className={`student-subscription-plan${plan === 'semester' ? ' selected' : ''}`} role="radio" aria-checked={plan === 'semester'} onClick={() => setPlan('semester')}><span>Semester</span><strong>KSh 1,000</strong><small>4 months of access</small></button>
    </div>
    <div className="student-subscription-actions"><button type="button" className="button button-dark" onClick={() => void startCheckout()} disabled={busy || loading}>{busy ? 'Opening Pesapal…' : status?.has_access ? 'Pay for this plan' : 'Continue to Pesapal'} <span>→</span></button><small>One-time payment · access is updated after Pesapal verifies it.</small></div>
    <div className="subscription-payment-history"><div className="subscription-payment-history-heading"><strong>Subscription payments</strong><span>{payments.length} record{payments.length === 1 ? '' : 's'}</span></div>
      {payments.length === 0 ? <p>No subscription payments yet.</p> : <div className="subscription-payment-list">{payments.map((payment) => <article className="subscription-payment-row" key={payment.payment_reference}><div><strong>{payment.subscription_plan === 'monthly' ? 'Monthly plan' : 'Semester plan'} · KSh {payment.amount_kes.toLocaleString('en-KE')}</strong><small>{formatDate(payment.created_at)} · Ref. {payment.payment_reference}</small></div><span className={`subscription-payment-status status-${payment.status}`}>{payment.status === 'succeeded' ? 'Paid' : payment.status === 'pending' ? 'Checking payment' : payment.status}</span><small>{payment.paid_at ? `Confirmed ${formatDate(payment.paid_at)}` : payment.status === 'pending' ? 'Updates automatically' : 'No payment recorded'}</small></article>)}</div>}
    </div>
    {notice && <p className="student-subscription-notice" role="status">{notice}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </section>;
}
