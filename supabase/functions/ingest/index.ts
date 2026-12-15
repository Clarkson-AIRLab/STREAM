// STREAM ingest: the only way scans enter the database.
//
// The bridge on the instrument computer sends
//   POST /functions/v1/ingest
//   apikey: <project publishable key>   (optional)
//   x-stream-token: <the stream's token, from create_stream>
//   { "scans": [ { "t_start": ISO, "t_end": ISO?, "data": {...} }, ... ] }
//
// The token is checked against its SHA-256 in public.streams. Accepted scans
// are stored (a scan already stored for the same start time is skipped) and
// broadcast on the private Realtime topic "stream:<id>", event "scan".
//
// Deploy: supabase functions deploy ingest --no-verify-jwt
// (the stream token, not a user sign-in, is what authorises the bridge).

import { createClient } from "npm:@supabase/supabase-js@2";

const URL = Deno.env.get("SUPABASE_URL")!;
// New projects provide secret keys as JSON ({"default": "sb_secret_..."});
// older ones a single service_role JWT.
const SERVICE_KEY = (() => {
  const keys = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (keys) {
    try {
      const k = JSON.parse(keys)["default"];
      if (k) return k as string;
    } catch { /* fall through */ }
  }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
})();
// A secret key goes in the apikey header only; a legacy JWT key also as Bearer.
const ADMIN_HEADERS: Record<string, string> = SERVICE_KEY.startsWith("eyJ")
  ? { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` }
  : { apikey: SERVICE_KEY };
const db = createClient(URL, SERVICE_KEY, { auth: { persistSession: false } });

const MAX_SCANS = 200;          // per request
const MAX_BYTES = 2_000_000;    // per request
const MAX_BINS = 2000;          // per scan

function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

async function sha256Hex(text: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

type Scan = { t_start: string; t_end?: string; data: Record<string, unknown> };

function checkScan(s: unknown): string | null {
  if (!s || typeof s !== "object") return "scan is not an object";
  const x = s as Scan;
  if (typeof x.t_start !== "string" || isNaN(Date.parse(x.t_start))) return "bad t_start";
  if (x.t_end !== undefined && x.t_end !== null && (typeof x.t_end !== "string" || isNaN(Date.parse(x.t_end))))
    return "bad t_end";
  const d = x.data as { d_um?: unknown; y?: unknown };
  if (!d || !Array.isArray(d.d_um) || !Array.isArray(d.y)) return "data needs d_um and y arrays";
  if (d.d_um.length !== d.y.length) return "d_um and y differ in length";
  if (d.d_um.length === 0 || d.d_um.length > MAX_BINS) return "bad number of bins";
  if (!d.d_um.every((v) => typeof v === "number" && isFinite(v) && v > 0)) return "bad d_um";
  if (!d.y.every((v) => v === null || (typeof v === "number" && isFinite(v)))) return "bad y";
  return null;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return reply(405, { error: "POST only" });

  const token = req.headers.get("x-stream-token") ?? "";
  if (!/^[0-9a-f]{64}$/.test(token)) return reply(401, { error: "missing or malformed stream token" });

  const raw = await req.text();
  if (raw.length > MAX_BYTES) return reply(413, { error: "request too large" });
  let body: { scans?: unknown };
  try {
    body = JSON.parse(raw);
  } catch {
    return reply(400, { error: "body is not JSON" });
  }
  const scans = body.scans;
  if (!Array.isArray(scans) || scans.length === 0 || scans.length > MAX_SCANS)
    return reply(400, { error: `send 1 to ${MAX_SCANS} scans` });
  for (let i = 0; i < scans.length; i++) {
    const why = checkScan(scans[i]);
    if (why) return reply(400, { error: `scan ${i}: ${why}` });
  }

  const { data: stream, error: se } = await db
    .from("streams")
    .select("id")
    .eq("token_hash", await sha256Hex(token))
    .maybeSingle();
  if (se) return reply(500, { error: "lookup failed" });
  if (!stream) return reply(401, { error: "unknown stream token" });

  const rows = (scans as Scan[]).map((s) => ({
    stream_id: stream.id,
    t_start: s.t_start,
    t_end: s.t_end ?? null,
    data: s.data,
  }));
  const { data: stored, error: ie } = await db
    .from("scans")
    .upsert(rows, { onConflict: "stream_id,t_start", ignoreDuplicates: true })
    .select("id, t_start");
  if (ie) return reply(500, { error: "store failed" });

  const latest = Math.max(...rows.map((r) => Date.parse(r.t_start)));
  await db.from("streams").update({ last_scan_at: new Date(latest).toISOString() }).eq("id", stream.id);

  // Broadcast only the scans that were new.
  const isNew = new Set((stored ?? []).map((r) => new Date(r.t_start).getTime()));
  const fresh = rows.filter((r) => isNew.has(new Date(r.t_start).getTime()));
  if (fresh.length) {
    const res = await fetch(`${URL}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: { ...ADMIN_HEADERS, "content-type": "application/json" },
      body: JSON.stringify({
        messages: fresh.map((r) => ({
          topic: `stream:${stream.id}`,
          event: "scan",
          private: true,
          payload: { t_start: r.t_start, t_end: r.t_end, data: r.data },
        })),
      }),
    });
    if (!res.ok) return reply(207, { stored: fresh.length, skipped: rows.length - fresh.length, broadcast: false });
  }
  return reply(200, { stored: fresh.length, skipped: rows.length - fresh.length, broadcast: fresh.length > 0 });
});
