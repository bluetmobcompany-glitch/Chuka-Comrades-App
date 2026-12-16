# WhatsApp hostel search agent

The Supabase Edge Function `whatsapp-hostel-agent` receives WhatsApp Cloud API webhooks, checks the inbound message signature, verifies the student's registration number against the sender's registered WhatsApp number, and searches approved hostels for available rooms.

## Search message

Students send their registration number first, followed by optional search filters:

`REG/12345/2025 Marine bedsitter under 10k Wi-Fi`

Supported area filters are Marine, Chuka Town, Mungoni, Slaughter and Lowlands. Room filters include bedsitter, single room, one-room and shared room. Rent ceiling and Wi-Fi, water, security, furnished and kitchen terms are also supported when those details appear in the hostel's provided-items or rent-inclusions text. `HELP` returns the message format.

Only an existing student profile whose saved WhatsApp number matches the sending number can search. The registration number is required in each message. The agent lists only manager-approved hostels and rooms currently marked available.

## Service hours

The function accepts searches Monday through Saturday, 7:00 a.m. to 4:00 p.m. in `Africa/Nairobi`. It sends a closed-hours reply outside that window.

## Meta and Supabase setup

Create and configure a Meta WhatsApp Business Platform app and connect its business phone number. Subscribe the app webhook to the `messages` field. Set these secrets in Supabase Edge Function secrets; do not commit their values:

- `WHATSAPP_VERIFY_TOKEN` — a random string you choose and also enter in Meta's webhook setup.
- `WHATSAPP_APP_SECRET` — the Meta app secret used to validate webhook signatures.
- `WHATSAPP_ACCESS_TOKEN` — a WhatsApp Cloud API access token with message permissions.
- `WHATSAPP_PHONE_NUMBER_ID` — the Cloud API phone number ID.
- `WHATSAPP_GRAPH_API_VERSION` — optional; defaults to `v27.0` and can be changed when Meta releases a newer supported version.

The callback URL is `https://kqmbvnitltoxzgsarzfa.supabase.co/functions/v1/whatsapp-hostel-agent`. Meta must verify this URL with the same `WHATSAPP_VERIFY_TOKEN`.

Supabase secrets can be set in the project Dashboard or with `supabase secrets set`. Deploy with `supabase functions deploy whatsapp-hostel-agent --project-ref kqmbvnitltoxzgsarzfa` after the migration and secrets are configured.
