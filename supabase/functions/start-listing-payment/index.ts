import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

function decodeBase64Url(value: string) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  return atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '='));
}

function decodeTokenPart<T>(part: string): T {
  return JSON.parse(decodeBase64Url(part)) as T;
}

async function verifyFirebaseIdToken(token: string, projectId: string) {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Invalid Firebase sign-in token. Please sign in again.');
  const header = decodeTokenPart<{ alg?: string; kid?: string }>(parts[0]);
  const claims = decodeTokenPart<{ aud?: string; iss?: string; sub?: string; exp?: number; iat?: number; email?: string; email_verified?: boolean }>(parts[1]);
  const now = Math.floor(Date.now() / 1000);
  if (header.alg !== 'RS256' || !header.kid || claims.aud !== projectId || claims.iss !== `https://securetoken.google.com/${projectId}` || !claims.sub || !claims.exp || claims.exp <= now || !claims.iat || claims.iat > now + 60) {
    throw new Error('Firebase sign-in token is expired or belongs to another project. Please sign in again.');
  }
  const keyResponse = await fetch('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com');
  if (!keyResponse.ok) throw new Error('Could not reach Firebase token verification. Please try again.');
  const keySet = await keyResponse.json() as { keys?: JsonWebKey[] };
  const jwk = keySet.keys?.find((key) => (key as JsonWebKey & { kid?: string }).kid === header.kid);
  if (!jwk) throw new Error('Firebase signing key was not found. Please sign in again.');
  const publicKey = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const signature = Uint8Array.from(decodeBase64Url(parts[2]), (character) => character.charCodeAt(0));
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', publicKey, signature, new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  if (!valid) throw new Error('Firebase sign-in token signature is invalid. Please sign in again.');
  return claims;
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (request.method !== 'POST') return reply({ error: 'POST required.' }, 405);
  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const projectId = Deno.env.get('FIREBASE_PROJECT_ID');
    const paystackSecret = Deno.env.get('PAYSTACK_SECRET_KEY');

    const authorization = request.headers.get('Authorization') || '';
    const match = authorization.match(/^Bearer\s+(.+)$/i);
    if (!match) return reply({ error: 'Sign in is required.' }, 401);
    if (!projectId) return reply({ error: 'Firebase verification is not configured for listing submissions.' }, 503);
    const user = await verifyFirebaseIdToken(match[1], projectId);
    const { hostelId, callbackUrl } = await request.json();
    if (typeof hostelId !== 'string') return reply({ error: 'A hostel listing is required.' }, 400);

    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const [{ data: landlord }, { data: hostel, error: hostelError }, { count: roomCount }] = await Promise.all([
    admin.from('landlord_profiles').select('verification_status').eq('user_id', user.sub).maybeSingle(),
    admin.from('hostel_listings').select('id, landlord_user_id, listing_status').eq('id', hostelId).maybeSingle(),
    admin.from('hostel_rooms').select('*', { count: 'exact', head: true }).eq('hostel_id', hostelId),
  ]);
  if (landlord?.verification_status !== 'approved' || hostelError || !hostel || hostel.landlord_user_id !== user.sub || !['awaiting_payment', 'payment_in_progress'].includes(hostel.listing_status) || !roomCount) {
    return reply({ error: 'This hostel cannot be submitted for payment. Check your approval and room details.' }, 403);
  }
  await admin.from('landlord_free_room_credits').upsert({ landlord_user_id: user.sub, hostel_id: hostelId }, { onConflict: 'landlord_user_id', ignoreDuplicates: true });
  const { data: freeCredit, error: creditError } = await admin.from('landlord_free_room_credits').select('hostel_id').eq('landlord_user_id', user.sub).single();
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
    const { data: inserted, error: insertError } = await admin.from('hostel_listing_payments').insert({ hostel_id: hostelId, landlord_user_id: user.sub, amount_kes: amountKes, room_count: roomCount, reference, status: 'pending' }).select('id').single();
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
  } catch (error) {
    console.error('start-listing-payment failed:', error instanceof Error ? error.message : 'unknown error');
    return reply({ error: error instanceof Error ? error.message : 'Could not submit the hostel listing.' }, 500);
  }
});
