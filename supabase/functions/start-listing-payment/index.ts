import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (request.method !== 'POST') return reply({ error: 'POST required.' }, 405);
  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const paystackSecret = Deno.env.get('PAYSTACK_SECRET_KEY');

  const authorization = request.headers.get('Authorization');
  if (!authorization) return reply({ error: 'Sign in is required.' }, 401);
  const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data: { user }, error: userError } = await userClient.auth.getUser();
  if (userError || !user) return reply({ error: 'Your sign-in could not be verified. Sign in again.' }, 401);
  const { hostelId, callbackUrl } = await request.json();
  if (typeof hostelId !== 'string') return reply({ error: 'A hostel listing is required.' }, 400);

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const [{ data: landlord }, { data: hostel, error: hostelError }, { count: roomCount }] = await Promise.all([
    admin.from('landlord_profiles').select('verification_status').eq('user_id', user.id).maybeSingle(),
    admin.from('hostel_listings').select('id, landlord_user_id, listing_status').eq('id', hostelId).maybeSingle(),
    admin.from('hostel_rooms').select('*', { count: 'exact', head: true }).eq('hostel_id', hostelId),
  ]);
  if (landlord?.verification_status !== 'approved' || hostelError || !hostel || hostel.landlord_user_id !== user.id || !['awaiting_payment', 'payment_in_progress'].includes(hostel.listing_status) || !roomCount) {
    return reply({ error: 'This hostel cannot be submitted for payment. Check your approval and room details.' }, 403);
  }
  await admin.from('landlord_free_room_credits').upsert({ landlord_user_id: user.id, hostel_id: hostelId }, { onConflict: 'landlord_user_id', ignoreDuplicates: true });
  const { data: freeCredit, error: creditError } = await admin.from('landlord_free_room_credits').select('hostel_id').eq('landlord_user_id', user.id).single();
  if (creditError || !freeCredit) return reply({ error: 'Could not confirm your free room listing entitlement.' }, 500);
  const freeRoomApplied = freeCredit.hostel_id === hostelId;
  const amountKes = Math.max(0, roomCount - (freeRoomApplied ? 1 : 0)) * 200;
  if (amountKes === 0) {
    const { error: freeSubmitError } = await admin.from('hostel_listings').update({ listing_status: 'pending', updated_at: new Date().toISOString() }).eq('id', hostelId).eq('listing_status', 'awaiting_payment');
    if (freeSubmitError) return reply({ error: 'Your free room could not be sent for review. Please try again.' }, 500);
    return reply({ freeRoomApplied: true, amountKes: 0 });
  }
  if (!paystackSecret) return reply({ error: 'Paystack is not configured yet. Ask the administrator to set PAYSTACK_SECRET_KEY.' }, 503);
  const origin = request.headers.get('origin');
  let safeCallbackUrl = origin || 'https://bluetmobcompany-glitch.github.io/Chuka-Comrades-App/';
  try { const candidate = new URL(callbackUrl); if (candidate.origin === origin) safeCallbackUrl = candidate.href; } catch { /* use the validated origin default */ }

  const { data: openPayment } = await admin.from('hostel_listing_payments').select('id, reference, amount_kes, room_count, authorization_url').eq('hostel_id', hostelId).eq('status', 'pending').maybeSingle();
  if (openPayment && (openPayment.amount_kes !== amountKes || openPayment.room_count !== roomCount)) return reply({ error: 'The room details changed during payment setup. Contact support before continuing.' }, 409);
  if (openPayment?.authorization_url) {
    await admin.from('hostel_listings').update({ listing_status: 'payment_in_progress' }).eq('id', hostelId).eq('listing_status', 'awaiting_payment');
    return reply({ authorizationUrl: openPayment.authorization_url });
  }
  const reference = openPayment?.reference ?? `CHH-${crypto.randomUUID()}`;
  if (!openPayment) {
    const { data: inserted, error: insertError } = await admin.from('hostel_listing_payments').insert({ hostel_id: hostelId, landlord_user_id: user.id, amount_kes: amountKes, room_count: roomCount, reference, status: 'pending' }).select('id').single();
    if (insertError || !inserted) return reply({ error: insertError?.message || 'Could not create payment record. Try again.' }, 500);
  }

  const result = await fetch('https://api.paystack.co/transaction/initialize', {
    method: 'POST', headers: { Authorization: `Bearer ${paystackSecret}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: user.email, amount: amountKes * 100, currency: 'KES', reference, callback_url: safeCallbackUrl }),
  });
  const payload = await result.json();
  if (!result.ok || !payload.status || !payload.data?.authorization_url) {
    await admin.from('hostel_listing_payments').update({ status: 'failed' }).eq('reference', reference);
    return reply({ error: payload.message || 'Paystack could not start the payment.' }, 502);
  }
  await admin.from('hostel_listing_payments').update({ authorization_url: payload.data.authorization_url }).eq('reference', reference).eq('status', 'pending');
  await admin.from('hostel_listings').update({ listing_status: 'payment_in_progress' }).eq('id', hostelId).eq('listing_status', 'awaiting_payment');
  return reply({ authorizationUrl: payload.data.authorization_url });
});
