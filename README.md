# Chuka Comrades — Landing Page Reference

This is the original Chuka Comrades landing page copied from the supplied reference ZIP, with its required UI components, styles, Firebase/Supabase browser clients, class catalogue, and original brand images. Other app sections are intentionally not included.

## Run locally

1. Install Node.js 24.12 or later (the Firebase 13 packages in the supplied lockfile require Node 24.12+).
2. Copy `.env.example` to `.env.local` and fill in the Firebase Web App settings and Supabase URL + anon/publishable key.
3. Run `npm ci`.
4. Run `npm run dev`.

Build with `npm run build`.

Firebase Authentication must have Google sign-in enabled and the local/deployed domain authorized. Supabase must be configured for Firebase third-party JWT authentication and the required `profiles` and `student_profiles` tables/storage policies must exist for profile and class features. Never put a Supabase service-role key in this frontend.

The landing page source and its styles are retained unchanged from the supplied reference. The app shell is deliberately limited to rendering that landing page; other sections will be added separately after discussion.
