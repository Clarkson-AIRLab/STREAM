// STREAM connector: an MCP server (Streamable HTTP, JSON responses) for Claude and other MCP clients.
//
//   https://<project>.supabase.co/functions/v1/stream-mcp
//
// Sign-in is OAuth 2.1 through Supabase Auth: the client finds the authorization server from
// /.well-known/oauth-protected-resource, the user approves on STREAM's consent page, and every
// request then carries the user's own access token. Database reads and writes go through that
// token, so row-level security decides what each user sees, exactly as on the website.
//
// Edge functions get 2 s of CPU per request, and one STREAM simulation needs more. Heavy work is
// therefore split: this function calls `stream-compute` (same user token) for each piece (one
// instrument of a simulation, one step of a study, one property set of a fit) and assembles the
// answer. Waiting on those calls costs wall time, not CPU. The pieces run in a separate function
// because requests to one function share workers: a calculation that reached the CPU limit used to
// take the waiting MCP request down with it (status 546, seen in Claude as "Bad Gateway").
//
// Deploy stream-compute first, then this one:
//   supabase functions deploy stream-compute --no-verify-jwt
//   supabase functions deploy stream-mcp --no-verify-jwt     (both check tokens themselves)

import { computeLocal } from "./compute.ts";
import { TEMPLATES } from "./templates.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// deno-lint-ignore no-explicit-any
type Any = any;
const SB_URL = Deno.env.get("SUPABASE_URL")!;
const PUB_KEY = (() => {
  try { const k = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}").default; if (k) return k as string; } catch { /* fall back */ }
  return Deno.env.get("SUPABASE_ANON_KEY")!;
})();
const SELF = `${SB_URL}/functions/v1/stream-mcp`;
const COMPUTE = `${SB_URL}/functions/v1/stream-compute`;
const SITE = "https://clarkson-airlab.github.io/STREAM";
const RESOURCE_META = `${SELF}/.well-known/oauth-protected-resource`;
const PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const LN10 = Math.log(10);

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, mcp-protocol-version, mcp-session-id",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Expose-Headers": "www-authenticate, mcp-session-id",
};
const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...CORS, ...extra } });

