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

The student onboarding migration creates the student profile and private ID-verification storage bucket. To manage the database from this folder:

```powershell
supabase login
supabase link --project-ref <your-supabase-project-ref>
supabase migration list
supabase db push
```

Review the linked project and pending migration list before running `supabase db push`; it changes the hosted database.

## GitHub

GitHub Actions builds the app on pushes and pull requests to `main`. The production build needs no credentials. Local `.env.local` files and Supabase CLI state are ignored by Git.

## Current scope

The landing page, role-based sign-in dialog, password reset/show-hide controls, and student onboarding form are in place. Payment checkout, landlord onboarding/listings, accommodation manager tools, and WhatsApp search will be added in later sections.
## GitHub Pages

The `main` branch automatically builds and deploys to <https://bluetmobcompany-glitch.github.io/Chuka-Comrades-App/> using GitHub Actions. The workflow reads the eight `VITE_*` client config values from repository Actions secrets. These values are public browser config and appear in the built JavaScript; do not store service-role or private keys there.

For Firebase sign-in on the published site, add `bluetmobcompany-glitch.github.io` to Firebase Authentication's authorized domains.
