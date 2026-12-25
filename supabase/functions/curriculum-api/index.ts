import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "npm:@supabase/server@1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, x-curriculum-key",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
  });
}

async function sha256(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

function cleanText(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export default {
  fetch: withSupabase({ auth: "none" }, async (req, ctx) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
    if (req.method !== "GET" && req.method !== "POST") return json({ error: "Method not allowed" }, 405);

    const rawKey = req.headers.get("x-curriculum-key") ?? "";
    if (!rawKey || rawKey.length > 200) return json({ error: "Missing or invalid integration key" }, 401);

    const keyHash = await sha256(rawKey);
    const { data: integration, error: authError } = await ctx.supabaseAdmin
      .from("curriculum_integrations")
      .select("id, can_read, can_write, is_active")
      .eq("key_hash", keyHash)
      .eq("is_active", true)
      .maybeSingle();

    if (authError || !integration) return json({ error: "Invalid integration key" }, 401);
    await ctx.supabaseAdmin.from("curriculum_integrations")
      .update({ last_used_at: new Date().toISOString() }).eq("id", integration.id);

    const url = new URL(req.url);
    if (req.method === "GET") {
      if (!integration.can_read) return json({ error: "Read access denied" }, 403);
      const faculty = cleanText(url.searchParams.get("faculty"), 120);
      const course = cleanText(url.searchParams.get("course"), 180);
      const yearRaw = url.searchParams.get("year");
      const semesterRaw = url.searchParams.get("semester");
      let query = ctx.supabaseAdmin.from("curriculum_catalogues")
        .select("id, faculty, course, catalogue_version, source_label, curriculum_units(id, year, semester, unit_code, unit_name, sort_order)")
        .eq("is_published", true);
      if (faculty) query = query.eq("faculty", faculty);
      if (course) query = query.eq("course", course);
      const { data, error } = await query.order("course");
      if (error) return json({ error: "Unable to read curriculum", details: error.message }, 500);
      const year = yearRaw ? Number(yearRaw) : null;
      const semester = semesterRaw ? Number(semesterRaw) : null;
      if ((yearRaw && (!Number.isInteger(year) || year! < 1 || year! > 6)) ||
          (semesterRaw && (!Number.isInteger(semester) || semester! < 1 || semester! > 3))) {
        return json({ error: "year must be 1-6 and semester must be 1-3" }, 400);
      }
      const catalogues = (data ?? []).map((catalogue: any) => ({
        ...catalogue,
        units: (catalogue.curriculum_units ?? [])
          .filter((unit: any) => (year === null || unit.year === year) &&
                                (semester === null || unit.semester === semester))
          .sort((a: any, b: any) => a.year - b.year || a.semester - b.semester || a.sort_order - b.sort_order),
        curriculum_units: undefined,
      }));
      return json({ success: true, count: catalogues.length, catalogues });
    }

    if (!integration.can_write) return json({ error: "Write access denied" }, 403);
    let body: any;
    try { body = await req.json(); } catch { return json({ error: "Request body must be valid JSON" }, 400); }
    const faculty = cleanText(body?.faculty, 120);
    const course = cleanText(body?.course, 180);
    const version = cleanText(body?.catalogue_version, 60);
    const sourceLabel = cleanText(body?.source_label, 180) || "External curriculum integration";
    const units = body?.units;
    if (!faculty || !course || !version || !Array.isArray(units) || units.length < 1 || units.length > 500) {
      return json({ error: "Required: faculty, course, catalogue_version and 1-500 units" }, 400);
    }
    const seen = new Set<string>();
    const normalized = [];
    for (let i = 0; i < units.length; i++) {
      const item = units[i];
      const year = Number(item?.year);
      const semester = Number(item?.semester);
      const unitCode = cleanText(item?.unit_code, 30).toUpperCase().replace(/\\s+/g, " ");
      const unitName = cleanText(item?.unit_name, 180);
      const identity = `${year}|${semester}|${unitCode}`;
      if (!Number.isInteger(year) || year < 1 || year > 6 ||
          !Number.isInteger(semester) || semester < 1 || semester > 3 ||
          unitCode.length < 2 || unitName.length < 2 || seen.has(identity)) {
        return json({ error: "Invalid or duplicate unit record", record_index: i }, 400);
      }
      seen.add(identity);
      normalized.push({ year, semester, unit_code: unitCode, unit_name: unitName,
        sort_order: Number.isInteger(item?.sort_order) ? item.sort_order : i + 1, is_active: true });
    }
    const { data: catalogue, error: catalogueError } = await ctx.supabaseAdmin
      .from("curriculum_catalogues")
      .upsert({ faculty, course, catalogue_version: version, source_label: sourceLabel,
        is_published: true, updated_at: new Date().toISOString() },
        { onConflict: "faculty,course,catalogue_version" })
      .select("id, faculty, course, catalogue_version").single();
    if (catalogueError || !catalogue) {
      return json({ error: "Unable to save curriculum catalogue", details: catalogueError?.message }, 500);
    }
    const records = normalized.map((unit) => ({ ...unit, catalogue_id: catalogue.id, updated_at: new Date().toISOString() }));
    const { error: unitsError } = await ctx.supabaseAdmin.from("curriculum_units")
      .upsert(records, { onConflict: "catalogue_id,year,semester,unit_code" });
    if (unitsError) {
      await ctx.supabaseAdmin.from("curriculum_sync_logs").insert({
        integration_id: integration.id, action: "sync", faculty, course,
        catalogue_version: version, records_received: records.length,
        status: "partial_failure", message: unitsError.message,
      });
      return json({ error: "Catalogue was created but unit sync failed", details: unitsError.message }, 500);
    }
    await ctx.supabaseAdmin.from("curriculum_sync_logs").insert({
      integration_id: integration.id, action: "sync", faculty, course,
      catalogue_version: version, records_received: records.length,
      status: "success", message: "Catalogue published and units upserted",
    });
    return json({ success: true, message: "Curriculum synced and published",
      catalogue, units_received: records.length });
  }),
};