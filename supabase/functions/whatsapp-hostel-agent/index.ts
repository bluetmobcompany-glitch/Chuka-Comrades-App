import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const encoder = new TextEncoder();
const graphVersion = Deno.env.get('WHATSAPP_GRAPH_API_VERSION') || 'v27.0';
const areas = ['marine', 'chuka town', 'mungoni', 'slaughter', 'lowlands'];
const roomTypes = [
  { key: 'bedsitter', aliases: ['bedsitter'] },
  { key: 'single room', aliases: ['single room', 'single'] },
  { key: 'one-room', aliases: ['one-room', 'one room'] },
  { key: 'shared room', aliases: ['shared room', 'sharing', 'shared'] },
];

type InboundMessage = { id?: string; from?: string; type?: string; text?: { body?: string } };
type MetaPayload = { entry?: Array<{ changes?: Array<{ value?: { messages?: InboundMessage[] } }> }> };
type LocalBridgeMessage = { messageId?: string; from?: string; body?: string };
type ListedRoom = { id: string; room_number: string; room_type: string; rent_kes: number; rent_period: string; deposit_kes: number; sharing_capacity: number; availability_status: string };
type ListedHostel = { id: string; name: string; area: string; google_maps_url: string | null; nearby_landmark: string | null; walking_distance_minutes: number | null; provided_items: string | null; rent_inclusions: string | null; hostel_rooms: ListedRoom[] };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function equalConstantTime(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function validMetaSignature(rawBody: Uint8Array, header: string | null, appSecret: string) {
  if (!header?.startsWith('sha256=')) return false;
  const key = await crypto.subtle.importKey('raw', encoder.encode(appSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const digest = new Uint8Array(await crypto.subtle.sign('HMAC', key, rawBody));
  const expected = `sha256=${[...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('')}`;
  return equalConstantTime(expected, header.toLowerCase());
}

function normalizeKenyanPhone(value: string) {
  let digits = value.replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('0')) digits = `254${digits.slice(1)}`;
  if (digits.length === 9) digits = `254${digits}`;
  return digits;
}

function escapeLikePattern(value: string) {
  return value.replace(/[\\%_]/g, '\\$&');
}

function inServiceWindow(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Nairobi', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  const day = part('weekday');
  const minuteOfDay = Number(part('hour')) * 60 + Number(part('minute'));
  return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].includes(day) && minuteOfDay >= 420 && minuteOfDay < 960;
}

function parseSearch(query: string) {
  const normalized = query.toLowerCase();
  const area = areas.find((candidate) => normalized.includes(candidate)) ?? null;
  const roomType = roomTypes.find((candidate) => candidate.aliases.some((alias) => normalized.includes(alias)))?.key ?? null;
  const maxMatch = normalized.match(/(?:under|below|less than|max(?:imum)?)\s+(?:ksh?\s*)?([\d,.]+)\s*(k)?/i);
  let maxRent: number | null = null;
  if (maxMatch) {
    const amount = Number(maxMatch[1].replace(/,/g, ''));
    if (Number.isFinite(amount)) maxRent = Math.round(amount * (maxMatch[2] ? 1000 : 1));
  }
  const amenities = ['wifi', 'wi-fi', 'water', 'security', 'furnished', 'kitchen'].filter((word) => normalized.includes(word));
  return { area, roomType, maxRent, amenities };
}

async function sendWhatsApp(to: string, body: string) {
  const accessToken = Deno.env.get('WHATSAPP_ACCESS_TOKEN');
  const phoneNumberId = Deno.env.get('WHATSAPP_PHONE_NUMBER_ID');
  if (!accessToken || !phoneNumberId) throw new Error('WhatsApp sending credentials are not configured.');
  const response = await fetch(`https://graph.facebook.com/${graphVersion}/${phoneNumberId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { preview_url: true, body: body.slice(0, 4000) } }),
  });
  if (!response.ok) throw new Error(`WhatsApp message delivery failed (${response.status}).`);
}

function accountMenuText() {
  return 'Chuka Comrades Hostel Search\n\nSelect account type:\n1. Student\n\nReply 1 or STUDENT to continue.\nSearch hours: Monday–Saturday, 7:00am–4:00pm EAT.';
}

function studentSearchPrompt() {
  return 'Student search selected. Send your registration number, followed by any filters. Example:\nEB24/74493/24 Marine bedsitter under 10k Wi-Fi\n\nUse the registration number on your Chuka Comrades profile; formats may vary. Filters: Marine, Chuka Town, Mungoni, Slaughter, Lowlands; bedsitter, single room, one-room or shared room; rent limit and Wi-Fi, water, security, furnished or kitchen.';
}

function formatResults(hostels: ListedHostel[], filters: ReturnType<typeof parseSearch>, photos: Record<string, string[]>) {
  const rooms = hostels.flatMap((hostel) => (hostel.hostel_rooms ?? []).map((room) => ({ hostel, room })))
    .filter(({ hostel, room }) => (!filters.area || hostel.area.toLowerCase() === filters.area)
      && (!filters.roomType || room.room_type.toLowerCase().replaceAll('-', ' ').includes(filters.roomType.replaceAll('-', ' ')) || (filters.roomType === 'shared room' && room.sharing_capacity > 1))
      && (filters.maxRent === null || room.rent_kes <= filters.maxRent)
      && filters.amenities.every((amenity) => `${hostel.provided_items ?? ''} ${hostel.rent_inclusions ?? ''}`.toLowerCase().replaceAll('-', '').replaceAll(' ', '').includes(amenity.replaceAll('-', '').replaceAll(' ', ''))))
    .slice(0, 5);
  if (!rooms.length) return 'No approved available rooms matched that search. Try a different area, room type or rent limit.';
  const lines = rooms.map(({ hostel, room }, index) => {
    const rentPeriod = room.rent_period === 'monthly' ? 'month' : 'semester';
    const details = [`${index + 1}. ${hostel.name} · ${hostel.area}`, `Room ${room.room_number} · ${room.room_type}`, `Rent KSh ${room.rent_kes.toLocaleString('en-KE')}/${rentPeriod} · Deposit KSh ${room.deposit_kes.toLocaleString('en-KE')}`, `${room.sharing_capacity} ${room.sharing_capacity === 1 ? 'space' : 'spaces'}`];
    if (hostel.nearby_landmark) details.push(`Near ${hostel.nearby_landmark}`);
    if (hostel.walking_distance_minutes !== null) details.push(`${hostel.walking_distance_minutes} min walk from campus`);
    if (hostel.google_maps_url) details.push(`Map: ${hostel.google_maps_url}`);
    if (photos[room.id]?.[0]) details.push(`Room photo: ${photos[room.id][0]}`);
    return details.join('\n');
  });
  return `Available rooms in Chuka:\n\n${lines.join('\n\n')}\n\nReply with another registration number and filters to search again. Contact the landlord through the listing for viewing and booking.`;
}

async function handleMessage(admin: ReturnType<typeof createClient>, message: InboundMessage, deliver: typeof sendWhatsApp = sendWhatsApp) {
  const from = message.from ?? '';
  const body = message.text?.body?.trim() ?? '';
  const messageId = message.id;
  if (!from || !body || !messageId || message.type !== 'text') return;

  let { data: event, error: claimError } = await admin.from('whatsapp_agent_events').insert({ provider_message_id: messageId, status: 'processing' }).select('provider_message_id').maybeSingle();
  if (claimError?.code === '23505') {
    const { data: previous, error: previousError } = await admin.from('whatsapp_agent_events').select('status').eq('provider_message_id', messageId).maybeSingle();
    if (previousError) throw new Error('Could not check the incoming message status.');
    if (previous?.status !== 'failed') return;
    const retry = await admin.from('whatsapp_agent_events').update({ status: 'processing' }).eq('provider_message_id', messageId).eq('status', 'failed').select('provider_message_id').maybeSingle();
    event = retry.data;
    claimError = retry.error;
    if (!event && !claimError) return;
  }
  if (claimError || !event) throw new Error('Could not record the incoming WhatsApp message.');

  try {
    if (!inServiceWindow()) {
      await deliver(from, 'Chuka Hostel Search is currently closed. Search hours are Monday–Saturday, 7:00am–4:00pm East Africa Time.');
      await admin.from('whatsapp_agent_events').update({ status: 'replied' }).eq('provider_message_id', messageId);
      return;
    }

    const parts = body.split(/\s+/);
    const registrationNumber = parts.shift()?.toUpperCase() ?? '';
    const query = parts.join(' ').trim();
    const command = body.toLowerCase();
    if (/^(hostel|nyumba|hi|hello|help|start|menu|search)$/i.test(command)) {
      await deliver(from, accountMenuText());
    } else if (/^(1|student)$/i.test(command)) {
      await deliver(from, studentSearchPrompt());
    } else {
      // Registration number formats vary. Match case-insensitively without
      // assuming a prefix, and treat SQL LIKE characters as literal input.
      const { data: student, error: studentError } = await admin.from('student_profiles').select('user_id,registration_number,whatsapp').ilike('registration_number', escapeLikePattern(registrationNumber)).maybeSingle();
      if (studentError) throw new Error('Could not verify the student account.');
      if (!student || normalizeKenyanPhone(student.whatsapp) !== normalizeKenyanPhone(from)) {
        await deliver(from, 'We could not verify that registration number with this WhatsApp account. Send the registration number saved in your Chuka Comrades student profile from its registered WhatsApp number. Send HELP for instructions.');
      } else {
        const { data: access, error: accessError } = await admin.from('student_subscription_access')
          .select('trial_ends_at,paid_until').eq('user_id', student.user_id).maybeSingle();
        if (accessError) throw new Error('Could not check student accommodation access.');
        const now = Date.now();
        const activeTrial = access?.trial_ends_at && new Date(access.trial_ends_at).getTime() > now;
        const activePlan = access?.paid_until && new Date(access.paid_until).getTime() > now;
        if (!activeTrial && !activePlan) {
          await deliver(from, 'This student account does not currently have active Chuka Comrades accommodation access. Sign in to your account to check or renew the plan.');
          await admin.from('whatsapp_agent_events').update({ status: 'replied' }).eq('provider_message_id', messageId);
          return;
        }
        const filters = parseSearch(query);
        let hostelQuery = admin.from('hostel_listings').select('id,name,area,google_maps_url,nearby_landmark,walking_distance_minutes,provided_items,rent_inclusions,hostel_rooms!inner(id,room_number,room_type,rent_kes,rent_period,deposit_kes,sharing_capacity,availability_status)').eq('listing_status', 'approved').eq('hostel_rooms.availability_status', 'available').order('name').limit(100);
        const { data: hostelData, error: hostelError } = await hostelQuery;
        if (hostelError) throw new Error('Could not search hostel listings.');
        const hostels = (hostelData ?? []) as unknown as ListedHostel[];
        const matchingRooms = hostels.flatMap((hostel) => hostel.hostel_rooms ?? []).map((room) => room.id);
        const photos: Record<string, string[]> = {};
        if (matchingRooms.length) {
          const { data: media } = await admin.from('hostel_room_media').select('room_id,storage_path,media_type').in('room_id', matchingRooms.slice(0, 500)).eq('media_type', 'image').limit(500);
          for (const item of media ?? []) {
            const url = admin.storage.from('hostel-listings').getPublicUrl(item.storage_path).data.publicUrl;
            photos[item.room_id] = [...(photos[item.room_id] ?? []), url];
          }
        }
        await deliver(from, formatResults(hostels, filters, photos));
      }
    }
    await admin.from('whatsapp_agent_events').update({ status: 'replied' }).eq('provider_message_id', messageId);
  } catch (error) {
    await admin.from('whatsapp_agent_events').update({ status: 'failed' }).eq('provider_message_id', messageId);
    throw error;
  }
}

Deno.serve(async (request) => {
  const verifyToken = Deno.env.get('WHATSAPP_VERIFY_TOKEN');
  const appSecret = Deno.env.get('WHATSAPP_APP_SECRET');
  const localBridgeToken = Deno.env.get('WHATSAPP_LOCAL_BRIDGE_TOKEN');
  if (request.method === 'GET') {
    if (!verifyToken) return new Response('WhatsApp webhook is not configured.', { status: 503 });
    const url = new URL(request.url);
    if (url.searchParams.get('hub.mode') === 'subscribe' && equalConstantTime(url.searchParams.get('hub.verify_token') ?? '', verifyToken)) {
      return new Response(url.searchParams.get('hub.challenge') ?? '', { status: 200, headers: { 'Content-Type': 'text/plain' } });
    }
    return new Response('Webhook verification failed.', { status: 403 });
  }
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  const authorization = request.headers.get('authorization') ?? '';
  const isLocalBridge = Boolean(localBridgeToken && authorization.startsWith('Bearer ') && equalConstantTime(authorization.slice(7), localBridgeToken));
  if (!isLocalBridge && (!verifyToken || !appSecret)) return json({ error: 'Configure WHATSAPP_VERIFY_TOKEN and WHATSAPP_APP_SECRET, or use the local PC bridge.' }, 503);
  const rawBody = new Uint8Array(await request.arrayBuffer());
  if (!isLocalBridge && !await validMetaSignature(rawBody, request.headers.get('x-hub-signature-256'), appSecret!)) return json({ error: 'Invalid webhook signature.' }, 401);

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl || !serviceRoleKey) return json({ error: 'Database service is unavailable.' }, 503);
    const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
    if (isLocalBridge) {
      const incoming = JSON.parse(new TextDecoder().decode(rawBody)) as LocalBridgeMessage;
      if (!incoming.messageId || !incoming.from || !incoming.body || incoming.body.length > 3000) return json({ error: 'Provide messageId, from and a text body under 3,000 characters.' }, 400);
      let reply = '';
      await handleMessage(admin, { id: incoming.messageId, from: incoming.from, type: 'text', text: { body: incoming.body } }, async (_to, text) => { reply = text; });
      return json({ reply });
    }
    const payload = JSON.parse(new TextDecoder().decode(rawBody)) as MetaPayload;
    const messages = (payload.entry ?? []).flatMap((entry) => (entry.changes ?? []).flatMap((change) => change.value?.messages ?? []));
    for (const message of messages) await handleMessage(admin, message);
    return json({ received: true });
  } catch (error) {
    console.error('WhatsApp agent processing failed:', error);
    return json({ error: 'Could not process the WhatsApp message.' }, 500);
  }
});
