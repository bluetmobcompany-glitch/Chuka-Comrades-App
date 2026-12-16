const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';

export type PesapalBillingAddress = {
  email_address?: string;
  phone_number?: string;
  country_code: string;
  first_name?: string;
  middle_name?: string;
  last_name?: string;
  line_1?: string;
  city?: string;
};

export type PaymentAdmin = {
  from(table: string): any;
};

export function pesapalEnvironment(): 'sandbox' | 'production' {
  const value = (Deno.env.get('PESAPAL_ENVIRONMENT') ?? 'sandbox').toLowerCase();
  if (value !== 'sandbox' && value !== 'production') throw new Error('PESAPAL_ENVIRONMENT must be sandbox or production.');
  return value;
}

function baseUrl() {
  return pesapalEnvironment() === 'production' ? 'https://pay.pesapal.com/v3' : 'https://cybqa.pesapal.com/pesapalv3';
}

function credentials() {
  const consumerKey = Deno.env.get('PESAPAL_CONSUMER_KEY');
  const consumerSecret = Deno.env.get('PESAPAL_CONSUMER_SECRET');
  if (!consumerKey || !consumerSecret) throw new Error('Pesapal credentials are not configured in Supabase.');
  return { consumerKey, consumerSecret };
}

async function payloadOrThrow(response: Response, operation: string) {
  const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
  const upstreamError = payload.error && typeof payload.error === 'object'
    ? (payload.error as { message?: string }).message
    : undefined;
  if (!response.ok || upstreamError || (payload.status && String(payload.status) !== '200')) {
    throw new Error(typeof upstreamError === 'string' ? upstreamError : `${operation} failed with Pesapal HTTP ${response.status}.`);
  }
  return payload;
}

export async function pesapalAccessToken() {
  const { consumerKey, consumerSecret } = credentials();
  const response = await fetch(`${baseUrl()}/api/Auth/RequestToken`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ consumer_key: consumerKey, consumer_secret: consumerSecret }),
  });
  const payload = await payloadOrThrow(response, 'Pesapal authentication');
  if (typeof payload.token !== 'string' || !payload.token) throw new Error('Pesapal did not return an access token.');
  return payload.token;
}

export async function pesapalNotificationId(admin: PaymentAdmin, token: string) {
  const environment = pesapalEnvironment();
  const { data: saved, error: lookupError } = await admin.from('platform_payment_provider_settings')
    .select('notification_id').eq('provider', 'pesapal').eq('environment', environment).maybeSingle();
  if (lookupError) throw new Error('Could not load Pesapal IPN registration.');
  if (saved?.notification_id) return saved.notification_id as string;
  if (!supabaseUrl) throw new Error('Supabase URL is not configured.');

  const response = await fetch(`${baseUrl()}/api/URLSetup/RegisterIPN`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: `${supabaseUrl}/functions/v1/pesapal-payment-ipn`, ipn_notification_type: 'GET' }),
  });
  const payload = await payloadOrThrow(response, 'Pesapal IPN registration');
  if (typeof payload.ipn_id !== 'string' || !payload.ipn_id) throw new Error('Pesapal did not return an IPN notification ID.');
  const { error: saveError } = await admin.from('platform_payment_provider_settings').upsert({
    provider: 'pesapal', environment, notification_id: payload.ipn_id, updated_at: new Date().toISOString(),
  }, { onConflict: 'provider,environment' });
  if (saveError) throw new Error('Could not save the Pesapal IPN registration.');
  return payload.ipn_id as string;
}

export async function submitPesapalOrder(admin: PaymentAdmin, order: {
  id: string;
  amountKes: number;
  description: string;
  callbackUrl: string;
  billingAddress: PesapalBillingAddress;
}) {
  const token = await pesapalAccessToken();
  const notificationId = await pesapalNotificationId(admin, token);
  const response = await fetch(`${baseUrl()}/api/Transactions/SubmitOrderRequest`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: order.id,
      currency: 'KES',
      amount: order.amountKes,
      description: order.description.slice(0, 100),
      callback_url: order.callbackUrl,
      cancellation_url: order.callbackUrl,
      redirect_mode: 'TOP_WINDOW',
      notification_id: notificationId,
      billing_address: order.billingAddress,
    }),
  });
  const payload = await payloadOrThrow(response, 'Pesapal order submission');
  if (typeof payload.redirect_url !== 'string' || !payload.redirect_url || typeof payload.order_tracking_id !== 'string' || !payload.order_tracking_id) {
    throw new Error('Pesapal did not return a payment URL and tracking ID.');
  }
  return { redirectUrl: payload.redirect_url as string, trackingId: payload.order_tracking_id as string };
}

export async function pesapalTransactionStatus(orderTrackingId: string) {
  const token = await pesapalAccessToken();
  const response = await fetch(`${baseUrl()}/api/Transactions/GetTransactionStatus?orderTrackingId=${encodeURIComponent(orderTrackingId)}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' },
  });
  return await payloadOrThrow(response, 'Pesapal transaction status') as {
    merchant_reference?: string;
    amount?: number;
    currency?: string;
    payment_status_description?: string;
    confirmation_code?: string;
  };
}
