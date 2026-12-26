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

async function verifyPaystack(reference: string, secret: string) {
  const response = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
    headers: { Authorization: `Bearer ${secret}` },
    signal: AbortSignal.timeout(20000),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.status || !result?.data) throw new Error(result?.message || "Could not verify Paystack payment");
  return result.data;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const token = (req.headers.get("Authorization") || "").match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Sign in to Chuka Comrades first." }, 401);

  let claims: Record<string, unknown>;
  try {
    const verified = await jwtVerify(token, FIREBASE_JWKS, {
      issuer: `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`,
      audience: FIREBASE_PROJECT_ID,
      algorithms: ["RS256"],
      clockTolerance: 5,
    });
    claims = verified.payload as Record<string, unknown>;
    if (typeof claims.sub !== "string" || !claims.sub) {
      return json({ error: "Your session is not authorised. Sign in again." }, 401);
    }
  } catch {
    return json({ error: "Your session is invalid or expired. Sign in again." }, 401);
  }

  const userId = claims.sub as string;
  const email = typeof claims.email === "string" ? claims.email.trim().toLowerCase() : "";
  if (!email) return json({ error: "Your Google account must provide an email address for Paystack." }, 400);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
  if (!url || !serviceRoleKey || !secret) return json({ error: "Hostel Paystack service is not configured." }, 503);
  const admin = createClient(url, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Request body must be valid JSON." }, 400); }

  if (body?.action === "initialize") {
    const listingId = typeof body.hostel_id === "string" ? body.hostel_id : "";
    if (!listingId) return json({ error: "Choose a hostel to publish." }, 400);

    const { data: application, error: appError } = await admin.from("landlord_applications")
      .select("status").eq("user_id", userId).maybeSingle();
    if (appError || application?.status !== "approved") return json({ error: "Only approved landlords can publish hostels." }, 403);

    const { data: listing, error: listingError } = await admin.from("hostel_listings")
      .select("id,name,landlord_user_id,listing_status").eq("id", listingId).eq("landlord_user_id", userId).maybeSingle();
    if (listingError || !listing) return json({ error: "Hostel listing not found for this account." }, 404);
    if (listing.listing_status !== "hidden") return json({ error: "This hostel is already published." }, 409);

    const { count, error: roomsError } = await admin.from("hostel_rooms")
      .select("id", { count: "exact", head: true }).eq("hostel_id", listingId);
    if (roomsError || !count || count < 1) return json({ error: "Add at least one room before publishing." }, 400);

    const roomCount = Number(count);
    const { data: previousPayment } = await admin.from("hostel_listing_payments")
      .select("id,room_count,status").eq("listing_id", listingId).eq("status", "paid")
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (previousPayment && Number(previousPayment.room_count) === roomCount) {
      const { error: publishError } = await admin.from("hostel_listings")
        .update({ listing_status: "published", updated_at: new Date().toISOString() })
        .eq("id", listingId).eq("landlord_user_id", userId);
      if (publishError) return json({ error: "Could not publish this already-paid hostel. Please retry." }, 500);
      return json({ success: true, published: true, listing_id: listingId, room_count: roomCount });
    }
    const amountKes = roomCount * 200;
    const amountSubunits = amountKes * 100;
    const reference = `hostel-${crypto.randomUUID().replaceAll("-", "")}`;
    const { error: insertError } = await admin.from("hostel_listing_payments").insert({
      listing_id: listingId,
      landlord_user_id: userId,
      reference,
      room_count: roomCount,
      amount_subunits: amountSubunits,
      currency: "KES",
      status: "pending",
    });
    if (insertError) return json({ error: "Could not create the hostel payment record." }, 500);

    const origin = req.headers.get("origin") || "https://bluetmobcompany-glitch.github.io";
    let callbackUrl: string;
    try {
      const parsed = new URL(origin);
      const allowed = parsed.hostname === "bluetmobcompany-glitch.github.io" ||
        parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
      if (!allowed) throw new Error("Untrusted app origin");
      const basePath = parsed.hostname === "bluetmobcompany-glitch.github.io" ? "/Chuka-Comrades-App/" : "/";
      callbackUrl = `${parsed.origin}${basePath}?hostel_payment=1#/hostel/landlord`;
    } catch {
      await admin.from("hostel_listing_payments").update({ status: "failed" }).eq("reference", reference);
      return json({ error: "Unable to create a trusted Paystack return URL." }, 400);
    }

    let result: any = null;
    try {
      const response = await fetch("https://api.paystack.co/transaction/initialize", {
        method: "POST",
        headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          amount: amountSubunits,
          currency: "KES",
          reference,
          callback_url: callbackUrl,
          metadata: { purpose: "chuka_hostel_room_listing_fee", hostel_id: listingId, room_count: roomCount, user_id: userId },
        }),
        signal: AbortSignal.timeout(20000),
      });
      result = await response.json().catch(() => null);
      if (!response.ok || !result?.status || !result?.data?.authorization_url) {
        await admin.from("hostel_listing_payments").update({
          status: "failed",
          failure_reason: String(result?.message || "Paystack initialization failed").slice(0, 500),
        }).eq("reference", reference);
        return json({ error: result?.message || "Paystack could not start checkout. Please retry." }, 502);
      }
    } catch (error) {
      await admin.from("hostel_listing_payments").update({
        status: "failed",
        failure_reason: String(error instanceof Error ? error.message : "Paystack connection timed out").slice(0, 500),
      }).eq("reference", reference);
      return json({ error: "Paystack took too long to respond. Your hostel is saved as hidden; please retry publishing." }, 504);
    }

    const { error: checkoutUpdateError } = await admin.from("hostel_listing_payments").update({
      authorization_url: result.data.authorization_url,
      access_code: result.data.access_code || null,
    }).eq("reference", reference);
    if (checkoutUpdateError) {
      return json({ error: "Paystack checkout was created, but the payment record could not be updated. Please retry from My hostels." }, 500);
    }

    return json({
      success: true,
      reference,
      room_count: roomCount,
      fee_per_room_kes: 200,
      total_kes: amountKes,
      authorization_url: result.data.authorization_url,
    });
  }

  if (body?.action === "verify") {
    const reference = typeof body.reference === "string" ? body.reference.trim() : "";
    if (!/^hostel-[A-Za-z0-9-]{12,80}$/.test(reference)) return json({ error: "Invalid hostel payment reference." }, 400);

    const { data: payment, error } = await admin.from("hostel_listing_payments")
      .select("reference,listing_id,landlord_user_id,room_count,amount_subunits,currency,status")
      .eq("reference", reference).eq("landlord_user_id", userId).maybeSingle();
    if (error || !payment) return json({ error: "Hostel payment not found for this account." }, 404);
    if (payment.status === "paid") return json({ success: true, listing_id: payment.listing_id, already_completed: true });
    if (payment.status !== "pending") return json({ error: "This hostel payment is no longer pending." }, 409);

    try {
      const transaction = await verifyPaystack(reference, secret);
      if (transaction.status !== "success" || transaction.reference !== reference ||
          transaction.currency !== payment.currency || Number(transaction.amount) !== Number(payment.amount_subunits)) {
        return json({ error: "Paystack payment does not match the expected amount." }, 402);
      }
      const { data: completion, error: completionError } = await admin.rpc("complete_hostel_listing_payment", { p_reference: reference });
      if (completionError) return json({ error: "Payment verified but publishing needs a retry. Contact support with your reference." }, 500);
      return json({ success: true, ...completion });
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Payment is not confirmed yet." }, 402);
    }
  }

  return json({ error: "Unsupported hostel payment action." }, 400);
});
