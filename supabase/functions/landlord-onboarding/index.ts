import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5.9.6";

const FIREBASE_PROJECT_ID = "chuka-comrades-app";
const FIREBASE_JWKS = createRemoteJWKSet(new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"));
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
});

function normalizeKenyanPhone(value: unknown): string {
  const digits = String(value ?? "").replace(/\D/g, "");
  if (/^0[17]\d{8}$/.test(digits)) return `254${digits.slice(1)}`;
  if (/^254[17]\d{8}$/.test(digits)) return digits;
  if (/^[17]\d{8}$/.test(digits)) return `254${digits}`;
  throw new Error("Enter a valid Kenyan mobile number, e.g. 0712345678.");
}

async function hmac(value: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value)));
  return Array.from(signature, byte => byte.toString(16).padStart(2, "0")).join("");
}

function validOwnedPath(path: unknown, uid: string): path is string {
  return typeof path === "string" && path.startsWith(`${uid}/`) &&
    !path.includes("..") && path.length < 500;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const tokenMatch = (req.headers.get("Authorization") || "").match(/^Bearer\s+(.+)$/i);
  if (!tokenMatch) return json({ error: "Sign in with Google first." }, 401);

  let claims: Record<string, unknown>;
  try {
    const verified = await jwtVerify(tokenMatch[1], FIREBASE_JWKS, {
      issuer: `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`,
      audience: FIREBASE_PROJECT_ID,
      algorithms: ["RS256"],
      clockTolerance: 5,
    });
    claims = verified.payload as Record<string, unknown>;
    if (typeof claims.sub !== "string" || !claims.sub) {
      return json({ error: "Your Google session is not authorized. Sign in again." }, 401);
    }
  } catch {
    return json({ error: "Your Google session is invalid or expired. Sign in again." }, 401);
  }

  const userId = claims.sub as string;
  const email = typeof claims.email === "string" ? claims.email.trim().toLowerCase() : "";
  if (!email) return json({ error: "Your Google account must provide an email address." }, 400);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) return json({ error: "Landlord registration is not configured." }, 503);
  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Upload landlord documents through this verified service endpoint. The browser
  // Firebase JWT is verified above; the private bucket is written with service role
  // only after the file owner, key, type and size have been checked.
  if ((req.headers.get("content-type") || "").toLowerCase().includes("multipart/form-data")) {
    let form: FormData;
    try { form = await req.formData(); } catch { return json({ error: "Could not read uploaded document." }, 400); }
    const key = form.get("document_key");
    const file = form.get("file");
    const allowedKeys = ["selfie", "id_front", "id_back", "ownership_proof"];
    if (typeof key !== "string" || !allowedKeys.includes(key) || !(file instanceof File)) {
      return json({ error: "Choose a valid landlord verification document." }, 400);
    }
    if (file.size < 1 || file.size > 10 * 1024 * 1024) return json({ error: "Each document must be 10 MB or smaller." }, 400);
    const allowedTypes = key === "ownership_proof"
      ? ["image/jpeg", "image/png", "image/webp", "application/pdf"]
      : ["image/jpeg", "image/png", "image/webp"];
    if (!allowedTypes.includes(file.type)) return json({ error: "This document must be JPG, PNG, WebP or PDF as appropriate." }, 400);
    const extension = file.type === "application/pdf" ? "pdf" : file.type.split("/")[1];
    const path = `${userId}/${key}-${crypto.randomUUID()}.${extension}`;
    const { error: uploadError } = await admin.storage.from("landlord-private").upload(path, file, {
      contentType: file.type, cacheControl: "0", upsert: false,
    });
    if (uploadError) {
      console.error("Landlord document upload failed:", uploadError.message);
      return json({ error: "Secure document upload failed. Please retry." }, 500);
    }
    return json({ path }, 201);
  }

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "Request body must be valid JSON." }, 400); }

  if (body.action === "account-check") {
    if (email === "barasasido@gmail.com") {
      return json({ account_type: "manager", is_manager: true, is_landlord: false });
    }
    const { data: byUser, error: userLookupError } = await admin.from("landlord_applications")
      .select("user_id,email").eq("user_id", userId).maybeSingle();
    if (userLookupError) return json({ error: "Could not verify account type." }, 500);
    const { data: byEmail, error: emailLookupError } = await admin.from("landlord_applications")
      .select("user_id,email").eq("email", email).maybeSingle();
    if (emailLookupError) return json({ error: "Could not verify account type." }, 500);
    const application = byUser || byEmail;
    if (!application) return json({ account_type: "student", is_landlord: false });
    return json({
      account_type: "landlord",
      is_landlord: true,
      account_matches_user: application.user_id === userId,
    });
  }

  // Manager-only review operations. Firebase identity is verified above; never trust a role supplied by the browser.
  const isAccommodationManager = email === "barasasido@gmail.com";
  if (["manager-list", "manager-documents", "manager-review"].includes(String(body.action)) && !isAccommodationManager) {
    return json({ error: "Only the authorised accommodation manager can review landlord applications." }, 403);
  }
  if (body.action === "manager-list") {
    const { data, error } = await admin.from("landlord_applications")
      .select("id,full_name,email,phone_e164,whatsapp_e164,status,review_note,created_at,reviewed_at")
      .order("created_at", { ascending: false });
    if (error) return json({ error: "Could not load landlord applications." }, 500);
    return json({ applications: data || [] });
  }
  if (body.action === "manager-documents") {
    const applicationId = typeof body.application_id === "string" ? body.application_id : "";
    const { data: application, error } = await admin.from("landlord_applications")
      .select("selfie_path,national_id_front_path,national_id_back_path,ownership_proof_path")
      .eq("id", applicationId).maybeSingle();
    if (error || !application) return json({ error: "Landlord application not found." }, 404);
    const paths = [
      ["selfie_url", application.selfie_path],
      ["id_front_url", application.national_id_front_path],
      ["id_back_url", application.national_id_back_path],
      ["ownership_proof_url", application.ownership_proof_path],
    ] as const;
    const documents: Record<string, string | null> = {};
    for (const [key, path] of paths) {
      const { data: signed, error: signError } = await admin.storage.from("landlord-private").createSignedUrl(path, 300);
      if (signError) return json({ error: "Could not create a secure document link." }, 500);
      documents[key] = signed.signedUrl;
    }
    return json({ documents });
  }
  if (body.action === "manager-review") {
    const applicationId = typeof body.application_id === "string" ? body.application_id : "";
    const status = body.status;
    const note = typeof body.review_note === "string" ? body.review_note.trim().slice(0, 2000) : "";
    if (!applicationId || !["approved", "rejected"].includes(String(status))) return json({ error: "Choose a valid application and review decision." }, 400);
    if (status === "rejected" && note.length < 5) return json({ error: "A rejection reason of at least five characters is required." }, 400);
    const { data, error } = await admin.from("landlord_applications")
      .update({ status, review_note: note || null, reviewed_at: new Date().toISOString(), reviewed_by_email: email, updated_at: new Date().toISOString() })
      .eq("id", applicationId).eq("status", "pending")
      .select("id,full_name,email,phone_e164,whatsapp_e164,status,review_note,created_at,reviewed_at").maybeSingle();
    if (error) return json({ error: "Could not save the review decision." }, 500);
    if (!data) return json({ error: "This application has already been reviewed. Refresh the list." }, 409);
    return json({ application: data });
  }

  if (body.action === "status") {
    const { data, error } = await admin.from("landlord_applications")
      .select("full_name,status,review_note,created_at,reviewed_at")
      .eq("user_id", userId).maybeSingle();
    if (error) return json({ error: "Could not load your landlord application." }, 500);
    return json({ application: data });
  }

  if (body.action !== "submit") return json({ error: "Unsupported landlord action." }, 400);

  const fullName = typeof body.full_name === "string" ? body.full_name.trim().replace(/\s+/g, " ") : "";
  const idNumber = typeof body.national_id === "string" ? body.national_id.replace(/\s/g, "") : "";
  const whatsappRaw = typeof body.whatsapp === "string" && body.whatsapp.trim() ? body.whatsapp : body.phone;
  if (fullName.length < 3 || fullName.length > 120) return json({ error: "Enter your full legal name." }, 400);
  if (!/^\d{7,9}$/.test(idNumber)) return json({ error: "Enter a valid Kenyan national ID number (7–9 digits)." }, 400);

  let phone: string;
  let whatsapp: string;
  try {
    phone = normalizeKenyanPhone(body.phone);
    whatsapp = normalizeKenyanPhone(whatsappRaw);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Enter valid phone numbers." }, 400);
  }

  const docs = body.documents as Record<string, unknown> | undefined;
  const required = ["selfie", "id_front", "id_back", "ownership_proof"] as const;
  if (!docs || required.some(key => !validOwnedPath(docs[key], userId))) {
    return json({ error: "Upload your selfie, both sides of your ID, and property ownership proof before submitting." }, 400);
  }

  // A student account that has already completed its academic identity setup cannot
  // be converted into a landlord account.
  const { data: profile, error: profileError } = await admin.from("profiles")
    .select("registration_number,class_faculty,class_course,class_year,class_semester")
    .eq("id", userId).maybeSingle();
  if (profileError) return json({ error: "Could not verify account eligibility. Please retry." }, 500);
  if (profile && (
    Boolean(profile.registration_number) || Boolean(profile.class_faculty) ||
    Boolean(profile.class_course) || Boolean(profile.class_year) || Boolean(profile.class_semester)
  )) {
    return json({ error: "This Google account is already registered as a Chuka student. Student accounts cannot register as landlords." }, 403);
  }

  const nationalIdHash = await hmac(`ke-national-id:${idNumber}`, serviceRoleKey);
  const { data: existing, error: lookupError } = await admin.from("landlord_applications")
    .select("user_id").or(`national_id_hash.eq.${nationalIdHash},phone_e164.eq.${phone}`).limit(1);
  if (lookupError) return json({ error: "Could not check for duplicate identity details." }, 500);
  if (existing?.length) return json({ error: "This national ID or phone number is already linked to a landlord application. Contact the accommodation team if you believe this is a mistake." }, 409);

  const { data, error } = await admin.from("landlord_applications").insert({
    user_id: userId,
    full_name: fullName,
    email,
    phone_e164: phone,
    whatsapp_e164: whatsapp,
    national_id_hash: nationalIdHash,
    selfie_path: docs.selfie,
    national_id_front_path: docs.id_front,
    national_id_back_path: docs.id_back,
    ownership_proof_path: docs.ownership_proof,
    status: "pending",
  }).select("full_name,status,created_at").single();

  if (error) {
    if (error.code === "23505") return json({ error: "This Google account, national ID, or phone number already has an application." }, 409);
    return json({ error: "Could not submit your landlord application. Please retry." }, 500);
  }
  return json({ application: data }, 201);
});
