import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
Deno.serve(async (request) => {
  if (request.method !== 'POST') return new Response('POST required', { status: 405 });
  const secret = Deno.env.get('PAYSTACK_SECRET_KEY');
  if (!secret) return new Response('Webhook is not configured', { status: 503 });
  const raw = await request.text();
  const signature = request.headers.get('x-paystack-signature');
  if (!signature) return new Response('Missing signature', { status: 401 });
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign']);
  const expected = hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw)));
  const signatureBytes = new TextEncoder().encode(signature);
  const expectedBytes = new TextEncoder().encode(expected);
  let diff = signatureBytes.length ^ expectedBytes.length;
  for (let i = 0; i < Math.max(signatureBytes.length, expectedBytes.length); i++) diff |= (signatureBytes[i] || 0) ^ (expectedBytes[i] || 0);
  if (diff !== 0) return new Response('Invalid signature', { status: 401 });

  const event = JSON.parse(raw);
  if (event.event !== 'charge.success') return new Response('Ignored', { status: 200 });
  const tx = event.data;
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data: payment } = await admin.from('hostel_listing_payments').select('id, hostel_id, landlord_user_id, amount_kes, status').eq('reference', tx.reference).maybeSingle();
  if (!payment) {
    const { data: studentPayment } = await admin.from('platform_payments')
      .select('payment_reference, amount_kes, subscription_plan, status')
      .eq('payment_reference', tx.reference).eq('payment_type', 'student_subscription').maybeSingle();
    if (!studentPayment) return new Response('Unknown payment', { status: 404 });
    if (tx.status !== 'success' || tx.currency !== 'KES' || tx.amount !== studentPayment.amount_kes * 100) return new Response('Payment details do not match', { status: 400 });
    if (studentPayment.status !== 'succeeded') {
      const { error: activationError } = await admin.rpc('activate_student_subscription_payment', { p_reference: tx.reference });
      if (activationError) return new Response('Could not activate the verified student subscription', { status: 500 });
    }
    return new Response('OK', { status: 200 });
  }
  if (tx.status !== 'success' || tx.currency !== 'KES' || tx.amount !== payment.amount_kes * 100) return new Response('Payment details do not match', { status: 400 });
  const paidAt = new Date().toISOString();
  const { error: revenueError } = await admin.from('platform_payments').upsert({ payment_reference: tx.reference, payment_type: 'landlord_listing', amount_kes: payment.amount_kes, status: 'succeeded', user_id: payment.landlord_user_id, paid_at: paidAt }, { onConflict: 'payment_reference' });
  if (revenueError) return new Response('Could not record the verified payment in the revenue ledger', { status: 500 });
  if (payment.status !== 'paid') {
    const { error: paidError } = await admin.from('hostel_listing_payments').update({ status: 'paid', paid_at: paidAt }).eq('id', payment.id);
    if (paidError) return new Response('Could not record payment', { status: 500 });
  }
  const { error: listingError } = await admin.from('hostel_listings').update({ listing_status: 'pending', updated_at: new Date().toISOString() }).eq('id', payment.hostel_id).in('listing_status', ['awaiting_payment', 'payment_in_progress']);
  if (listingError) return new Response('Could not submit listing for review', { status: 500 });
  return new Response('OK', { status: 200 });
});
