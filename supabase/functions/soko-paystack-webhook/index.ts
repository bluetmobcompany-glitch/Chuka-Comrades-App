import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const headers = { "Content-Type": "application/json; charset=utf-8" };
function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers });
}
function toHex(bytes: Uint8Array) {
  return Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("");
}
async function validSignature(rawBody: string, signature: string, secret: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody)));
  const expected = toHex(digest);
  if (expected.length !== signature.length) return false;
  let difference = 0;
  for (let i = 0; i < expected.length; i++) difference |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return difference === 0;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
  const url = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!secret || !url || !serviceRoleKey) return json({ error: "Webhook is not configured" }, 503);
  const rawBody = await req.text();
  const signature = req.headers.get("x-paystack-signature") || "";
  if (!signature || !(await validSignature(rawBody, signature, secret))) return json({ error: "Invalid webhook signature" }, 401);
  let event: any;
  try { event = JSON.parse(rawBody); } catch { return json({ error: "Invalid JSON payload" }, 400); }
  // Route Events & Clubs Paystack notifications through the existing shared webhook.
  // Soko and hostel payment handling below remains unchanged.
  const eventReference = typeof event?.data?.reference === "string" ? event.data.reference : "";
  const isEventsCharge = event?.event === "charge.success" &&
    (/^act-[a-f0-9]{32}$/.test(eventReference) ||
     /^evt-[a-f0-9]{32}$/.test(eventReference) ||
     /^clm-[a-f0-9]{32}$/.test(eventReference));
  const isEventsRefund = typeof event?.event === "string" && event.event.startsWith("refund.");
  if (isEventsCharge || isEventsRefund) {
    const target = await fetch(
      "https://wswksoxfglrmgmzatmua.supabase.co/functions/v1/event-ticket-payments",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-paystack-signature": signature,
        },
        body: rawBody,
      },
    );
    const responseBody = await target.text();
    return new Response(responseBody, {
      status: target.status,
      headers: { "Content-Type": target.headers.get("Content-Type") || "application/json; charset=utf-8" },
    });
  }
  if (event?.event !== "charge.success") return json({ received: true });
  const reference = typeof event?.data?.reference === "string" ? event.data.reference : "";
  const isRequest = reference.startsWith("soko-request-");
  if (!isRequest && !reference.startsWith("hostel-") && !/^soko-[A-Za-z0-9-]{12,80}$/.test(reference)) return json({ received: true });
  const admin = createClient(url, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  if (reference.startsWith("hostel-")) {
    const { data: hostelPayment, error: hostelLookupError } = await admin.from("hostel_listing_payments")
      .select("amount_subunits,currency,status").eq("reference", reference).maybeSingle();
    if (hostelLookupError) return json({ error: "Could not load hostel payment record" }, 500);
    if (!hostelPayment) return json({ received: true, ignored: true });
    if (hostelPayment.status === "paid") return json({ received: true, already_completed: true });
    if (hostelPayment.status !== "pending") return json({ received: true, ignored: true });
    const hostelVerifyResponse = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
      headers: { Authorization: `Bearer ${secret}` },
    });
    const hostelVerified = await hostelVerifyResponse.json().catch(() => null);
    const hostelTransaction = hostelVerified?.data;
    if (!hostelVerifyResponse.ok || !hostelVerified?.status || hostelTransaction?.status !== "success" ||
        hostelTransaction?.reference !== reference || hostelTransaction?.currency !== hostelPayment.currency ||
        Number(hostelTransaction?.amount) !== Number(hostelPayment.amount_subunits)) {
      return json({ error: "Paystack transaction verification did not match the expected hostel payment" }, 409);
    }
    const { error: hostelCompletionError } = await admin.rpc("complete_hostel_listing_payment", { p_reference: reference });
    if (hostelCompletionError) return json({ error: "Payment verified; hostel publication will be retried" }, 500);
    return json({ received: true, completed: true, hostel: true });
  }
  const table = isRequest ? "soko_request_payments" : "soko_payments";
  const { data: payment, error: lookupError } = await admin.from(table)
    .select("amount_subunits,currency,status").eq("reference", reference).maybeSingle();
  if (lookupError) return json({ error: "Could not load payment record" }, 500);
  if (!payment) return json({ received: true, ignored: true });
  if (payment.status === "paid") return json({ received: true, already_completed: true });
  if (payment.status !== "pending") return json({ received: true, ignored: true });
  const verifyResponse = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
    headers: { Authorization: `Bearer ${secret}` },
  });
  const verified = await verifyResponse.json().catch(() => null);
  const transaction = verified?.data;
  if (!verifyResponse.ok || !verified?.status || transaction?.status !== "success" ||
      transaction?.reference !== reference || transaction?.currency !== payment.currency ||
      Number(transaction?.amount) !== Number(payment.amount_subunits)) {
    return json({ error: "Paystack transaction verification did not match the expected payment" }, 409);
  }
  const rpc = isRequest ? "complete_soko_request_payment" : "complete_soko_listing_payment";
  const { data: completion, error: completionError } = await admin.rpc(rpc, { p_reference: reference });
  if (completionError) return json({ error: "Payment verified; publication will be retried" }, 500);
  return json({ received: true, completed: true, ...(isRequest ? { request_id: completion?.request_id } : { listing_id: completion?.listing_id }) });
});
