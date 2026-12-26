import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "Content-Type": "application/json; charset=utf-8" },
});
function toHex(bytes: Uint8Array) {
  return Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("");
}
async function validSignature(rawBody: string, signature: string, secret: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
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
  if (event?.event !== "charge.success") return json({ received: true });

  const reference = typeof event?.data?.reference === "string" ? event.data.reference : "";
  if (!/^hostel-[A-Za-z0-9-]{12,80}$/.test(reference)) return json({ received: true, ignored: true });

  const admin = createClient(url, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: payment, error } = await admin.from("hostel_listing_payments")
    .select("reference,amount_subunits,currency,status").eq("reference", reference).maybeSingle();
  if (error) return json({ error: "Could not load hostel payment record" }, 500);
  if (!payment) return json({ received: true, ignored: true });
  if (payment.status === "paid") return json({ received: true, already_completed: true });
  if (payment.status !== "pending") return json({ received: true, ignored: true });

  const response = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
    headers: { Authorization: `Bearer ${secret}` },
  });
  const verified = await response.json().catch(() => null);
  const transaction = verified?.data;
  if (!response.ok || !verified?.status || transaction?.status !== "success" ||
      transaction?.reference !== reference || transaction?.currency !== payment.currency ||
      Number(transaction?.amount) !== Number(payment.amount_subunits)) {
    return json({ error: "Paystack transaction verification did not match the expected hostel payment" }, 409);
  }

  const { error: completionError } = await admin.rpc("complete_hostel_listing_payment", { p_reference: reference });
  if (completionError) return json({ error: "Payment verified; hostel publication will be retried" }, 500);
  return json({ received: true, completed: true });
});
