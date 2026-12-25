# Chuka Academic Library — YouTube Search Service

A standalone Google Apps Script web app that searches YouTube Data API v3 for embeddable educational videos.

## What it does

- Searches YouTube videos by unit code, unit name, topic, or free-text query.
- Returns title, description, channel, publish date, thumbnail, watch URL, and privacy-enhanced embed URL.
- Restricts results to videos and embeddable videos, uses moderate SafeSearch, and defaults to Kenya.
- Caches identical searches for five minutes to reduce YouTube API quota use.
- Keeps the YouTube API key in Apps Script Script Properties.

## Configure the Google project

1. Open https://script.google.com/ and create a **New project**.
2. Name it **Chuka Academic Library – YouTube Search Service**.
3. Replace the default editor content with `Code.gs` from this folder.
4. In **Project Settings**, enable **Show "appsscript.json" manifest file in editor**, then replace the manifest with the file in this folder.
5. In Google Cloud Console, select or create a project, enable **YouTube Data API v3**, and create an API key. Restrict the key to YouTube Data API v3.
6. In Apps Script **Project Settings → Script Properties**, add:
   - Property: `YOUTUBE_API_KEY`
   - Value: your API key
   - Property: `SERVICE_TOKEN`
   - Value: a long random secret shared only with the Supabase Edge Function
7. Run `testService` from the editor and approve the external-request permission.
8. Deploy → New deployment → Web app:
   - Execute as: **Me**
   - Who has access: **Anyone**
9. Copy the deployed Web App URL. Store it as a secret/configuration value in the Supabase Edge Function, not in the React frontend.

## Endpoints

- Health: `GET` (no credentials; returns service status)
- Search: `POST` JSON body: `{"action":"search","q":"electrical machines","maxResults":12,"token":"<SERVICE_TOKEN>"}`

The service returns JSON. The React application should call a Supabase Edge Function, which calls this Apps Script endpoint server-to-server. Do not call the Apps Script search endpoint directly from the browser, and do not put either secret in frontend environment variables.

## Important security and quota notes

- Apps Script Web App access is public so the server-side proxy can call it. Search requests require the shared `SERVICE_TOKEN` in the POST body; configure the same secret in Supabase Edge Function secrets.
- Never expose `SERVICE_TOKEN` or `YOUTUBE_API_KEY` to the browser or commit either value to GitHub.
- Apply per-user rate limits in the Supabase Edge Function. Apps Script cache is a quota-saving optimization, not a complete abuse-control system.
- Search results are discovery suggestions. Saving a result into the Academic Library must still follow the library's review/publishing workflow.
- YouTube search quota is consumed per search request; caching and sensible limits are important.
