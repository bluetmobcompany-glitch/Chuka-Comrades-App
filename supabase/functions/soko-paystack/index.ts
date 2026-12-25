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

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
  });
}

const allowedCategories = [
  "Electronics", "Fashion", "Books & Notes", "Food & Groceries",
  "Beauty & Personal Care", "Home & Living", "Services", "Sports & Gaming", "Other",
];
const allowedConditions = ["New", "Like New", "Good", "Fair", "Service"];

async function verifyPaystack(reference: string, secret: string) {
  const response = await fetch(
    `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
    { headers: { Authorization: `Bearer ${secret}` } },
  );
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.status || !result?.data) {
    throw new Error(result?.message || "Could not verify the Paystack transaction");
  }
  return result.data;
}

async function completePayment(admin: any, reference: string, secret: string) {
  const { data: payment, error } = await admin.from("soko_payments")
    .select("reference,amount_subunits,currency,status")
    .eq("reference", reference)
    .maybeSingle();
  if (error || !payment) throw new Error("Payment record was not found");

  if (payment.status === "paid") {
    const { data: paidRow } = await admin.from("soko_payments")
      .select("listing_id").eq("reference", reference).single();
    return { success: true, listing_id: paidRow?.listing_id, already_completed: true };
  }
  if (payment.status !== "pending") throw new Error("This payment is no longer pending");

  const transaction = await verifyPaystack(reference, secret);
  if (
    transaction.status !== "success" ||
    transaction.reference !== reference ||
    transaction.currency !== payment.currency ||
    Number(transaction.amount) !== Number(payment.amount_subunits)
  ) {
    throw new Error("Paystack payment details do not match the expected amount");
  }

  const { data: completion, error: completionError } = await admin.rpc(
    "complete_soko_listing_payment",
    { p_reference: reference },
  );
  if (completionError) throw new Error("Payment was verified but listing publication needs a retry");
  return completion;
}

export default {
  fetch: async (req: Request) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
    if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

    const authorization = req.headers.get("Authorization") || "";
    const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
    if (!tokenMatch) return json({ error: "Sign in to Chuka Comrades first" }, 401);

    let userClaims: Record<string, unknown>;
    try {
      const verified = await jwtVerify(tokenMatch[1], FIREBASE_JWKS, {
        issuer: `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`,
        audience: FIREBASE_PROJECT_ID,
        algorithms: ["RS256"],
        clockTolerance: 5,
      });
      userClaims = verified.payload as Record<string, unknown>;
      if (typeof userClaims.sub !== "string" || !userClaims.sub || userClaims.role !== "authenticated") {
        return json({ error: "Your Chuka Comrades session is not authorized. Please sign in again." }, 401);
      }
    } catch {
      return json({ error: "Your Chuka Comrades session is invalid or expired. Please sign in again." }, 401);
    }

    const userId = userClaims.sub as string;
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceRoleKey) {
      return json({ error: "Payment service is not configured. Please contact the Soko team." }, 503);
    }
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
    if (!secret) return json({ error: "Paystack is not configured yet. Please contact the Soko team." }, 503);

    let body: any;
    try { body = await req.json(); } catch { return json({ error: "Request body must be valid JSON" }, 400); }

    if (body?.action === "verify_listing") {
      const reference = typeof body.reference === "string" ? body.reference.trim() : "";
      if (!/^soko-[A-Za-z0-9-]{12,80}$/.test(reference)) return json({ error: "Invalid payment reference" }, 400);

      const { data: ownedPayment, error: lookupError } = await admin
        .from("soko_payments").select("id").eq("reference", reference).eq("user_id", userId).maybeSingle();
      if (lookupError || !ownedPayment) return json({ error: "Payment not found for this account" }, 404);

      try {
        const result = await completePayment(admin, reference, secret);
        return json({ success: true, ...result });
      } catch (error) {
        return json({ success: false, error: error instanceof Error ? error.message : "Payment is not confirmed yet" }, 402);
      }
    }


    if (body?.action === "verify_request") {
      const reference = typeof body.reference === "string" ? body.reference.trim() : "";
      if (!/^soko-request-[A-Za-z0-9-]{12,80}$/.test(reference)) return json({ error: "Invalid request payment reference" }, 400);
      const { data: ownedPayment, error: lookupError } = await admin.from("soko_request_payments").select("id").eq("reference", reference).eq("user_id", userId).maybeSingle();
      if (lookupError || !ownedPayment) return json({ error: "Request payment not found for this account" }, 404);
      try {
        const { data: payment } = await admin.from("soko_request_payments").select("reference,amount_subunits,currency,status").eq("reference", reference).single();
        if (payment.status === "paid") {
          const { data: paidRow } = await admin.from("soko_request_payments").select("request_id").eq("reference", reference).single();
          return json({ success: true, request_id: paidRow?.request_id, already_completed: true });
        }
        if (payment.status !== "pending") throw new Error("This request payment is no longer pending");
        const transaction = await verifyPaystack(reference, secret);
        if (transaction.status !== "success" || transaction.reference !== reference || transaction.currency !== payment.currency || Number(transaction.amount) !== Number(payment.amount_subunits)) {
          throw new Error("Paystack payment details do not match the expected KSh 20 request fee");
        }
        const { data: completion, error: completionError } = await admin.rpc("complete_soko_request_payment", { p_reference: reference });
        if (completionError) throw new Error("Payment was verified but request publication needs a retry");
        return json({ success: true, ...completion });
      } catch (error) {
        return json({ success: false, error: error instanceof Error ? error.message : "Payment is not confirmed yet" }, 402);
      }
    }

    if (body?.action === "initialize_request") {
      const request = body?.request ?? {};
      const title = typeof request.title === "string" ? request.title.trim() : "";
      const description = typeof request.description === "string" ? request.description.trim().slice(0, 2000) : "";
      const category = typeof request.category === "string" ? request.category : "";
      const location = typeof request.location === "string" ? request.location.trim().slice(0, 100) : "Chuka";
      if (title.length < 3 || title.length > 120) return json({ error: "Request title must be 3-120 characters" }, 400);
      if (!allowedCategories.includes(category)) return json({ error: "Choose a valid Soko category" }, 400);
      if (location.length < 1) return json({ error: "Enter a request location" }, 400);
      const { data: profile, error: profileError } = await admin.from("profiles").select("email,display_name,phone,whatsapp").eq("id", userId).maybeSingle();
      if (profileError || !profile?.phone || !profile?.whatsapp) return json({ error: "Save your Soko phone and WhatsApp details before requesting" }, 400);
      const phone = String(profile.phone).replace(/\D/g, "");
      const whatsapp = String(profile.whatsapp).replace(/\D/g, "");
      if (!/^254[17][0-9]{8}$/.test(phone) || !/^254[17][0-9]{8}$/.test(whatsapp)) return json({ error: "Update your Soko phone and WhatsApp details to valid Kenyan numbers" }, 400);
      const reference = `soko-request-${crypto.randomUUID().replaceAll("-", "")}`;
      const payload = { buyer_name: (profile.display_name || "Chuka Comrade").trim().slice(0, 100), buyer_whatsapp: whatsapp, title, description, category, location };
      const { data: submission, error: submitError } = await admin.rpc("submit_soko_request", { p_user_id: userId, p_buyer_phone: phone, p_reference: reference, p_payload: payload });
      if (submitError || !submission?.success) return json({ error: "Could not submit this request. Please try again." }, 500);
      if (!submission.requires_payment) return json({ success: true, requires_payment: false, request: submission.request, free_requests_remaining: submission.free_requests_remaining });
      const email = profile.email || userClaims.email;
      if (!email) {
        await admin.from("soko_request_payments").update({ status: "failed", failure_reason: "Missing checkout email" }).eq("reference", reference);
        return json({ error: "Your Chuka Comrades account needs an email address for Paystack checkout" }, 400);
      }
      const origin = req.headers.get("origin") || "https://bluetmobcompany-glitch.github.io";
      let callbackUrl: string;
      try {
        const parsedOrigin = new URL(origin);
        const allowed = parsedOrigin.hostname === "bluetmobcompany-glitch.github.io" || parsedOrigin.hostname === "localhost" || parsedOrigin.hostname === "127.0.0.1";
        if (!allowed) throw new Error("Untrusted app origin");
        const basePath = parsedOrigin.hostname === "bluetmobcompany-glitch.github.io" ? "/Chuka-Comrades-App/" : "/";
        callbackUrl = `${parsedOrigin.origin}${basePath}#/soko`;
      } catch {
        await admin.from("soko_request_payments").update({ status: "failed", failure_reason: "Invalid checkout origin" }).eq("reference", reference);
        return json({ error: "Unable to create a trusted checkout return URL" }, 400);
      }
      const paystackResponse = await fetch("https://api.paystack.co/transaction/initialize", {
        method: "POST", headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
        body: JSON.stringify({ email, amount: 2000, currency: "KES", reference, callback_url: callbackUrl, metadata: { purpose: "soko_buyer_request_fee", payment_reference: reference, user_id: userId } }),
      });
      const paystackResult = await paystackResponse.json().catch(() => null);
      if (!paystackResponse.ok || !paystackResult?.status || !paystackResult?.data?.authorization_url) {
        await admin.from("soko_request_payments").update({ status: "failed", failure_reason: String(paystackResult?.message || "Paystack initialization failed").slice(0, 500) }).eq("reference", reference);
        return json({ error: paystackResult?.message || "Paystack could not start checkout. Please try again." }, 502);
      }
      await admin.from("soko_request_payments").update({ authorization_url: paystackResult.data.authorization_url, access_code: paystackResult.data.access_code || null }).eq("reference", reference);
      return json({ success: true, requires_payment: true, reference, fee_kes: 20, free_requests_remaining: 0, authorization_url: paystackResult.data.authorization_url });
    }

    if (body?.action !== "initialize_listing") return json({ error: "Unsupported payment action" }, 400);

    const listing = body?.listing ?? {};
    const title = typeof listing.title === "string" ? listing.title.trim() : "";
    const description = typeof listing.description === "string" ? listing.description.trim().slice(0, 2000) : "";
    const category = typeof listing.category === "string" ? listing.category : "";
    const condition = typeof listing.item_condition === "string" ? listing.item_condition : "";
    const location = typeof listing.location === "string" ? listing.location.trim().slice(0, 100) : "Chuka";
    const price = Number(listing.price_kes);
    const imageUrl = typeof listing.image_url === "string" ? listing.image_url : null;

    if (title.length < 3 || title.length > 120) return json({ error: "Listing title must be 3-120 characters" }, 400);
    if (!allowedCategories.includes(category)) return json({ error: "Choose a valid Soko category" }, 400);
    if (!allowedConditions.includes(condition)) return json({ error: "Choose a valid item condition" }, 400);
    if (!Number.isFinite(price) || price <= 0 || price > 100000000) return json({ error: "Enter a valid listing price greater than zero" }, 400);
    if (location.length < 1) return json({ error: "Enter a listing location" }, 400);
    if (imageUrl && !imageUrl.startsWith(Deno.env.get("SUPABASE_URL") + "/storage/v1/object/public/soko-listing-images/")) {
      return json({ error: "The listing image must be uploaded to Chuka Soko storage" }, 400);
    }

    const { data: profile, error: profileError } = await admin
      .from("profiles").select("email,display_name,phone,whatsapp").eq("id", userId).maybeSingle();
    if (profileError || !profile?.phone || !profile?.whatsapp) {
      return json({ error: "Save your Soko phone and WhatsApp details before listing" }, 400);
    }
    const email = profile.email || userClaims.email;
    if (!email) return json({ error: "Your Chuka Comrades account needs an email address for Paystack checkout" }, 400);

    const normalizedPrice = Math.round(price * 100) / 100;
    const amountSubunits = Math.round(normalizedPrice * 5); // 5% fee, represented in KES cents
    if (amountSubunits < 1) return json({ error: "The listing fee is too small to process" }, 400);
    const feeKes = amountSubunits / 100;
    const reference = `soko-${crypto.randomUUID().replaceAll("-", "")}`;
    const payload = {
      seller_name: (profile.display_name || "Chuka Comrade").trim().slice(0, 100),
      seller_whatsapp: profile.whatsapp,
      seller_phone: profile.phone,
      title, description, category, item_condition: condition,
      price_kes: normalizedPrice, location, image_url: imageUrl,
    };

    const { error: insertError } = await admin.from("soko_payments").insert({
      user_id: userId,
      reference,
      amount_subunits: amountSubunits,
      currency: "KES",
      listing_price_kes: normalizedPrice,
      fee_kes: feeKes,
      listing_payload: payload,
      status: "pending",
    });
    if (insertError) return json({ error: "Could not create the payment record. Please retry." }, 500);

    const origin = req.headers.get("origin") || "https://bluetmobcompany-glitch.github.io";
    let callbackUrl: string;
    try {
      const parsed = new URL(origin);
      const allowed = parsed.hostname === "bluetmobcompany-glitch.github.io" ||
        parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
      if (!allowed) throw new Error("Untrusted app origin");
      const basePath = parsed.hostname === "bluetmobcompany-glitch.github.io" ? "/Chuka-Comrades-App/" : "/";
      callbackUrl = `${parsed.origin}${basePath}#/soko`;
    } catch {
      await admin.from("soko_payments").update({ status: "failed", failure_reason: "Invalid checkout origin" }).eq("reference", reference);
      return json({ error: "Unable to create a trusted checkout return URL" }, 400);
    }

    const paystackResponse = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        amount: amountSubunits,
        currency: "KES",
        reference,
        callback_url: callbackUrl,
        metadata: { purpose: "soko_listing_fee", payment_reference: reference, user_id: userId },
      }),
    });
    const paystackResult = await paystackResponse.json().catch(() => null);
    if (!paystackResponse.ok || !paystackResult?.status || !paystackResult?.data?.authorization_url) {
      await admin.from("soko_payments").update({
        status: "failed",
        failure_reason: String(paystackResult?.message || "Paystack initialization failed").slice(0, 500),
      }).eq("reference", reference);
      return json({ error: paystackResult?.message || "Paystack could not start checkout. Please try again." }, 502);
    }

    await admin.from("soko_payments").update({
      authorization_url: paystackResult.data.authorization_url,
      access_code: paystackResult.data.access_code || null,
    }).eq("reference", reference);

    return json({
      success: true,
      reference,
      fee_kes: feeKes,
      authorization_url: paystackResult.data.authorization_url,
    });
  },
};
