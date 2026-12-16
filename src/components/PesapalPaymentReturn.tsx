import { useEffect, useState } from 'react';
import type { PlatformPaymentType } from '../lib/pesapalFlow';
import { supabase } from '../lib/supabase';

type Props = {
  state: 'return' | 'cancelled';
  paymentType: PlatformPaymentType;
  trackingId: string;
  reference: string;
  onBack: () => void;
};
type PaymentState = 'checking' | 'paid' | 'pending' | 'failed' | 'cancelled' | 'error';
type Result = { paymentStatus?: string; amountKes?: number; paymentType?: PlatformPaymentType; plan?: string; error?: string };

function isPaid(value?: string) { return value?.toUpperCase() === 'COMPLETED' || value?.toUpperCase() === 'COMPLETE'; }
function isFailed(value?: string) { return ['FAILED', 'INVALID', 'REVERSED'].includes(value?.toUpperCase() || ''); }

export default function PesapalPaymentReturn({ state, paymentType, trackingId, reference, onBack }: Props) {
  const [paymentState, setPaymentState] = useState<PaymentState>(state === 'cancelled' ? 'cancelled' : 'checking');
  const [result, setResult] = useState<Result | null>(null);
  const [message, setMessage] = useState('');
  const [checkingAgain, setCheckingAgain] = useState(false);

  const checkPayment = async () => {
    if (!supabase || !reference) {
      setPaymentState('error');
      setMessage('We could not check this payment right now. Sign in and refresh your payment status from your account.');
      return;
    }
    const { data, error } = await supabase.functions.invoke('pesapal-payment-ipn', {
      body: { OrderTrackingId: trackingId || undefined, OrderMerchantReference: reference, OrderNotificationType: 'CALLBACKURL' },
    });
    if (error || data?.error) {
      setPaymentState('error');
      setMessage(data?.error || 'Pesapal is not responding. Your payment record will keep updating automatically.');
      return;
    }
    const current = data as Result;
    setResult(current);
    if (isPaid(current.paymentStatus)) setPaymentState('paid');
    else if (isFailed(current.paymentStatus)) setPaymentState('failed');
    else if (state === 'cancelled') setPaymentState('cancelled');
    else setPaymentState('pending');
  };

  useEffect(() => {
    let active = true;
    let attempts = 0;
    const verify = async () => {
      if (!active) return;
      if (!reference || (!trackingId && state !== 'cancelled')) {
        setPaymentState(state === 'cancelled' ? 'cancelled' : 'error');
        setMessage('The payment reference was missing from the return link. Check payment status from your account.');
        return;
      }
      const { data, error } = await supabase?.functions.invoke('pesapal-payment-ipn', {
        body: { OrderTrackingId: trackingId || undefined, OrderMerchantReference: reference, OrderNotificationType: 'CALLBACKURL' },
      }) ?? { data: null, error: new Error('Supabase is not configured.') };
      if (!active) return;
      if (error || data?.error) {
        setPaymentState('error');
        setMessage(data?.error || 'We are still waiting for Pesapal to confirm your payment. Your status will continue updating automatically.');
        return;
      }
      const current = data as Result;
      setResult(current);
      if (isPaid(current.paymentStatus)) { setPaymentState('paid'); return; }
      if (isFailed(current.paymentStatus)) { setPaymentState('failed'); return; }
      if (state === 'cancelled') { setPaymentState('cancelled'); return; }
      attempts += 1;
      setPaymentState('checking');
      if (attempts < 6) window.setTimeout(() => void verify(), 5000);
      else setPaymentState('pending');
    };
    void verify();
    return () => { active = false; };
  }, [state, trackingId, reference]);

  const refresh = async () => {
    setCheckingAgain(true);
    await checkPayment();
    setCheckingAgain(false);
  };
  const amount = result?.amountKes;
  const title = paymentState === 'paid' ? 'Payment confirmed' : paymentState === 'checking' ? 'Checking your payment' : paymentState === 'pending' ? 'Payment is still processing' : paymentState === 'cancelled' ? 'Payment not completed' : paymentState === 'failed' ? 'Payment was not completed' : 'We could not confirm the payment yet';
  const description = paymentType === 'student_subscription'
    ? paymentState === 'paid' ? 'Your student accommodation access is being updated.' : 'You can return to your account to retry or check the subscription status.'
    : paymentState === 'paid' ? 'Your listing fee is recorded. The hostel listing has been sent for manager review.' : 'Your listing is saved. You can return to your landlord account and continue payment.';

  return <main className="pesapal-return-page">
    <header className="pesapal-return-brand"><img src={`${import.meta.env.BASE_URL}hostel-logo.png`} alt="Chuka Hostel" /><span>chuka<span>comrades</span><small>ACCOMMODATION</small></span></header>
    <section className={`pesapal-return-card return-${paymentState}`} aria-live="polite">
      <div className={`pesapal-return-icon${paymentState === 'checking' ? ' is-loading' : ''}`} aria-hidden="true">{paymentState === 'paid' ? '✓' : paymentState === 'checking' ? '·' : paymentState === 'pending' ? '…' : paymentState === 'cancelled' || paymentState === 'failed' ? '↺' : '?'}</div>
      <span className="eyebrow">PESAPAL PAYMENT UPDATE</span>
      <h1>{title}</h1>
      <p>{description}</p>
      {amount && <div className="pesapal-return-amount"><span>{paymentType === 'student_subscription' ? `Student subscription${result?.plan ? ` · ${result.plan}` : ''}` : 'Hostel listing fee'}</span><strong>KSh {amount.toLocaleString('en-KE')}</strong></div>}
      {reference && <div className="pesapal-return-reference"><small>Payment reference</small><strong>{reference}</strong></div>}
      {paymentState === 'checking' && <p className="pesapal-return-hint">We’re checking the transaction directly with Pesapal. This may take a few seconds.</p>}
      {paymentState === 'pending' && <p className="pesapal-return-hint">The payment is not marked as paid until Pesapal confirms it. Your account will update automatically.</p>}
      {message && <p className="pesapal-return-hint" role="status">{message}</p>}
      <div className="pesapal-return-actions">
        {(paymentState === 'pending' || paymentState === 'error' || paymentState === 'cancelled') && <button className="button button-quiet" type="button" disabled={checkingAgain} onClick={() => void refresh()}>{checkingAgain ? 'Checking…' : 'Check again'}</button>}
        <button className="button button-dark" type="button" onClick={onBack}>{paymentState === 'paid' ? 'Return to Chuka Comrades' : 'Return to account'}</button>
      </div>
      <small className="pesapal-return-footer">CHUKA COMRADES · OFF-CAMPUS ACCOMMODATION</small>
    </section>
  </main>;
}
