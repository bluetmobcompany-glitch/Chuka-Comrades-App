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

Supabase requires Firebase ID tokens to include the `role: authenticated` custom claim. The app calls the `ensureSupabaseRole` Firebase callable function after sign-in; it sets that claim only on the caller's own account and refreshes the ID token before loading Supabase data. Deploy it to the same Firebase project as the app:

```powershell
firebase login
firebase deploy --project <your-firebase-project-id> --only functions:ensureSupabaseRole
```

Firebase requires the project to use the Blaze plan to deploy Cloud Functions. Review Google Cloud billing and set a budget alert before enabling it. After deployment, sign out and sign in again so the account receives its claim. Without this function the student, landlord, and manager data calls will fail with database permission errors.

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
