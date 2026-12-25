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
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.status || !result?.data) {
    throw new Error(result?.message || "Could not verify Paystack payment");
  }
  return result.data;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const tokenMatch = (req.headers.get("Authorization") || "").match(/^Bearer\s+(.+)$/i);
  if (!tokenMatch) return json({ error: "Sign in with Google first" }, 401);

  let claims: Record<string, unknown>;
  try {
    const verified = await jwtVerify(tokenMatch[1], FIREBASE_JWKS, {
      issuer: `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`,
      audience: FIREBASE_PROJECT_ID,
      algorithms: ["RS256"],
      clockTolerance: 5,
    });
    claims = verified.payload as Record<string, unknown>;
    if (typeof claims.sub !== "string" || !claims.sub || claims.role !== "authenticated") {
      return json({ error: "Your Google session is not authorized. Please sign in again." }, 401);
    }
  } catch {
    return json({ error: "Your Google session is invalid or expired. Please sign in again." }, 401);
  }

  const userId = claims.sub as string;
  const email = typeof claims.email === "string" ? claims.email.trim() : "";
  if (!email) return json({ error: "Your Google account did not provide an email address." }, 400);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
  if (!supabaseUrl || !serviceRoleKey || !secret) {
    return json({ error: "Chuka City payment service is not configured." }, 503);
  }
  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Request body must be valid JSON" }, 400); }

  if (body?.action === "status") {
    const { data: access, error } = await admin.from("chuka_city_access")
      .select("paid_at,amount_kes").eq("user_id", userId).maybeSingle();
    if (error) return json({ error: "Could not check Chuka City access" }, 500);
    return json({ has_access: Boolean(access), access });
  }

  if (body?.action === "initialize") {
    const { data: existing, error: accessError } = await admin.from("chuka_city_access")
      .select("user_id").eq("user_id", userId).maybeSingle();
    if (accessError) return json({ error: "Could not check existing access" }, 500);
    if (existing) return json({ success: true, has_access: true });

    const reference = `chuka-city-${crypto.randomUUID().replaceAll("-", "")}`;
    const { error: insertError } = await admin.from("chuka_city_payments").insert({
      user_id: userId, reference, amount_subunits: 5000, currency: "KES", status: "pending",
    });
    if (insertError) return json({ error: "Could not create the payment record. Please try again." }, 500);

    const origin = req.headers.get("origin") || "https://bluetmobcompany-glitch.github.io";
    let callbackUrl: string;
    try {
      const parsed = new URL(origin);
      const allowed = parsed.hostname === "bluetmobcompany-glitch.github.io" ||
        parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
      if (!allowed) throw new Error("Untrusted app origin");
      const basePath = parsed.hostname === "bluetmobcompany-glitch.github.io" ? "/Chuka-Comrades-App/" : "/";
      callbackUrl = `${parsed.origin}${basePath}#/chuka-city`;
    } catch {
      await admin.from("chuka_city_payments").update({
        status: "failed", failure_reason: "Invalid checkout origin", updated_at: new Date().toISOString(),
      }).eq("reference", reference);
      return json({ error: "Unable to create a trusted Paystack return URL" }, 400);
    }

    const paystackResponse = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        email, amount: 5000, currency: "KES", reference, callback_url: callbackUrl,
        metadata: { purpose: "chuka_city_lifetime_access", user_id: userId, payment_reference: reference },
      }),
    });
    const result = await paystackResponse.json().catch(() => null);
    if (!paystackResponse.ok || !result?.status || !result?.data?.authorization_url) {
      await admin.from("chuka_city_payments").update({
        status: "failed", failure_reason: String(result?.message || "Paystack initialization failed").slice(0, 500),
        updated_at: new Date().toISOString(),
      }).eq("reference", reference);
      return json({ error: result?.message || "Paystack could not start checkout. Please try again." }, 502);
    }
    await admin.from("chuka_city_payments").update({
      authorization_url: result.data.authorization_url, access_code: result.data.access_code || null,
      updated_at: new Date().toISOString(),
    }).eq("reference", reference);
    return json({ success: true, reference, fee_kes: 50, authorization_url: result.data.authorization_url });
  }

  if (body?.action === "verify") {
    const reference = typeof body.reference === "string" ? body.reference.trim() : "";
    if (!/^chuka-city-[A-Za-z0-9-]{12,80}$/.test(reference)) return json({ error: "Invalid payment reference" }, 400);
    const { data: payment, error: lookupError } = await admin.from("chuka_city_payments")
      .select("reference,user_id,amount_subunits,currency,status")
      .eq("reference", reference).eq("user_id", userId).maybeSingle();
    if (lookupError || !payment) return json({ error: "Payment not found for this Google account" }, 404);
    if (payment.status === "paid") return json({ success: true, has_access: true, already_completed: true });
    if (payment.status !== "pending") return json({ error: "This payment is no longer pending" }, 402);

    try {
      const transaction = await verifyPaystack(reference, secret);
      if (transaction.status !== "success" || transaction.reference !== reference ||
          transaction.currency !== "KES" || Number(transaction.amount) !== 5000) {
        throw new Error("Paystack payment details do not match the KSh 50 Chuka City fee");
      }
      const { data: completed, error: completionError } = await admin.rpc(
        "complete_chuka_city_payment", { p_reference: reference },
      );
      if (completionError || !completed?.success) throw new Error("Payment was verified but access activation needs a retry");
      return json({ success: true, has_access: true, already_completed: Boolean(completed.already_completed) });
    } catch (error) {
      return json({ success: false, error: error instanceof Error ? error.message : "Payment is not confirmed yet" }, 402);
    }
  }

  return json({ error: "Unsupported Chuka City action" }, 400);
});
