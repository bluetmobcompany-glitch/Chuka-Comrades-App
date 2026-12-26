# Chuka Events & Clubs — deployment checklist

This feature is committed on `feature/chuka-events-clubs`. It is not live until the database migrations, Edge Functions, and Paystack configuration below are completed.

## 1. Database migrations

Apply the Events & Clubs migrations in timestamp order, after the existing Chuka Comrades migrations:

1. `20261226100000_chuka_events_clubs_foundation.sql`
2. `20261226130000_event_ticket_payments.sql`
3. `20261226150000_guest_event_ticket_checkout.sql`
4. `20261226170000_event_activation_payments.sql`
5. `20261226180000_paid_club_memberships.sql`
6. `20261226190000_event_payment_recovery.sql`
7. `20261226200000_club_management_portal.sql`
8. `20261226210000_public_club_directory.sql`
9. `20261226220000_event_reporting_metrics.sql`
10. `20261226230000_event_owner_edit_policy.sql`
11. `20261226240000_club_membership_expiry.sql`

Do not skip or reorder these migrations. The recovery migration changes the order status constraints and replaces the ticket/activation completion functions.

## 2. Supabase Edge Function secrets

Set these in the Supabase project's Edge Function secrets. Never put them in Vite variables or browser code.

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `PAYSTACK_SECRET_KEY` — use the Paystack test secret for test mode; use the live secret only after sign-off.
- `EVENT_TICKET_ENCRYPTION_KEY` — a strong random secret of at least 32 characters. Keep it stable. Existing ticket QR payloads cannot be decrypted if this key is lost or changed.

Deploy these functions:

- `event-ticket-payments`
- `event-ticket-scan`

The Firebase project ID used for token verification in both functions is `chuka-comrades-app`; it must match the Firebase Auth project used by the app.

## 3. Paystack setup

Use the existing shared Chuka Comrades Paystack webhook endpoint (do not replace it with a separate Events & Clubs URL):

`https://<SUPABASE_PROJECT_REF>.supabase.co/functions/v1/soko-paystack-webhook`

The shared webhook preserves Soko and hostel payment handling and routes Events & Clubs charge references (`act-`, `evt-`, and `clm-`) to `event-ticket-payments`. It also forwards refund lifecycle notifications to that function.

Subscribe the existing webhook to `charge.success`, `refund.pending`, `refund.processing`, `refund.needs-attention`, `refund.processed`, and `refund.failed`. Keep the same webhook URL already configured for Chuka Soko.

Use test-mode credentials and test transactions first. Organisers connect their own Kenyan settlement accounts from the organiser workspace. Clubs connect a separate settlement account from their club finance workspace.

## 4. Agreed payment rules

- Non-ticketed event activation: KSh 200.
- Paid event tickets: 5% Chuka Comrades commission; 95% organiser share; organiser bears Paystack processing fees.
- Paid club membership: 0% Chuka Comrades commission; the club bears Paystack processing fees.
- No extra platform fees are added by this feature.

## 5. Verification and go-live

GitHub Actions checks the React/TypeScript build, dependency audit, and the event payment/scanner Edge Function types.

Before production release, test at least:

- Free event activation, return callback, webhook, expired activation retry, and duplicate successful activation.
- Guest ticket purchase, quantity/stock reservations, delayed successful payment, duplicate webhook, and ticket QR retrieval.
- Sold-out/oversubscribed late payments and the resulting Paystack refund lifecycle.
- QR check-in, duplicate scans, invalid tickets, and inactive staff access.
- Free and paid club joining, membership expiry, directory opt-in/out, committee permissions, and club payout split.
- Organiser and club settlement accounts using Paystack test mode.

Do not deploy live functions or apply production migrations until the owner explicitly approves the release.
