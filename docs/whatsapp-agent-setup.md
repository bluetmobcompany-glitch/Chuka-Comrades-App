# WhatsApp hostel search agent

The Supabase Edge Function `whatsapp-hostel-agent` receives WhatsApp Cloud API webhooks, checks the inbound message signature, verifies the student's registration number against the sender's registered WhatsApp number, and searches approved hostels for available rooms.

## Search message

Students send their registration number first, followed by optional search filters:

`REG/12345/2025 Marine bedsitter under 10k Wi-Fi`

Supported area filters are Marine, Chuka Town, Mungoni, Slaughter and Lowlands. Room filters include bedsitter, single room, one-room and shared room. Rent ceiling and Wi-Fi, water, security, furnished and kitchen terms are also supported when those details appear in the hostel's provided-items or rent-inclusions text. `HELP` returns the message format.

Only an existing student profile whose saved WhatsApp number matches the sending number can search. The registration number is required in each message. The agent lists only manager-approved hostels and rooms currently marked available.

## Service hours

The function accepts searches Monday through Saturday, 7:00 a.m. to 4:00 p.m. in `Africa/Nairobi`. It sends a closed-hours reply outside that window.

## Run it from your PC

The local client uses `whatsapp-web.js` to connect through WhatsApp Web. It is unofficial and can stop working when WhatsApp changes its web client; use a dedicated WhatsApp number for the agent. Keep the PC and the terminal running during the service hours. Its linked-device session is saved under `.wwebjs_auth` and ignored by Git.

The local client never receives the Supabase service-role key. It calls the Edge Function using a separate high-entropy bridge token; the Edge Function keeps the database key server-side and performs student verification and hostel search.

1. In Supabase Dashboard → Edge Function Secrets, set `WHATSAPP_LOCAL_BRIDGE_TOKEN` to a long random value. Keep it private.
2. Copy `whatsapp-local-agent/.env.example` to `whatsapp-local-agent/.env`, and set the same token in that file. The `.env` file and WhatsApp session are ignored by Git.
3. From the repository root, deploy the Edge Function: `supabase functions deploy whatsapp-hostel-agent --project-ref kqmbvnitltoxzgsarzfa --no-verify-jwt`.
4. In PowerShell, run `cd whatsapp-local-agent`, `npm install`, then `npm start`.
5. Scan the QR code in the terminal from the dedicated phone: WhatsApp → Linked devices → Link a device.

The Supabase project must have the `20261216180000_whatsapp_hostel_agent.sql` migration applied before the Edge Function processes messages. The previous Meta Cloud API webhook handler remains available as an alternative, but this PC setup does not require Meta credentials or a public callback URL.
