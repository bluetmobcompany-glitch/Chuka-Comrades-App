# Chuka Comrades PWA (local rebuild)

This is a separate local rebuild workspace. It uses the broader `chuka-comrades-main.zip` as the starting reference and will incorporate the current Hostel system in stages. The existing live Hostel project is not changed by work in this folder.

## Run locally

```powershell
npm ci
Copy-Item .env.example .env.local
# Fill the Firebase and Supabase values from the existing projects.
npm run dev
```

Vite prints the local URL, usually `http://localhost:5173`.

## Shared services

- Firebase Authentication remains the identity provider.
- The existing Supabase project remains the shared data platform.
- Only browser-safe Firebase config and the Supabase anon/publishable key belong in `.env.local`.
- Never put service-role keys, private keys, or credentials in frontend variables or Git.

## Rebuild approach

The five proposed destinations are Home, Campus, Soko, Community, and Profile. Role-specific screens belong inside the same PWA. Student records remain the canonical shared identity; each module keeps its own tables and access rules. Existing Apps Script and Google Drive integrations are reference implementations and should be mapped before migration.

The archive README contained merge-conflict markers and outdated setup notes. Use this README for the new local project instead.
