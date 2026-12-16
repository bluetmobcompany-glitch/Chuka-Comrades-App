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
  if (parts.length !== 3) throw new Error('Invalid sign-in token. Sign in again.');
  const header = decodeTokenPart<{ alg?: string; kid?: string }>(parts[0]);
  const claims = decodeTokenPart<{ aud?: string; iss?: string; sub?: string; exp?: number; iat?: number; email?: string }>(parts[1]);
  const now = Math.floor(Date.now() / 1000);
  if (header.alg !== 'RS256' || !header.kid || claims.aud !== projectId || claims.iss !== `https://securetoken.google.com/${projectId}` || !claims.sub || !claims.exp || claims.exp <= now || !claims.iat || claims.iat > now + 60) {
    throw new Error('Your sign-in token is expired or invalid. Sign in again.');
  }
  const keyResponse = await fetch('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com');
  if (!keyResponse.ok) throw new Error('Could not verify your sign-in. Try again.');
  const keySet = await keyResponse.json() as { keys?: JsonWebKey[] };
  const jwk = keySet.keys?.find((key) => (key as JsonWebKey & { kid?: string }).kid === header.kid);
  if (!jwk) throw new Error('Sign-in verification key was not found. Sign in again.');
  const publicKey = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const signature = Uint8Array.from(decodeBase64Url(parts[2]), (character) => character.charCodeAt(0));
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', publicKey, signature, new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  if (!valid) throw new Error('Sign-in token signature is invalid. Sign in again.');
  return claims;
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (request.method !== 'POST') return reply({ error: 'POST required.' }, 405);

  try {
    const authorization = request.headers.get('Authorization') || '';
    const match = authorization.match(/^Bearer\s+(.+)$/i);
    if (!match) return reply({ error: 'Sign in is required.' }, 401);

    const projectId = Deno.env.get('FIREBASE_PROJECT_ID');
    const paystackSecret = Deno.env.get('PAYSTACK_SECRET_KEY');
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!projectId || !paystackSecret || !supabaseUrl || !serviceKey) return reply({ error: 'Student payments are not configured yet. Contact the administrator.' }, 503);

    const user = await verifyFirebaseIdToken(match[1], projectId);
    if (!user.email) return reply({ error: 'Your account needs an email address to start payment.' }, 400);
    const body = await request.json() as { plan?: string; callbackUrl?: string };
    if (body.plan !== 'monthly' && body.plan !== 'semester') return reply({ error: 'Choose a monthly or semester plan.' }, 400);

    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
    const { data: profile, error: profileError } = await admin.from('student_profiles').select('user_id').eq('user_id', user.sub).maybeSingle();
    if (profileError || !profile) return reply({ error: 'Complete your student profile before starting a subscription.' }, 403);

    const amountKes = body.plan === 'monthly' ? 300 : 1000;
    const { data: openPayment } = await admin.from('platform_payments')
      .select('payment_reference, authorization_url')
      .eq('user_id', user.sub).eq('payment_type', 'student_subscription').eq('subscription_plan', body.plan).eq('status', 'pending')
      .order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (openPayment?.authorization_url) return reply({ authorizationUrl: openPayment.authorization_url });

    const reference = `CHS-${crypto.randomUUID()}`;
    const { error: insertError } = await admin.from('platform_payments').insert({
      payment_reference: reference,
      payment_type: 'student_subscription',
      subscription_plan: body.plan,
      amount_kes: amountKes,
      status: 'pending',
      user_id: user.sub,
    });
    if (insertError) return reply({ error: 'Could not create a subscription payment. Try again.' }, 500);

    const origin = request.headers.get('origin');
    let callbackUrl = origin || 'https://bluetmobcompany-glitch.github.io/Chuka-Comrades-App/';
    try {
      const candidate = new URL(body.callbackUrl || callbackUrl);
      if (candidate.protocol.startsWith('http') && (!origin || candidate.origin === origin)) callbackUrl = candidate.href;
    } catch { /* use the safe origin fallback */ }

    const response = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: { Authorization: `Bearer ${paystackSecret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: user.email,
        amount: amountKes * 100,
        currency: 'KES',
        reference,
        callback_url: callbackUrl,
        metadata: { student_user_id: user.sub, subscription_plan: body.plan },
      }),
    });
    const payload = await response.json();
    if (!response.ok || !payload.status || !payload.data?.authorization_url) {
      await admin.from('platform_payments').update({ status: 'failed' }).eq('payment_reference', reference);
      return reply({ error: payload.message || 'Paystack could not start the payment.' }, 502);
    }
    await admin.from('platform_payments').update({ authorization_url: payload.data.authorization_url }).eq('payment_reference', reference).eq('status', 'pending');
    return reply({ authorizationUrl: payload.data.authorization_url, reference });
  } catch (error) {
    console.error('start-student-subscription failed:', error instanceof Error ? error.message : 'unknown error');
    return reply({ error: error instanceof Error ? error.message : 'Could not start student subscription payment.' }, 500);
  }
});