// Local tests only (never set in the deployed function): no sign-in, computations run in this process.
const TEST = Deno.env.get("STREAM_MCP_TEST") === "1";
// ------------------------------------------------------------------------------------------ auth
type Ctx = { token: string; userId: string; db: Any; name: string };
async function authenticate(req: Request): Promise<Ctx | null> {
  const m = (req.headers.get("authorization") || "").match(/^Bearer\s+(.+)$/i);
  if (!m) return null;
  if (TEST) return { token: m[1], userId: "test-user", db: (globalThis as Any).__testDb, name: "test" };
  const token = m[1].trim();
  const db = createClient(SB_URL, PUB_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error } = await db.auth.getUser(token);
  if (error || !data?.user) return null;
  return { token, userId: data.user.id, db, name: "" };
}
const unauthorized = () =>
  json({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Sign in to STREAM to use this connector." } }, 401,
    { "WWW-Authenticate": `Bearer realm="STREAM", resource_metadata="${RESOURCE_META}"` });

// ------------------------------------------------------------------------------- compute pieces
async function compute(ctx: Ctx, op: string, payload: Any): Promise<Any> {
  if (TEST) return JSON.parse(JSON.stringify(computeLocal(op, JSON.parse(JSON.stringify(payload)))));
  let last = "";
  for (let attempt = 0; attempt < 4; attempt++) {      // a worker can be cold, or stopped at its CPU limit; a new one is tried
    if (attempt) await new Promise((ok) => setTimeout(ok, 200 * 2 ** attempt + 200 * Math.random()));
    try {
      const r = await fetch(COMPUTE, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${ctx.token}` },
        body: JSON.stringify({ op, ...payload }),
      });
      if (r.ok) return await r.json();
      last = `${r.status} ${(await r.text()).slice(0, 200)}`;
      if (r.status < 500 && r.status !== 429) break;
    } catch (e) { last = String((e as Error)?.message || e); }
  }
  console.error("compute failed", op, last);
  throw new Error("A calculation step didn't finish; STREAM may be busy. Try again in a minute, or with fewer steps.");
}

// ------------------------------------------------------------------------------ setups and jobs
const PROP_KEYS: Record<string, string> = { refractive_index_real: "n_re", refractive_index_imag: "n_im", density_kg_m3: "rho", shape_factor: "chi", kappa: "kappa" };
const PROP_NAMES: Record<string, string> = { n_re: "refractive index (real)", n_im: "refractive index (imaginary)", rho: "density (kg/m³)", chi: "dynamic shape factor", kappa: "hygroscopicity κ" };
const BOUNDS: Record<string, [number, number]> = { n_re: [1.33, 1.75], n_im: [0, 0.12], rho: [700, 3000], chi: [1, 2], kappa: [0, 1.2] };

async function loadSetup(ctx: Ctx, ref: string): Promise<{ id: string; name: string; job: Any; graph: Any; kind: string; description?: string }> {
  const key = String(ref || "").trim();
  if (!key) throw new Error("Give a setup: a template id (see list_setups) or the id or name of a saved setup.");
  if (TEMPLATES[key]) { const t = TEMPLATES[key]; return { id: key, name: t.name, job: clone(t.job), graph: t.graph, kind: "template", description: t.description }; }
  const tByName = Object.entries(TEMPLATES).find(([, t]: Any) => t.name.toLowerCase() === key.toLowerCase());
  if (tByName) { const [id, t]: Any = tByName; return { id, name: t.name, job: clone(t.job), graph: t.graph, kind: "template", description: t.description }; }
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key);
  const q = ctx.db.from("setups").select("id, name, config, owner, visibility, updated_at");
  const { data, error } = uuid ? await q.eq("id", key).limit(1) : await q.ilike("name", key).order("updated_at", { ascending: false }).limit(1);
  if (error) throw new Error(error.message);
  const row = data && data[0];
  if (!row) throw new Error(`No setup called "${key}" that you can see. Use list_setups.`);
  if (!row.config?.job) throw new Error(`"${row.name}" was saved before STREAM stored runnable setups. Open it in STREAM (Saved setups), click Apply to setup and Run, then save it again.`);
  return { id: row.id, name: row.name, job: clone(row.config.job), graph: row.config.graph || null, kind: row.owner === ctx.userId ? "yours" : "shared" };
}
const clone = (x: Any) => JSON.parse(JSON.stringify(x));

function applyAerosol(job: Any, a: Any = {}) {
  if (!a) return job;
  for (const [k, p] of Object.entries(PROP_KEYS)) if (a[k] != null && isFinite(+a[k])) job.params[p] = +a[k];
  if (Array.isArray(a.modes) && a.modes.length) {
    job.modes = a.modes.slice(0, 3).map((m: Any) => {
      const N = +m.N_cm3, g = +m.median_diameter_nm, s = +m.gsd;
      if (!(N >= 0) || !(g > 0) || !(s > 1)) throw new Error("Each mode needs N_cm3 ≥ 0, median_diameter_nm > 0 and gsd > 1.");
      return [N, g * 1e-9, s];
    });
  }
  if (a.rh_source != null && isFinite(+a.rh_source)) job.params.rh_src = Math.min(0.99, Math.max(0, +a.rh_source / (a.rh_source > 1 ? 100 : 1)));
  return job;
}
function aerosolOf(job: Any) {
  const p = job.params;
  return {
    modes: job.modes.map((m: Any) => ({ N_cm3: r4(m[0]), median_diameter_nm: r4(m[1] * 1e9), gsd: r4(m[2]) })),
    refractive_index_real: p.n_re, refractive_index_imag: p.n_im || 0, density_kg_m3: p.rho, shape_factor: p.chi || 1, kappa: p.kappa,
    rh_at_source: p.rh_src, temperature_C: r4(p.T - 273.15),
  };
}
const r4 = (v: number) => (v == null || !isFinite(v) ? v : +(+v).toPrecision(4));

// The instruments in a setup, as the page's fit panel sees them.
function instrumentsOf(job: Any) {
  const p = job.params, out: Any[] = [{ key: "smps", kind: "smps", name: "SMPS", rh: p.rh_inst, segments: p.segments, Q: p.qa }];
  if (job.aps) out.push({ key: "aps", kind: "aps", name: "APS", rh: job.aps.rh, segments: job.aps.segments, aps: { Q: job.aps.Q, t: job.aps.t, d50lo: job.aps.d50lo, cut: job.aps.cut, res: job.aps.res } });
  (job.ops || []).forEach((o: Any, k: number) => {
    const ops = Object.assign({}, o); delete ops.factor; delete ops.segments; delete ops.edgesCal;
    out.push({ key: "ops" + k, kind: "ops", name: o.name, model: o.model, rh: o.rh, segments: o.segments, ops, opsIndex: k });
  });
  return out;
}
function binsOf(i: Any) {
  let E: number[];
  if (i.kind === "smps") E = Array.from({ length: 114 }, (_, k) => 10e-9 * Math.pow(60, k / 113));
  else if (i.kind === "aps") E = Array.from({ length: 52 }, (_, k) => 0.523e-6 * Math.pow(10, k / 32));
  else { const o = i.ops; E = Array.from({ length: o.channels + 1 }, (_, k) => o.dmin * Math.pow(o.dmax / o.dmin, k / o.channels)); }
  return { lo: E.slice(0, -1), hi: E.slice(1) };
}
function findInstrument(list: Any[], name: string) {
  const n = String(name || "").toLowerCase().trim();
  return list.find((i) => i.name.toLowerCase() === n) || list.find((i) => i.kind === n) || list.find((i) => i.name.toLowerCase().includes(n) || n.includes(i.name.toLowerCase()));
}

// ----------------------------------------------------------------------------- numbers to report
// x in metres, y in dN/dlogDp (cm⁻³). Integrals in log10 diameter (trapezoid).
function stats(x: number[], y: number[]) {
  const ok = x.map((_, i) => i).filter((i) => isFinite(x[i]) && x[i] > 0 && isFinite(y[i])).sort((a, b) => x[a] - x[b]);
  let N = 0, V = 0; const cum: number[] = [0];
  for (let q = 1; q < ok.length; q++) {
    const i0 = ok[q - 1], i1 = ok[q], w = Math.log10(x[i1] / x[i0]), a = Math.max(y[i0], 0), b = Math.max(y[i1], 0);
    const dn = 0.5 * (a + b) * w; N += dn; cum.push(N);
    const dm = Math.sqrt(x[i0] * x[i1]) * 1e6; V += dn * Math.PI / 6 * dm * dm * dm;
  }
  let median = NaN;
  const k = cum.findIndex((c) => c >= N / 2);
  if (k > 0 && N > 0) { const f = (N / 2 - cum[k - 1]) / Math.max(cum[k] - cum[k - 1], 1e-30); median = x[ok[k - 1]] * Math.pow(x[ok[k]] / x[ok[k - 1]], f); }
  return { N_cm3: r4(N), median_diameter_nm: r4(median * 1e9), volume_um3_cm3: r4(V) };
}
function downsample(x: number[], y: number[], n = 30) {   // a short table of (diameter nm, dN/dlogDp) for the reply
  const ok = x.map((_, i) => i).filter((i) => x[i] > 0 && isFinite(y[i]));
  if (!ok.length) return [];
  const lo = Math.log(x[ok[0]]), hi = Math.log(x[ok[ok.length - 1]]), out: number[][] = [];
  for (let s = 0; s < n; s++) {
    const t = Math.exp(lo + (hi - lo) * s / (n - 1));
    let j = ok.findIndex((i) => x[i] >= t); if (j < 0) j = ok.length - 1;
    const i1 = ok[j], i0 = ok[Math.max(0, j - 1)];
    const v = i0 === i1 ? y[i1] : y[i0] + (y[i1] - y[i0]) * Math.log(t / x[i0]) / Math.log(x[i1] / x[i0]);
    out.push([r4(t * 1e9), r4(Math.max(v, 0))]);
  }
  return out;
}
const pct = (a: number, b: number) => (isFinite(a) && isFinite(b) && b > 0 ? `${a >= b ? "+" : ""}${(100 * (a / b - 1)).toFixed(1)}%` : "—");

// -------------------------------------------------------------------------------------- tools
const aerosolSchema = {
  type: "object", description: "Aerosol to use instead of the setup's. Leave out anything to keep the setup's value.",
  properties: {
    modes: { type: "array", maxItems: 3, description: "Lognormal modes (dry size).", items: { type: "object", required: ["N_cm3", "median_diameter_nm", "gsd"],
      properties: { N_cm3: { type: "number" }, median_diameter_nm: { type: "number" }, gsd: { type: "number", description: "geometric standard deviation, > 1" } } } },
    refractive_index_real: { type: "number" }, refractive_index_imag: { type: "number" }, density_kg_m3: { type: "number" },
    shape_factor: { type: "number", description: "dynamic shape factor χ, 1 for spheres" }, kappa: { type: "number", description: "hygroscopicity κ" },
    rh_source: { type: "number", description: "relative humidity at the source, % or fraction" },
  },
};
const dataItems = { type: "array", minItems: 1, items: { type: "object", required: ["instrument"], properties: {
  instrument: { type: "string", description: "instrument name in the setup (see describe_setup), e.g. 'SMPS', 'UHSAS', 'APS'" },
  diameter_nm: { type: "array", items: { type: "number" }, description: "bin midpoints" },
  lower_nm: { type: "array", items: { type: "number" } }, upper_nm: { type: "array", items: { type: "number" } },
  values: { type: "array", items: { type: "number" } },
  values_are: { type: "string", enum: ["dNdlogDp", "dNdlnDp", "number_per_bin"], default: "dNdlogDp" },
  diameter_unit: { type: "string", enum: ["nm", "um"], default: "nm" } } } };
const PUBLISH_TEXT = "Publishing makes it visible to every STREAM user under a CC BY 4.0 license credited to the user; editors review it. Only publish when the user explicitly asks.";
const setupArg = { type: "string", description: "A template id from list_setups (e.g. 'smps', 'smps-optical', 'ambient') or the id or exact name of a saved setup." };

const TOOLS: Any[] = [
  { name: "list_setups", title: "List setups",
    description: "List STREAM measurement setups you can simulate: built-in templates and your own and shared saved setups. Start here.",
    inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } },
  { name: "describe_setup", title: "Describe a setup",
    description: "Describe one setup: the sampling train, instruments (with flows and ranges), the aerosol it simulates, and the models used for truth and for inversions A (simpler) and B (current).",
    inputSchema: { type: "object", required: ["setup"], properties: { setup: setupArg } }, annotations: { readOnlyHint: true } },
  { name: "simulate", title: "Run a simulation",
    description: "Run the full STREAM simulation for a setup: the aerosol passes the sampling train, each instrument records it (with counting noise if asked), and its data are inverted with model set A (simpler, legacy) and B (same models as truth). Returns, per instrument, the true and inverted size distributions in its range with totals and differences. Takes 10–30 s.",
    inputSchema: { type: "object", required: ["setup"], properties: { setup: setupArg, aerosol: aerosolSchema, noise: { type: "boolean", default: true }, seed: { type: "integer", default: 1 },
      points: { type: "integer", default: 25, minimum: 5, maximum: 120, description: "points per distribution in the reply" } } },
    annotations: { readOnlyHint: true } },
  { name: "predict_instruments", title: "Predict what instruments report",
    description: "Fast forward model: what each instrument in the setup would report (dN/dlogDp in its own diameter, e.g. optical-equivalent for optical counters, aerodynamic for an APS, mobility for the SMPS) for an aerosol, without noise or inversion.",
    inputSchema: { type: "object", required: ["setup"], properties: { setup: setupArg, aerosol: aerosolSchema, points: { type: "integer", default: 25, minimum: 5, maximum: 120 } } },
    annotations: { readOnlyHint: true } },
  { name: "parametric_study", title: "Parametric study",
    description: "Vary one aerosol property over a range and report, at each value, what every instrument would report: number, median diameter and volume in its range, and optionally the distributions. Use it to see which instruments are sensitive to refractive index, density, shape, hygroscopicity or the size distribution.",
    inputSchema: { type: "object", required: ["setup", "property", "from", "to"], properties: {
      setup: setupArg, aerosol: aerosolSchema,
      property: { type: "string", enum: ["refractive_index_real", "refractive_index_imag", "density_kg_m3", "shape_factor", "kappa", "mode1_median_diameter_nm", "mode1_gsd", "rh_source"] },
      from: { type: "number" }, to: { type: "number" }, steps: { type: "integer", default: 5, minimum: 2, maximum: 12 },
      include_distributions: { type: "boolean", default: false }, points: { type: "integer", default: 20, minimum: 5, maximum: 60 } } },
    annotations: { readOnlyHint: true } },
  { name: "fit_data", title: "Fit aerosol properties to measured data",
    description: "Find the size distribution (1–3 lognormal modes) and particle properties that best explain measured size distributions from the instruments in a setup, all at once. Give each instrument's data as it reports it (its own diameter, dN/dlogDp). Returns best values with ±1σ ranges, which properties the data cannot pin down, and how well each instrument is matched. Takes up to about 90 s.",
    inputSchema: { type: "object", required: ["setup"], properties: {
      setup: setupArg,
      data: Object.assign({}, dataItems, { description: "measured data per instrument; or give dataset instead" }),
      dataset: { type: "string", description: "id or name of a saved dataset (see list_library with kind 'dataset') to fit instead of data" },
      fit: { type: "array", items: { type: "string", enum: Object.keys(PROP_KEYS) }, description: "properties to fit; the size distribution is always fitted" },
      start: aerosolSchema, max_modes: { type: "integer", default: 3, minimum: 1, maximum: 3 } } },
    annotations: { readOnlyHint: true } },
  { name: "list_library", title: "List library entries",
    description: "List entries in the STREAM library that you can see, newest first: measured curves and model parameters (usable as models), and saved measured datasets (for fitting). Shows which are the user's own and whether each is private or public.",
    inputSchema: { type: "object", properties: { search: { type: "string" }, kind: { type: "string", enum: ["data", "charging", "dataset", "proposal"] }, mine_only: { type: "boolean", default: false },
      limit: { type: "integer", default: 30, maximum: 200 } } }, annotations: { readOnlyHint: true } },
  { name: "get_library_entry", title: "Get a library entry",
    description: "Get one library entry with its data.", inputSchema: { type: "object", required: ["id"], properties: { id: { type: "string" } } }, annotations: { readOnlyHint: true } },
  { name: "list_streams", title: "List instrument streams",
    description: "List live instrument streams you own or that are shared with you (instruments sending scans to STREAM through the bridge).",
    inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } },
  { name: "get_scans", title: "Get scans from a stream",
    description: "Get recent scans from an instrument stream: time, diameters and values per scan, plus totals.",
    inputSchema: { type: "object", required: ["stream"], properties: { stream: { type: "string", description: "stream id or name" },
      since: { type: "string", description: "ISO time; default: latest scans" }, limit: { type: "integer", default: 10, maximum: 200 },
      full: { type: "boolean", default: false, description: "include every bin, not only summaries" } } }, annotations: { readOnlyHint: true } },
  { name: "save_setup", title: "Save a setup",
    description: "Save a setup (a template or a saved setup, optionally with a different aerosol) under a new name in the user's STREAM account, so it can be opened on the website or used again. Private unless publish is true.",
    inputSchema: { type: "object", required: ["name", "from_setup"], properties: { name: { type: "string" }, from_setup: setupArg, aerosol: aerosolSchema,
      publish: { type: "boolean", default: false, description: PUBLISH_TEXT } } },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false } },
  { name: "save_dataset", title: "Save measured data",
    description: "Save measured size distributions (one or more instruments, as each reports them) to the user's STREAM account (private unless publish is true), so they can be fitted again or opened on the website (Fit to your data → Open saved data).",
    inputSchema: { type: "object", required: ["name", "setup", "data"], properties: { name: { type: "string" }, setup: Object.assign({}, setupArg, { description: setupArg.description + " The instruments must be in this setup." }), data: dataItems,
      notes: { type: "string", description: "conditions, dates, aerosol" }, publish: { type: "boolean", default: false, description: PUBLISH_TEXT } } },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false } },
  { name: "set_visibility", title: "Publish or make private",
    description: "Publish one of the user's own setups, library entries or datasets (public, CC BY 4.0, credited to them, marked unreviewed until an editor checks it), or make it private again. " + PUBLISH_TEXT + " Copies others already downloaded stay with them.",
    inputSchema: { type: "object", required: ["type", "id", "public"], properties: { type: { type: "string", enum: ["setup", "library_entry"], description: "datasets are library entries" },
      id: { type: "string" }, public: { type: "boolean" } } },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true } },
  { name: "add_library_entry", title: "Add measured data to the library",
    description: "Add a measured curve to the user's STREAM library (private unless publish is true; usable as a model by them right away): CPC counting efficiency, impactor or inlet penetration, or sampling-line penetration, against diameter.",
    inputSchema: { type: "object", required: ["name", "component", "diameter_nm", "values"], properties: {
      name: { type: "string" }, component: { type: "string", enum: ["cpc_eff", "impactor", "line_diff"] },
      diameter_nm: { type: "array", items: { type: "number" } }, values: { type: "array", items: { type: "number" }, description: "efficiency or penetration, 0–1" },
      instrument: { type: "string" }, conditions: { type: "string" }, reference: { type: "string" }, doi: { type: "string" },
      publish: { type: "boolean", default: false, description: PUBLISH_TEXT } } },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false } },
];

// ------------------------------------------------------------------------------- tool bodies
async function listSetups(ctx: Ctx) {
  const templates = Object.entries(TEMPLATES).map(([id, t]: Any) => ({ id, name: t.name, description: t.description, instruments: instrumentsOf(t.job).map((i) => i.name) }));
  const { data, error } = await ctx.db.from("setups").select("id, name, config, owner, visibility, updated_at").order("updated_at", { ascending: false }).limit(100);
  const saved = (error ? [] : data || []).map((r: Any) => ({ id: r.id, name: r.name, owner: r.owner === ctx.userId ? "you" : "shared", visibility: r.visibility, updated: r.updated_at,
    runnable: !!r.config?.job, instruments: r.config?.job ? instrumentsOf(r.config.job).map((i) => i.name) : undefined }));
  return { templates, saved_setups: saved, note: saved.some((s: Any) => !s.runnable) ? "Setups marked runnable: false were saved before STREAM kept runnable copies; open and save them again on the website." : undefined };
}
async function describeSetup(ctx: Ctx, a: Any) {
  const s = await loadSetup(ctx, a.setup), j = s.job, p = j.params;
  const insts = instrumentsOf(j).map((i) => {
    if (i.kind === "smps") return { name: i.name, kind: "DMA–CPC (mobility)", aerosol_flow_L_min: r4(p.qa * 6e4), sheath_flow_L_min: r4(p.qsh * 6e4), voltages_V: [p.V1, p.V2], scan_time_s: p.t_scan, dma_length_m: r4(p.L), cpc_d50_nm: r4(p.cpc_d50 * 1e9), rh_at_instrument: p.rh_inst };
    if (i.kind === "aps") return { name: i.name, kind: "aerodynamic particle sizer", flow_L_min: r4(j.aps.Q * 6e4), rh_at_instrument: j.aps.rh };
    const o = j.ops[i.opsIndex];
    return { name: i.name, kind: "optical spectrometer", model: o.model, range_nm: [r4(o.dmin * 1e9), r4(o.dmax * 1e9)], channels: o.channels, wavelength_nm: o.wl.map((w: Any) => r4(w[0] * 1e9)), flow_cm3_s: r4(o.Q * 1e6), rh_at_instrument: o.rh };
  });
  const t = TEMPLATES[s.id];
  return {
    setup: s.name, id: s.id, kind: s.kind, description: s.description, sampling_paths: t?.paths,
    aerosol: aerosolOf(j), instruments: insts,
    sampling_line: (p.segments || []).map((g: Any) => ({ length_m: g.L, diameter_mm: r4(g.D * 1e3), flow_L_min: r4(g.Q * 6e4), bends: g.bends, rh: g.rh })),
    models: { truth: j.truth, inversion_A: j.cfgA, inversion_B: j.cfgB, note: "Truth generates the data; inversion B uses the same models as truth, inversion A simpler legacy ones." },
    open_in_stream: SITE,
  };
}

async function simulate(ctx: Ctx, a: Any) {
  const s = await loadSetup(ctx, a.setup), job = applyAerosol(s.job, a.aerosol);
  job.noise = a.noise !== false; job.seed = Math.max(1, Math.round(+a.seed || 1)); job.measured = null;
  const npt = Math.max(5, Math.min(120, +a.points || 25));
  const fwd = await compute(ctx, "run", { job: Object.assign({}, job, { part: "smps-fwd" }) });
  const pieces = await Promise.all([
    compute(ctx, "run", { job: Object.assign({}, job, { part: "smps-inv", which: "A", counts: fwd.counts }) }),
    compute(ctx, "run", { job: Object.assign({}, job, { part: "smps-inv", which: "B", counts: fwd.counts }) }),
    job.aps ? compute(ctx, "run", { job: Object.assign({}, job, { part: "aps" }) }) : Promise.resolve(null),
    ...(job.ops || []).map((_: Any, k: number) => compute(ctx, "run", { job: Object.assign({}, job, { part: "ops:" + k }) })),
  ]);
  const [iA, iB, apsR, ...opsR] = pieces;
  const d = fwd.d as number[], truth = (fwd.nTrue as number[]).map((v) => v * LN10);
  const truthIn = (lo: number, hi: number) => { const k = d.map((_, i) => i).filter((i) => d[i] >= lo && d[i] <= hi); return { x: k.map((i) => d[i]), y: k.map((i) => truth[i]) }; };
  const truthAt = (x: number) => { let j = d.findIndex((v) => v >= x); if (j < 0) return 0; if (j === 0) return truth[0]; const f = Math.log(x / d[j - 1]) / Math.log(d[j] / d[j - 1]); return truth[j - 1] + (truth[j] - truth[j - 1]) * f; };
  const truthN = (a: number, b: number) => { let q = 0; const n = 400; for (let k = 0; k < n; k++) q += truthAt(a * Math.pow(b / a, (k + 0.5) / n)) * Math.log10(b / a) / n; return q; };
  const report = (name: string, kind: string, A: Any, B: Any, range: [number, number], diam: string, cmp: [number, number] = range) => {
    // totals over one diameter range for all three, chosen as on the website (cmp): near the ends of an
    // instrument's range the channels move with the assumed properties, and a total there compares different sizes
    const within = (D: Any) => { const k = D.x.map((_: number, i: number) => i).filter((i: number) => D.x[i] >= cmp[0] && D.x[i] <= cmp[1]); return { x: k.map((i: number) => D.x[i]), y: k.map((i: number) => D.y[i]) }; };
    const total = (D: Any) => { const w = within(D), t: Any = stats(w.x, w.y);
      if (D.bins) {      // optical channels: number from whole channels, scaled to the full range by the truth, as on the website
        const b = D.bins, k = b.d.map((_: number, i: number) => i).filter((i: number) => b.lo[i] >= cmp[0] && b.hi[i] <= cmp[1]);
        if (!k.length) return { N_cm3: null, median_diameter_nm: null, volume_um3_cm3: null };
        const n = k.reduce((q: number, i: number) => q + b.y[i] * Math.log(b.hi[i] / b.lo[i]), 0);
        const f = truthN(cmp[0], cmp[1]) / truthN(Math.min(...k.map((i: number) => b.lo[i])), Math.max(...k.map((i: number) => b.hi[i])));
        t.N_cm3 = r4(n * f);
      }
      return t; };
    const T = truthIn(range[0], range[1]), sT = total(T), sA = total(A), sB = total(B);
    return { instrument: name, kind, reports_diameter_as: diam, range_nm: [r4(range[0] * 1e9), r4(range[1] * 1e9)],
      totals: { range_nm: [r4(cmp[0] * 1e9), r4(cmp[1] * 1e9)], truth: sT, inversion_A: sA, inversion_B: sB, number_difference: { A: pct(sA.N_cm3, sT.N_cm3), B: pct(sB.N_cm3, sT.N_cm3) } },
      distributions_dNdlogDp: { truth_dry: downsample(T.x, T.y, npt), inversion_A: downsample(A.x, A.y, npt), inversion_B: downsample(B.x, B.y, npt) } };
  };
  const dr = iB.info.dRange as [number, number];
  const out: Any[] = [report("SMPS", "mobility (DMA–CPC)", { x: iA.inv.dj, y: iA.inv.x.map((v: number) => v * LN10) }, { x: iB.inv.dj, y: iB.inv.x.map((v: number) => v * LN10) }, dr, "mobility diameter")];
  if (apsR?.aps) { const A = apsR.aps.A, B = apsR.aps.B; out.push(report("APS", "aerodynamic", { x: A.d, y: A.y.map((v: number) => v * LN10) }, { x: B.d, y: B.y.map((v: number) => v * LN10) }, [0.5e-6, 20e-6], "aerodynamic diameter, converted with each model set", [1e-6, 10e-6])); }
  opsR.forEach((o: Any) => { const r = o?.ops?.[0]; if (!r) return; const nz = (v: Any) => { const k = v.y.map((y: number, i: number) => (y > 0 ? i : -1)).filter((i: number) => i >= 0); return { x: k.map((i: number) => v.d[i]), y: k.map((i: number) => v.y[i] * LN10), bins: v }; };
    out.push(report(r.name, "optical spectrometer", nz(r.A), nz(r.B), r.range, "optical diameter, converted to geometric with each model set's refractive index handling", [r.range[0] * 1.5, Math.min(r.range[1] / 1.5, 20e-6)])); });
  return {
    setup: s.name, aerosol: aerosolOf(job), noise: job.noise, seed: job.seed,
    residence_time_s: r4(fwd.info.tres), growth_factor_at_instrument_100nm: r4(fwd.info.gfInst),
    instruments: out,
    notes: ["dN/dlogDp in cm⁻³, diameters in nm. 'truth_dry' is the input aerosol, dry, over each instrument's range. Totals cover totals.range_nm, inside the range every inversion reports.",
      "Inversion A uses simpler (legacy) models, B the same models as truth; B's remaining error is noise, resolution and the inversion itself."],
  };
}

async function predictFor(ctx: Ctx, job: Any, meas: Any[]) {
  return await compute(ctx, "predict", { job: { params: job.params, custom: job.custom, meas, modes: job.modes } });
}
async function predictInstruments(ctx: Ctx, a: Any) {
  const s = await loadSetup(ctx, a.setup), job = applyAerosol(s.job, a.aerosol), npt = Math.max(5, Math.min(120, +a.points || 25));
  const ins = instrumentsOf(job), meas = ins.map((i) => Object.assign({}, i, binsOf(i)));
  const r = await predictFor(ctx, job, meas);
  return { setup: s.name, aerosol: aerosolOf(job), instruments: meas.map((m, j) => { const x = m.lo.map((lo: number, k: number) => Math.sqrt(lo * m.hi[k])), y = r.instruments[j].pred;
    return { instrument: m.name, kind: m.kind, totals: stats(x, y), reported_dNdlogDp: downsample(x, y, npt) }; }),
    note: "Each instrument's own diameter: mobility (SMPS), aerodynamic (APS), optical/calibration-equivalent (optical counters)." };
}
async function parametricStudy(ctx: Ctx, a: Any) {
  const s = await loadSetup(ctx, a.setup), base = applyAerosol(s.job, a.aerosol);
  const n = Math.max(2, Math.min(12, Math.round(+a.steps || 5))), from = +a.from, to = +a.to, prop = String(a.property);
  if (!isFinite(from) || !isFinite(to) || from === to) throw new Error("Give two different numbers for from and to.");
  const logp = prop === "mode1_median_diameter_nm";
  if (logp && (from <= 0 || to <= 0)) throw new Error("Diameters must be positive.");
  const vals = Array.from({ length: n }, (_, i) => (logp ? from * Math.pow(to / from, i / (n - 1)) : from + (to - from) * i / (n - 1)));
  const ins = instrumentsOf(base), meas = ins.map((i) => Object.assign({}, i, binsOf(i))), npt = Math.max(5, Math.min(60, +a.points || 20));
  const results = await Promise.all(vals.map((v) => {
    const job = clone(base);
    if (prop === "mode1_median_diameter_nm") job.modes[0][1] = v * 1e-9;
    else if (prop === "mode1_gsd") job.modes[0][2] = v;
    else if (prop === "rh_source") job.params.rh_src = Math.min(0.99, Math.max(0, v > 1 ? v / 100 : v));
    else if (PROP_KEYS[prop]) job.params[PROP_KEYS[prop]] = v;
    else throw new Error("Unknown property " + prop);
    return predictFor(ctx, job, meas);
  }));
  return {
    setup: s.name, varied: prop, values: vals.map(r4), base_aerosol: aerosolOf(base),
    instruments: meas.map((m, j) => {
      const x = m.lo.map((lo: number, k: number) => Math.sqrt(lo * m.hi[k]));
      return { instrument: m.name, kind: m.kind, by_value: results.map((r: Any, s2: number) => {
        const y = r.instruments[j].pred, row: Any = Object.assign({ value: r4(vals[s2]) }, stats(x, y));
        if (a.include_distributions) row.reported_dNdlogDp = downsample(x, y, npt);
        return row; }) };
    }),
    note: "What each instrument would report (its own diameter), without noise. Compare the instruments' trends to see which are sensitive to the property.",
  };
}

// Fit: Nelder–Mead over the chosen properties (scaled to [0, 1]); each property set's best modes and χ² come from a
// compute request (engine evalTheta). Ranges from the χ² curvature (profile: modes re-fitted at each point).
async function fitData(ctx: Ctx, a: Any) {
  const t0 = Date.now(), WALL = 95_000;
  const s = await loadSetup(ctx, a.setup), job = applyAerosol(s.job, a.start || {}), ins = instrumentsOf(job);
  const meas = a.dataset ? await datasetMeas(ctx, a.dataset, ins, s.name) : parseData(a.data, ins, s.name);
  return await fitMeas(ctx, a, s, job, meas, t0, WALL);
}
async function datasetMeas(ctx: Ctx, ref: string, ins: Any[], setupName: string) {
  const uuid = /^[0-9a-f-]{36}$/i.test(String(ref));
  const q = ctx.db.from("library_entries").select("id, name, body");
  const { data, error } = uuid ? await q.eq("id", ref).limit(1) : await q.ilike("name", String(ref)).limit(1);
  if (error) throw new Error(error.message);
  const e = data?.[0]; if (!e || e.body?.kind !== "dataset") throw new Error(`No saved dataset "${ref}" that you can see. Use list_library with kind "dataset".`);
  const out: Any[] = [], missing: string[] = [];
  for (const d of e.body.instruments || []) {
    const i = findInstrument(ins, d.name) || ins.find((x) => x.kind === d.kind && d.kind !== "ops");
    if (!i) { missing.push(d.name); continue; }
    out.push(Object.assign({}, i, { lo: d.lo, hi: d.hi, y: d.y }));
  }
  if (!out.length) throw new Error(`None of the dataset's instruments (${missing.join(", ")}) are in ${setupName}.`);
  return out;
}
function parseData(items: Any[], ins: Any[], setupName: string) {
  const meas: Any[] = [], used = new Set<string>();
  for (const d of items || []) {
    const i = findInstrument(ins, d.instrument);
    if (!i) throw new Error(`No instrument "${d.instrument}" in ${setupName}. It has: ${ins.map((x) => x.name).join(", ")}.`);
    if (used.has(i.key)) throw new Error(`Data given twice for ${i.name}.`);
    used.add(i.key);
    const u = d.diameter_unit === "um" ? 1e-6 : 1e-9, vals = (d.values || []).map(Number);
    let lo: number[], hi: number[];
    if (d.lower_nm && d.upper_nm) { lo = d.lower_nm.map((v: number) => v * u); hi = d.upper_nm.map((v: number) => v * u); }
    else if (d.diameter_nm) {
      const mid = d.diameter_nm.map((v: number) => v * u);
      if (mid.length < 3) throw new Error(`${i.name}: need at least three bins.`);
      const e = mid.map((v: number, k: number) => (k === 0 ? v / Math.sqrt(mid[1] / v) : Math.sqrt(mid[k - 1] * v)));
      e.push(mid[mid.length - 1] * Math.sqrt(mid[mid.length - 1] / mid[mid.length - 2])); lo = e.slice(0, -1); hi = e.slice(1);
    } else throw new Error(`${i.name}: give diameter_nm (bin midpoints) or lower_nm and upper_nm.`);
    if (lo.length !== vals.length || lo.length < 3) throw new Error(`${i.name}: need at least three bins, with one value per bin.`);
    const ord = lo.map((_, k) => k).sort((p, q) => lo[p] - lo[q]);
    const y = ord.map((k) => { const v = vals[k], w = Math.log10(hi[k] / lo[k]); return d.values_are === "dNdlnDp" ? v * LN10 : d.values_are === "number_per_bin" ? v / w : v; });
    meas.push(Object.assign({}, i, { lo: ord.map((k) => lo[k]), hi: ord.map((k) => hi[k]), y }));
  }
  if (!meas.length) throw new Error("Give data for at least one instrument.");
  return meas;
}
async function fitMeas(ctx: Ctx, a: Any, s: Any, job: Any, meas: Any[], t0: number, WALL: number) {
  // which properties these instruments can constrain (as on the website)
  const kinds = meas.map((m) => m.kind), rhs = meas.map((m) => m.rh || 0);
  const CAN: Record<string, [boolean, string]> = {
    n_re: [kinds.includes("ops"), "needs an optical counter"], n_im: [kinds.filter((k) => k === "ops").length >= 2, "needs two optical counters"],
    rho: [kinds.includes("aps") && kinds.some((k) => k !== "aps"), "needs an APS and another instrument"],
    chi: [kinds.includes("aps") && kinds.includes("smps"), "needs an APS and an SMPS"], kappa: [Math.max(...rhs) - Math.min(...rhs) > 0.2, "needs instruments at different humidity"],
  };
  const asked = (a.fit || []).map((k: string) => PROP_KEYS[k]).filter(Boolean);
  const skipped = asked.filter((k: string) => !CAN[k][0]).map((k: string) => `${PROP_NAMES[k]}: not fitted, ${CAN[k][1]}`);
  const keys: string[] = asked.filter((k: string) => CAN[k][0]);
  const baseJob = { params: job.params, custom: job.custom, meas, maxModes: Math.max(1, Math.min(3, +a.max_modes || 3)) };
  const th0: Any = {}; keys.forEach((k) => (th0[k] = k === "n_im" ? job.params.n_im || 0 : job.params[k]));
  const toTh = (u: number[]) => { const t: Any = {}; keys.forEach((k, q) => { const [lo, hi] = BOUNDS[k]; t[k] = lo + (hi - lo) * Math.min(1, Math.max(0, u[q])); }); return t; };
  const toU = (t: Any) => keys.map((k) => { const [lo, hi] = BOUNDS[k]; return Math.min(0.97, Math.max(0.03, ((t[k] ?? lo) - lo) / (hi - lo))); });
  let warm: Any = null, evals = 0;
  const cache = new Map<string, Any>();
  const F = async (u: number[]) => {
    const uc = u.map((x) => Math.min(1, Math.max(0, x))), key = uc.map((x) => x.toFixed(4)).join(",");
    if (cache.has(key)) return cache.get(key);
    evals++;
    const e = await compute(ctx, "eval", { job: Object.assign({}, baseJob, { evalTheta: toTh(uc), warm }) });
    if (!warm || e.c < (cache.get("__best")?.e.c ?? Infinity)) warm = e.warm;
    const out = { f: e.c + 1e3 * u.reduce((s2, x) => s2 + Math.max(0, -x, x - 1) ** 2, 0), e, u: uc };
    cache.set(key, out); if (!cache.has("__best") || out.f < cache.get("__best").f) cache.set("__best", out);
    return out;
  };
  let best: Any, stopped = "";
  if (!keys.length) best = await F([]);
  else {
    const n = keys.length, u0 = toU(th0), step = 0.15;
    let simplex = await Promise.all([u0, ...keys.map((_, q) => { const u = u0.slice(); u[q] += u[q] > 0.6 ? -step : step; return u; })].map(F));
    for (let it = 0; it < 40 * n; it++) {
      if (Date.now() - t0 > WALL) { stopped = "stopped early to stay within the time limit; the result is the best found so far"; break; }
      simplex.sort((p, q) => p.f - q.f);
      const b = simplex[0], w = simplex[n];
      if (Math.max(...simplex.map((v: Any) => Math.max(...v.u.map((x: number, q: number) => Math.abs(x - b.u[q]))))) < 3e-3) break;
      const cen = Array.from({ length: n }, (_, q) => simplex.slice(0, n).reduce((s2: number, v: Any) => s2 + v.u[q], 0) / n);
      const at = (t: number) => cen.map((c, q) => c + t * (w.u[q] - c));
      const r = await F(at(-1));
      if (r.f < b.f) { const e2 = await F(at(-2)); simplex[n] = e2.f < r.f ? e2 : r; }
      else if (r.f < simplex[n - 1].f) simplex[n] = r;
      else {
        const c2 = await F(at(r.f < w.f ? -0.5 : 0.5));
        if (c2.f < Math.min(r.f, w.f)) simplex[n] = c2;
        else simplex = [b, ...(await Promise.all(simplex.slice(1).map((v: Any) => F(v.u.map((x: number, q: number) => b.u[q] + 0.5 * (x - b.u[q]))))))];
      }
    }
    simplex.sort((p, q) => p.f - q.f); best = simplex[0];
  }
  // final: predictions at the best point, and ranges from the curvature of χ² along each property
  const fin = await compute(ctx, "eval", { job: Object.assign({}, baseJob, { evalTheta: toTh(best.u), warm, withPred: true }) });
  const dof = Math.max(1, fin.nb - 3 * fin.M - keys.length), red = fin.c / dof, ranges: Any = {};
  if (keys.length && Date.now() - t0 < WALL + 20_000) {
    const h = 0.03, pts = await Promise.all(keys.flatMap((_, q) => [-1, 1].map((sgn) => { const u = best.u.slice(); u[q] = Math.min(1, Math.max(0, u[q] + sgn * h)); return F(u).then((r: Any) => ({ q, du: u[q] - best.u[q], f: r.e.c })); })));
    keys.forEach((k, q) => {
      const [lo, hi] = BOUNDS[k], pp = pts.filter((p: Any) => p.q === q && p.du !== 0);
      const curv = pp.reduce((s2: number, p: Any) => s2 + (p.f - fin.c) / (p.du * p.du), 0) / Math.max(1, pp.length);   // ≈ 1/σ_u² (χ² units)
      const sdU = curv > 0 ? Math.sqrt(1 / curv) * Math.sqrt(Math.max(1, red)) : Infinity, sd = sdU * (hi - lo), v = toTh(best.u)[k];
      ranges[PROP_NAMES[k]] = { best: r4(v), minus_1sigma: isFinite(sd) ? r4(Math.max(lo, v - sd)) : null, plus_1sigma: isFinite(sd) ? r4(Math.min(hi, v + sd)) : null,
        constrained: isFinite(sd) && sd < 0.25 * (hi - lo), at_search_limit: v <= lo + 1e-3 * (hi - lo) || v >= hi - 1e-3 * (hi - lo) };
    });
  }
  const per = meas.map((m, j) => {
    const x = m.lo.map((lo: number, k: number) => Math.sqrt(lo * m.hi[k])), pred = fin.pred[j], eps = fin.eps[j];
    const lr = m.y.map((y: number, k: number) => (isFinite(y) && pred[k] > 0 ? Math.log((Math.max(y, 0) + eps) / (pred[k] + eps)) : NaN)).filter(isFinite);
    const rms = Math.sqrt(lr.reduce((s2: number, v: number) => s2 + v * v, 0) / Math.max(1, lr.length));
    return { instrument: m.name, bins: m.y.length, typical_mismatch: `${(100 * (Math.exp(rms) - 1)).toFixed(0)}% (rms of measured ÷ fitted)`,
      measured_totals: stats(x, m.y), fitted_totals: stats(x, pred), fitted_dNdlogDp: downsample(x, pred, 20) };
  });
  return {
    setup: s.name, fitted_properties: ranges, not_fitted: skipped.length ? skipped : undefined,
    fixed_properties: Object.fromEntries(Object.keys(BOUNDS).filter((k) => !keys.includes(k)).map((k) => [PROP_NAMES[k], k === "n_im" ? job.params.n_im || 0 : job.params[k]])),
    modes: fin.modes.map((m: number[]) => ({ N_cm3: r4(m[0]), median_diameter_nm: r4(m[1] * 1e9), gsd: r4(m[2]) })),
    fit_quality: { reduced_chi2: r4(red), interpretation: red > 3 ? "Worse than about 15% scatter per bin: the instruments disagree in a way these properties can't explain (look at each instrument's mismatch)." : "Consistent with about 15% scatter per bin." },
    instruments: per, model_evaluations: evals + 1, seconds: Math.round((Date.now() - t0) / 1000), note: stopped || undefined,
  };
}

async function listLibrary(ctx: Ctx, a: Any) {
  let q = ctx.db.from("library_entries").select("id, name, kind, body, reviewed, visibility, created_at, owner, published_at").order("created_at", { ascending: false }).limit(Math.min(500, (+a.limit || 30) * 4));
  if (a.search) q = q.ilike("name", `%${String(a.search).replace(/[%_]/g, "")}%`);
  if (a.mine_only) q = q.eq("owner", ctx.userId);
  const { data, error } = await q; if (error) throw new Error(error.message);
  const rows = (data || []).filter((r: Any) => !a.kind || r.body?.kind === a.kind).slice(0, Math.min(200, +a.limit || 30));
  return { entries: rows.map((r: Any) => ({ id: r.id, name: r.name, kind: r.body?.kind || r.kind, component: r.body?.component, instrument: r.body?.instrument,
    instruments: r.body?.kind === "dataset" ? (r.body.instruments || []).map((i: Any) => i.name) : undefined,
    mine: r.owner === ctx.userId, visibility: r.visibility, published: r.published_at || undefined, license: r.visibility === "public" ? "CC BY 4.0" : undefined, reviewed: r.reviewed, created: r.created_at })) };
}
async function getLibraryEntry(ctx: Ctx, a: Any) {
  const { data, error } = await ctx.db.from("library_entries").select("id, name, kind, body, reviewed, visibility, created_at").eq("id", a.id).maybeSingle();
  if (error) throw new Error(error.message); if (!data) throw new Error("No such entry that you can see.");
  return data;
}
async function findStream(ctx: Ctx, ref: string) {
  const uuid = /^[0-9a-f-]{36}$/i.test(ref);
  const q = ctx.db.from("streams").select("id, name, instrument, settings, visibility, created_at, last_scan_at, owner");
  const { data, error } = uuid ? await q.eq("id", ref).limit(1) : await q.ilike("name", ref).limit(1);
  if (error) throw new Error(error.message); if (!data?.[0]) throw new Error(`No stream "${ref}" that you can see. Use list_streams.`);
  return data[0];
}
async function listStreams(ctx: Ctx) {
  const { data, error } = await ctx.db.from("streams").select("id, name, instrument, visibility, created_at, last_scan_at, owner").order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return { streams: (data || []).map((r: Any) => ({ id: r.id, name: r.name, instrument: r.instrument, visibility: r.visibility, last_scan: r.last_scan_at, mine: r.owner === ctx.userId })) };
}
async function getScans(ctx: Ctx, a: Any) {
  const st = await findStream(ctx, a.stream);
  let q = ctx.db.from("scans").select("id, t_start, t_end, data").eq("stream_id", st.id).order("t_start", { ascending: false }).limit(Math.min(200, +a.limit || 10));
  if (a.since) q = q.gte("t_start", a.since);
  const { data, error } = await q; if (error) throw new Error(error.message);
  const scans = (data || []).map((r: Any) => {
    const d = r.data || {}, x = (d.d_um || []).map((v: number) => v * 1e-6), y = (d.y || []).map(Number);
    const o: Any = { t_start: r.t_start, t_end: r.t_end, bins: x.length, weight: d.weight || "dN/dlogDp" };
    if (!d.weight || /dlogdp/i.test(d.weight)) o.totals = stats(x, y);
    if (a.full) { o.diameter_um = d.d_um; o.values = d.y; } else o.distribution_dNdlogDp = downsample(x, y, 20);
    return o;
  });
  return { stream: st.name, instrument: st.instrument, scans };
}
async function saveSetup(ctx: Ctx, a: Any) {
  const s = await loadSetup(ctx, a.from_setup), job = applyAerosol(s.job, a.aerosol);
  const graph = s.graph ? clone(s.graph) : null;
  const src = graph?.nodes?.find((n: Any) => n.type === "source");
  if (src && a.aerosol) {   // keep the diagram's source block in step, as the website does after a fit
    const P4 = (v: number) => (v == null || !isFinite(v) ? null : +(+v).toPrecision(4));
    for (const [k, p] of Object.entries(PROP_KEYS)) if (a.aerosol[k] != null) src.params[p] = P4(+a.aerosol[k]);
    if (a.aerosol.modes) { [0, 1, 2].forEach((i) => { const m = job.modes[i]; src.params[`m${i + 1}N`] = m ? P4(m[0]) : 0; src.params[`m${i + 1}G`] = m ? P4(m[1] * 1e9) : null; src.params[`m${i + 1}S`] = m ? P4(m[2]) : null; }); src.params.model = ""; }
  }
  const name = String(a.name || "").trim().slice(0, 80); if (!name) throw new Error("Give the setup a name.");
  const pub = !!(a.publish || a.share);
  const { data, error } = await ctx.db.from("setups").insert({ name, config: { graph, job, saved_by: "claude", from: s.name }, visibility: pub ? "public" : "private" }).select("id").single();
  if (error) throw new Error(error.code === "42501" ? "Your account can't save setups. Ask the STREAM owner for Contributor access." : error.message);
  return { saved: name, id: data.id, visibility: pub ? "public (CC BY 4.0)" : "private", open: `${SITE} → Setup diagram → Saved setups` };
}
async function addLibraryEntry(ctx: Ctx, a: Any) {
  const x = (a.diameter_nm || []).map(Number), y = (a.values || []).map(Number);
  if (x.length < 2 || x.length !== y.length || x.some((v: number) => !(v > 0)) || y.some((v: number) => !isFinite(v))) throw new Error("Give at least two diameters (nm, > 0) with one value each.");
  if (y.some((v: number) => v < 0 || v > 1.2)) throw new Error("Values are efficiencies or penetrations, between 0 and 1.");
  const name = String(a.name || "").trim().slice(0, 200); if (!name) throw new Error("Give the entry a name.");
  const body = { kind: "data", component: a.component, instrument: a.instrument || "", conditions: a.conditions || "", reference: a.reference || "", doi: a.doi || "", x, y, via: "claude" };
  const { data, error } = await ctx.db.from("library_entries").insert({ kind: "contrib", name, body, visibility: a.publish ? "public" : "private" }).select("id").single();
  if (error) throw new Error(error.code === "42501" ? "Your account can't add to the library. Ask the STREAM owner for Contributor access." : error.message);
  return { added: name, id: data?.id, visibility: a.publish ? "public (CC BY 4.0, unreviewed until an editor checks it)" : "private",
    note: a.publish ? "Everyone can now select it as a model." : "Only the user sees it, in their model lists on the website. Publish it with set_visibility if they ask." };
}
async function saveDataset(ctx: Ctx, a: Any) {
  const s = await loadSetup(ctx, a.setup), meas = parseData(a.data, instrumentsOf(s.job), s.name);
  const name = String(a.name || "").trim().slice(0, 200); if (!name) throw new Error("Give the data a name.");
  const body = { kind: "dataset", notes: a.notes || "", setup: s.name, via: "claude",
    instruments: meas.map((m) => ({ name: m.name, kind: m.kind, model: m.model || null, lo: m.lo, hi: m.hi, y: m.y })) };
  const { data, error } = await ctx.db.from("library_entries").insert({ kind: "contrib", name, body, visibility: a.publish ? "public" : "private" }).select("id").single();
  if (error) throw new Error(error.code === "42501" ? "Your account can't save data. Ask the STREAM owner for Contributor access." : error.message);
  return { saved: name, id: data?.id, instruments: meas.map((m) => m.name), visibility: a.publish ? "public (CC BY 4.0)" : "private",
    note: "Fit it again with fit_data (dataset: this id), or open it on the website under Fit to your data → Open saved data." };
}
async function setVisibility(ctx: Ctx, a: Any) {
  const table = a.type === "setup" ? "setups" : a.type === "library_entry" ? "library_entries" : null;
  if (!table) throw new Error("type is 'setup' or 'library_entry'.");
  const vis = a.public ? "public" : "private";
  const { data, error } = await ctx.db.from(table).update({ visibility: vis }).eq("id", a.id).eq("owner", ctx.userId).select("id, name, visibility, published_at");
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error("Not found among the user's own items. Only the owner can publish or unpublish something.");
  const r = data[0];
  return { name: r.name, visibility: r.visibility, published: r.published_at || undefined, license: r.visibility === "public" ? "CC BY 4.0" : undefined,
    note: r.visibility === "public" ? "Visible to every STREAM user, credited to the user, marked unreviewed until an editor checks it." : "Private again: only the user sees it. Copies others already downloaded stay with them." };
}

const HANDLERS: Record<string, (ctx: Ctx, a: Any) => Promise<Any>> = {
  list_setups: listSetups, describe_setup: describeSetup, simulate, predict_instruments: predictInstruments, parametric_study: parametricStudy, fit_data: fitData,
  list_library: listLibrary, get_library_entry: getLibraryEntry, list_streams: listStreams, get_scans: getScans, save_setup: saveSetup, add_library_entry: addLibraryEntry,
  save_dataset: saveDataset, set_visibility: setVisibility,
};

// --------------------------------------------------------------------------------- JSON-RPC
async function rpc(ctx: Ctx, msg: Any): Promise<Any | null> {
  const { id, method, params } = msg || {};
  const ok = (result: unknown) => ({ jsonrpc: "2.0", id, result });
  const fail = (code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
  if (id === undefined || id === null) return null;   // notifications: nothing to answer
  try {
    if (method === "initialize") {
      const want = params?.protocolVersion;
      return ok({ protocolVersion: PROTOCOLS.includes(want) ? want : PROTOCOLS[0], capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "stream", title: "STREAM (Clarkson AIRLab)", version: "1.0.0", websiteUrl: SITE },
        instructions: "STREAM simulates aerosol measurement trains (sampling lines, dryers, neutralizers, DMA–CPC/SMPS, APS, optical spectrometers) and the inversions that turn instrument signals into size distributions. Start with list_setups and describe_setup. Use predict_instruments and parametric_study for fast what-if questions, simulate for the full chain with inversions A (simpler models) and B (same models as truth), and fit_data to find the aerosol properties (refractive index, density, shape factor, κ) that explain measured data. Diameters are in nm and distributions in dN/dlogDp (cm⁻³) unless stated. Results are from an unvalidated research prototype." });
    }
    if (method === "ping") return ok({});
    if (method === "tools/list") return ok({ tools: TOOLS });
    if (method === "tools/call") {
      const h = HANDLERS[params?.name];
      if (!h) return fail(-32602, `Unknown tool ${params?.name}`);
      try {
        const res = await h(ctx, params.arguments || {});
        return ok({ content: [{ type: "text", text: JSON.stringify(res) }], structuredContent: res, isError: false });
      } catch (e) {
        return ok({ content: [{ type: "text", text: String((e as Error)?.message || e) }], isError: true });
      }
    }
    if (method === "resources/list") return ok({ resources: [] });
    if (method === "prompts/list") return ok({ prompts: [] });
    return fail(-32601, `Method not found: ${method}`);
  } catch (e) {
    return fail(-32603, String((e as Error)?.message || e));
  }
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method === "GET" && url.pathname.endsWith("/.well-known/oauth-protected-resource")) {
    return json({ resource: SELF, authorization_servers: [`${SB_URL}/auth/v1`], bearer_methods_supported: ["header"], scopes_supported: ["openid", "email", "profile"],
      resource_name: "STREAM (Clarkson AIRLab)", resource_documentation: `${SITE}/claude.html` });
  }
  if (req.method === "GET") return new Response("STREAM MCP endpoint. Add it to Claude as a custom connector.", { status: 405, headers: { ...CORS, Allow: "POST" } });
  if (req.method === "DELETE") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return new Response(null, { status: 405, headers: CORS });

  const ctx = await authenticate(req);
  if (!ctx) return unauthorized();

  let body: Any;
  try { body = await req.json(); } catch { return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400); }
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map((m) => rpc(ctx, m)))).filter(Boolean);
    return out.length ? json(out) : new Response(null, { status: 202, headers: CORS });
  }
  const out = await rpc(ctx, body);
  return out ? json(out) : new Response(null, { status: 202, headers: CORS });
});
