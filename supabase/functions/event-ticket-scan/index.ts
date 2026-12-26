import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5.9.6";

const FIREBASE_PROJECT_ID = "chuka-comrades-app";
const FIREBASE_JWKS = createRemoteJWKSet(new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"));
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8" },
});

async function authenticate(req: Request): Promise<string | null> {
  const token = req.headers.get("Authorization")?.match(/^Bearer\\s+(.+)$/i)?.[1];
  if (!token) return null;
  try {
    const verified = await jwtVerify(token, FIREBASE_JWKS, {
      issuer: `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`,
      audience: FIREBASE_PROJECT_ID,
      algorithms: ["RS256"],
      clockTolerance: 5,
    });
    return typeof verified.payload.sub === "string" ? verified.payload.sub : null;
  } catch { return null; }
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const userId = await authenticate(req);
  if (!userId) return json({ error: "Your Chuka Comrades session is invalid. Sign in again." }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "Ticket scanning service is not configured." }, 503);
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "Request body must be valid JSON." }, 400); }
  const eventId = typeof body.event_id === "string" ? body.event_id : "";
  const raw = typeof body.qr_token === "string" ? body.qr_token.trim() : "";
  const token = raw.startsWith("CHUKA-TICKET:") ? raw.slice("CHUKA-TICKET:".length) : raw;
  if (!/^[A-Za-z0-9_-]{32,160}$/.test(eventId) && !/^[0-9a-f-]{36}$/i.test(eventId)) {
    return json({ error: "Choose a valid event." }, 400);
  }
  if (!/^[A-Za-z0-9_-]{32,160}$/.test(token)) return json({ error: "This QR code is not a valid Chuka ticket." }, 400);

  const { data: staff, error: staffError } = await admin.from("event_staff")
    .select("id,role,gate_name,active").eq("event_id", eventId).eq("user_id", userId).maybeSingle();
  if (staffError) return json({ error: "Could not verify event staff access." }, 500);
  if (!staff || !staff.active || !["scanner", "gate_manager", "event_manager"].includes(staff.role)) {
    return json({ error: "You are not an active scanner for this event." }, 403);
  }

  const tokenHash = await sha256(token);
  const { data: ticket, error: ticketError } = await admin.from("event_tickets")
    .select("id,event_id,ticket_code,attendee_name,status")
    .eq("event_id", eventId).eq("qr_token_hash", tokenHash).maybeSingle();
  if (ticketError) return json({ error: "Could not validate this ticket. Try again." }, 500);

  let result: "accepted" | "duplicate" | "invalid" | "refunded" = "invalid";
  if (ticket) {
    if (ticket.status === "refunded") result = "refunded";
    else if (ticket.status === "used") result = "duplicate";
    else if (ticket.status === "valid") {
      const checkedAt = new Date().toISOString();
      const { data: updated, error: updateError } = await admin.from("event_tickets")
        .update({ status: "used", checked_in_at: checkedAt, checked_in_by: userId })
        .eq("id", ticket.id).eq("status", "valid").select("id").maybeSingle();
      if (updateError) return json({ error: "Ticket check-in failed. Please retry." }, 500);
      if (updated) result = "accepted";
      else {
        const { data: latest } = await admin.from("event_tickets").select("status").eq("id", ticket.id).maybeSingle();
        result = latest?.status === "used" ? "duplicate" : latest?.status === "refunded" ? "refunded" : "invalid";
      }
    }
    const { error: auditError } = await admin.from("event_ticket_scans").insert({
      ticket_id: ticket.id, event_id: eventId, attendant_user_id: userId,
      gate_name: staff.gate_name, scan_result: result,
    });
    if (auditError) return json({ error: "Scan result was recorded, but its audit entry failed. Contact the organiser." }, 500);
  }

  return json({
    success: result === "accepted",
    result,
    message: result === "accepted" ? "Ticket accepted. Allow entry." :
      result === "duplicate" ? "This ticket has already been used." :
      result === "refunded" ? "This ticket has been refunded." : "Ticket not found or not valid for this event.",
    ticket: ticket ? { code: ticket.ticket_code, attendee_name: ticket.attendee_name } : null,
  });
});
