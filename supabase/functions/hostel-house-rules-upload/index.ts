import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5.9.6";

const FIREBASE_PROJECT_ID = "chuka-comrades-app";
const FIREBASE_JWKS = createRemoteJWKSet(new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"));
const BUCKET = "hostel-house-rules";
const MAX_BYTES = 10 * 1024 * 1024;
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
});

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const token = (req.headers.get("Authorization") || "").match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Sign in to Chuka Comrades first." }, 401);

  let userId = "";
  try {
    const verified = await jwtVerify(token, FIREBASE_JWKS, {
      issuer: `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`,
      audience: FIREBASE_PROJECT_ID,
      algorithms: ["RS256"],
      clockTolerance: 5,
    });
    const claims = verified.payload as Record<string, unknown>;
    if (typeof claims.sub !== "string" || !claims.sub || claims.role !== "authenticated") {
      return json({ error: "Your session is not authorised. Sign in again." }, 401);
    }
    userId = claims.sub;
  } catch {
    return json({ error: "Your session is invalid or expired. Sign in again." }, 401);
  }

  const url = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceRoleKey) return json({ error: "House rules upload service is not configured." }, 503);
  const admin = createClient(url, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: application, error: appError } = await admin.from("landlord_applications")
    .select("status").eq("user_id", userId).maybeSingle();
  if (appError || application?.status !== "approved") {
    return json({ error: "Only approved landlords can upload house rules documents." }, 403);
  }

  if (req.headers.get("content-type")?.includes("application/json")) {
    let body: any;
    try { body = await req.json(); } catch { return json({ error: "Invalid request body." }, 400); }
    if (body?.action !== "delete" || typeof body.path !== "string" || !body.path.startsWith(userId + "/")) {
      return json({ error: "Invalid document removal request." }, 400);
    }
    const { error } = await admin.storage.from(BUCKET).remove([body.path]);
    if (error) return json({ error: "Could not remove the unused house rules document." }, 500);
    return json({ success: true });
  }

  let form: FormData;
  try { form = await req.formData(); } catch { return json({ error: "Upload form is invalid." }, 400); }
  const listingId = String(form.get("listing_id") || "");
  const file = form.get("file");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(listingId)) {
    return json({ error: "Invalid hostel listing identifier." }, 400);
  }
  if (!(file instanceof File)) return json({ error: "Choose a house rules document to upload." }, 400);
  if (!file.size || file.size > MAX_BYTES) return json({ error: "House rules document must be between 1 byte and 10 MB." }, 400);

  const extension = file.name.split(".").pop()?.toLowerCase() || "";
  const allowedExtensions = ["pdf", "doc", "docx"];
  const allowedTypes = [
    "application/pdf",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ];
  if (!allowedExtensions.includes(extension) || (file.type && !allowedTypes.includes(file.type))) {
    return json({ error: "Upload a PDF, DOC or DOCX document." }, 400);
  }

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "-").slice(-120);
  const path = `${userId}/${listingId}/house-rules-${Date.now()}-${safeName}`;
  const { error: uploadError } = await admin.storage.from(BUCKET).upload(path, file, {
    contentType: file.type || (extension === "pdf" ? "application/pdf" : extension === "doc" ? "application/msword" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
    upsert: false,
  });
  if (uploadError) return json({ error: uploadError.message || "Could not upload the house rules document." }, 500);

  const { data: publicData } = admin.storage.from(BUCKET).getPublicUrl(path);
  return json({ success: true, path, public_url: publicData.publicUrl });
});
