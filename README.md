# Chuka Comrades Accommodation

A student accommodation app for Chuka Comrades, built with React, TypeScript, Vite, Firebase Authentication, and Supabase.

## Run locally

```powershell
npm install
Copy-Item .env.example .env.local
npm run dev
```

Open the local URL shown by Vite.

Add these browser configuration values to `.env.local`:

- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

These are client configuration values. Never put a Firebase service account, Supabase service-role key, or Supabase secret key in a `VITE_` variable or commit it to Git.

## Authentication and Supabase

Firebase handles Google and email/password sign-in. In the Supabase dashboard, enable Firebase under **Authentication → Third-Party Auth** and use the same Firebase project ID as the app config. The Supabase client forwards the signed-in Firebase ID token to Supabase.

Supabase requires Firebase ID tokens to include the `role: authenticated` custom claim. The app calls the `ensure-firebase-role` Supabase Edge Function after sign-in; it verifies the Firebase token, sets the claim only on that account using Firebase Admin credentials stored as Supabase secrets, and refreshes the ID token before loading account data. This avoids Firebase Cloud Functions and Firebase billing.

```powershell
supabase secrets set --project-ref <your-supabase-project-ref> FIREBASE_PROJECT_ID=chuka-comrades-app FIREBASE_ADMIN_SERVICE_ACCOUNT='{"type":"service_account",...}'
supabase functions deploy ensure-firebase-role --project-ref <your-supabase-project-ref>
```

Create a Firebase service account key in Google Cloud IAM for `chuka-comrades-app`, grant it the Firebase Authentication Admin role (or the minimum `firebaseauth.users.update` permission), and store the full JSON key only as the `FIREBASE_ADMIN_SERVICE_ACCOUNT` Supabase secret. Never add it to `.env`, GitHub, or a `VITE_` variable. `FIREBASE_PROJECT_ID` is `chuka-comrades-app`. After deploying and setting both secrets, sign out and back in; the function will add the role claim for each account on its next sign-in. Supabase Free includes 500,000 Edge Function invocations per month; usage beyond quotas may need a paid plan.

The onboarding migrations create student and landlord profiles and private document-verification buckets. Apply pending migrations from this folder with:

```powershell
supabase login
supabase link --project-ref <your-supabase-project-ref>
supabase migration list
supabase db push
```

Review the linked project and pending migration list before running `supabase db push`; it changes the hosted database. Landlords must accept the rules and KSh 200 per room listing fee in the sign-up form. That acceptance timestamp is recorded with their profile.

Staff access is resolved from verified Firebase email addresses. `barasasido@gmail.com` opens the accommodation manager's landlord-review queue. `sidenywafula30@gmail.com` opens the admin revenue summary. These exact emails are also enforced in Supabase policies and the admin summary function. Add the corresponding Firebase accounts first and enable email verification.

## GitHub

GitHub Actions builds the app on pushes and pull requests to `main`. The production build needs no credentials. Local `.env.local` files and Supabase CLI state are ignored by Git.

## Current scope

The landing page, role-based sign-in dialog, password reset/show-hide controls, student and landlord onboarding forms, manager landlord reviews, and admin revenue summary are in place. Landlord verification is saved as pending review; rejected landlords can correct and resubmit their details. Hostel listings, Paystack payment recording, and WhatsApp search will be added in later sections.
## GitHub Pages

The `main` branch automatically builds and deploys to <https://bluetmobcompany-glitch.github.io/Chuka-Comrades-App/> using GitHub Actions. The workflow reads the eight `VITE_*` client config values from repository Actions secrets. These values are public browser config and appear in the built JavaScript; do not store service-role or private keys there.

For Firebase sign-in on the published site, add `bluetmobcompany-glitch.github.io` to Firebase Authentication's authorized domains.
