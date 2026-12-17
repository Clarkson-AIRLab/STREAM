// STREAM calculations for the Claude connector. Called only by stream-mcp, once per calculation step,
// with the signed-in user's token. Kept apart from stream-mcp so that a calculation that reaches the
// CPU limit (2 s) stops only itself; stream-mcp then tries the step again.
//
// Deploy: supabase functions deploy stream-compute --no-verify-jwt (the function checks tokens itself).
import { computeLocal } from "../stream-mcp/compute.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const PUB_KEY = (() => {
  try { const k = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}").default; if (k) return k as string; } catch { /* fall back */ }
  return Deno.env.get("SUPABASE_ANON_KEY")!;
})();
const auth = createClient(SB_URL, PUB_KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }).auth;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const token = (req.headers.get("authorization") || "").match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (!token) return json({ error: "sign in" }, 401);
  const { data, error } = await auth.getUser(token);
  if (error || !data?.user) return json({ error: "sign in" }, 401);
  let body;
  try { body = await req.json(); } catch { return json({ error: "body is not JSON" }, 400); }
  try { return json(computeLocal(body.op, body)); }
  catch (e) { return json({ error: String((e as Error)?.message || e) }, 422); }     // bad input: trying again won't help
});
