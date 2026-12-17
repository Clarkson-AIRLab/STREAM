// Local test of the STREAM connector: MCP protocol, every tool, with a stand-in database.
// Run: STREAM_MCP_TEST=1 SUPABASE_URL=https://example.supabase.co SUPABASE_ANON_KEY=x deno run -A supabase/tests/stream_mcp_test.ts
// deno-lint-ignore-file no-explicit-any
const rows: Record<string, any[]> = {
  setups: [{ id: "11111111-1111-4111-8111-111111111111", name: "Old setup", config: { graph: {} }, owner: "test-user", visibility: "private", updated_at: "2026-12-01" }],
  library_entries: [{ id: "lib-1", name: "CPC 3756 efficiency", kind: "contrib", body: { kind: "data", component: "cpc_eff", x: [3, 5], y: [0.5, 1] }, reviewed: true, owner: "u-x", created_at: "2026-12-01" }],
  streams: [{ id: "22222222-2222-4222-8222-222222222222", name: "AIRlab APS", instrument: "tsi-3321", visibility: "private", owner: "test-user", created_at: "2026-12-01", last_scan_at: "2026-12-15" }],
  scans: [{ id: 1, stream_id: "22222222-2222-4222-8222-222222222222", t_start: "2026-12-15T10:00:00Z", t_end: "2026-12-15T10:05:00Z", data: { d_um: [0.6, 0.8, 1, 1.5, 2, 3], y: [10, 20, 15, 8, 3, 1], weight: "dN/dlogDp" } }],
};
class Q { t: string; f: ((r: any) => boolean)[] = []; op = "select"; vals: any = null; one = false; lim = 1e9;
  constructor(t: string) { this.t = t; }
  select() { return this; } order() { return this; } limit(n: number) { this.lim = n; return this; }
  eq(k: string, v: any) { this.f.push((r) => r[k] === v); return this; } gte(k: string, v: any) { this.f.push((r) => r[k] >= v); return this; }
  ilike(k: string, v: string) { const re = new RegExp("^" + v.replace(/%/g, ".*") + "$", "i"); this.f.push((r) => re.test(r[k])); return this; }
  maybeSingle() { this.one = true; return this; } single() { this.one = true; return this; }
  insert(v: any) { this.op = "insert"; this.vals = v; return this; }
  update(v: any) { this.op = "update"; this.vals = v; return this; }
  then(ok: any, bad: any) {
    let res: any;
    if (this.op === "update") { const hit = rows[this.t].filter((r) => this.f.every((f) => f(r))); hit.forEach((r) => { Object.assign(r, this.vals); if (r.visibility === "public") r.published_at = "2026-12-16T00:00:00Z"; else r.published_at = null; }); res = { data: hit.map((r) => ({ ...r })), error: null }; }
    else if (this.op === "insert") { const id = crypto.randomUUID(); rows[this.t].push({ id, owner: "test-user", ...this.vals }); res = { data: this.one ? { id } : null, error: null }; }
    else { const d = rows[this.t].filter((r) => this.f.every((f) => f(r))).slice(0, this.lim); res = { data: this.one ? d[0] || null : d, error: null }; }
    return Promise.resolve(res).then(ok, bad);
  }
}
(globalThis as any).__testDb = { from: (t: string) => new Q(t) };
let served: any;
const realServe = Deno.serve;
(Deno as any).serve = (h: any) => { served = h; return { finished: Promise.resolve(), shutdown() {} }; };
await import("../functions/stream-mcp/index.ts");
(Deno as any).serve = realServe;
let ok = true, n = 0;
const check = (name: string, cond: any, extra = "") => { ok &&= !!cond; console.log((cond ? "PASS " : "FAIL ") + name + (cond || !extra ? "" : `  [${extra}]`)); };
const call = async (method: string, params: any = {}, auth = true) => {
  const r = await served(new Request("https://example.supabase.co/functions/v1/stream-mcp", { method: "POST", headers: { "content-type": "application/json", ...(auth ? { authorization: "Bearer t" } : {}) }, body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method, params }) }));
  return { status: r.status, headers: r.headers, body: r.status === 202 ? null : await r.json() };
};
const tool = async (name: string, args: any) => { const r = await call("tools/call", { name, arguments: args }); const res = r.body.result; return res.isError ? { error: res.content[0].text } : res.structuredContent; };

const un = await call("initialize", {}, false);
check("no token: 401 pointing to the resource metadata", un.status === 401 && /resource_metadata=".*oauth-protected-resource"/.test(un.headers.get("www-authenticate") || ""));
const meta = await (await served(new Request("https://example.supabase.co/functions/v1/stream-mcp/.well-known/oauth-protected-resource"))).json();
check("protected-resource metadata names Supabase Auth", meta.authorization_servers[0] === "https://example.supabase.co/auth/v1" && meta.resource.endsWith("/stream-mcp"));
const init = await call("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test" } });
check("initialize", init.body.result.protocolVersion === "2025-06-18" && init.body.result.capabilities.tools);
const note = await served(new Request("https://x/functions/v1/stream-mcp", { method: "POST", headers: { authorization: "Bearer t", "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) }));
check("notification: 202", note.status === 202);
const tl = await call("tools/list");
check("14 tools listed", tl.body.result.tools.length === 14, tl.body.result.tools.map((t: any) => t.name).join(","));

const ls = await tool("list_setups", {});
check("list_setups: templates and saved", ls.templates.length === 8 && ls.saved_setups[0].runnable === false);
const ds = await tool("describe_setup", { setup: "smps-optical" });
check("describe_setup: instruments", ds.instruments.map((i: any) => i.name).join(",") === "SMPS,UHSAS,POPS,CMASS", JSON.stringify(ds.instruments.map((i: any) => i.name)));
const old = await tool("describe_setup", { setup: "Old setup" });
check("old saved setup: explains how to fix", old.error && /save it again/.test(old.error));

let t = Date.now();
const sim = await tool("simulate", { setup: "smps-optical", points: 10 });
check("simulate: four instruments with A/B", sim.instruments?.length === 4 && sim.instruments.every((i: any) => i.totals.inversion_B.N_cm3 > 0), sim.error || "");
const smpsB = sim.instruments?.[0].totals.number_difference.B;
check("simulate: SMPS inversion B within 10% of truth", smpsB && Math.abs(parseFloat(smpsB)) < 10, smpsB);
const amb = await tool("simulate", { setup: "ambient", points: 5 });
const apsT = amb.instruments?.find((i: any) => i.instrument === "APS")?.totals;
check("simulate: APS totals over one range, B within 25% of truth", apsT?.range_nm?.[0] === 1000 && Math.abs(apsT.inversion_B.N_cm3 / apsT.truth.N_cm3 - 1) < 0.25, JSON.stringify(apsT));
console.log("   simulate took", Date.now() - t, "ms", JSON.stringify(sim.instruments?.map((i: any) => [i.instrument, i.totals.number_difference])));

const pr = await tool("predict_instruments", { setup: "smps-optical", aerosol: { refractive_index_real: 1.45 } });
check("predict_instruments", pr.instruments?.length === 4 && pr.aerosol.refractive_index_real === 1.45, pr.error || "");

const ps = await tool("parametric_study", { setup: "smps-optical", property: "refractive_index_real", from: 1.4, to: 1.7, steps: 3 });
const smpsN = ps.instruments?.[0].by_value.map((r: any) => r.N_cm3), uhsasD = ps.instruments?.[1].by_value.map((r: any) => r.median_diameter_nm);
check("parametric_study: SMPS insensitive, UHSAS sensitive to n", smpsN && new Set(smpsN).size === 1 && new Set(uhsasD).size === 3, JSON.stringify([smpsN, uhsasD]));

// fit: data from the setup at n = 1.50, start the fit from 1.40
const truth = await tool("predict_instruments", { setup: "smps-optical", aerosol: { refractive_index_real: 1.50 }, points: 40 });
const data = truth.instruments.filter((i: any) => i.instrument !== "CMASS").map((i: any) => ({ instrument: i.instrument, diameter_nm: i.reported_dNdlogDp.map((p: any) => p[0]), values: i.reported_dNdlogDp.map((p: any) => p[1] * (1 + 0.05 * Math.sin(p[0]))) }));
t = Date.now();
const fit = await tool("fit_data", { setup: "smps-optical", data, fit: ["refractive_index_real", "density_kg_m3"], start: { refractive_index_real: 1.40 } });
const nb = fit.fitted_properties?.["refractive index (real)"];
check("fit_data: refractive index recovered (1.50)", nb && Math.abs(nb.best - 1.5) < 0.02 && nb.constrained, JSON.stringify(fit).slice(0, 400));
check("fit_data: density skipped (no APS)", fit.not_fitted?.[0]?.startsWith("density"));
console.log("   fit took", Date.now() - t, "ms;", fit.model_evaluations, "evaluations;", JSON.stringify(nb), "χ²/dof", fit.fit_quality?.reduced_chi2);

const lib = await tool("list_library", {});
check("list_library", lib.entries[0].name === "CPC 3756 efficiency");
const sc = await tool("get_scans", { stream: "AIRlab APS" });
check("get_scans: totals", sc.scans[0].totals.N_cm3 > 0);
const sv = await tool("save_setup", { name: "UHSAS at n 1.45", from_setup: "smps-optical", aerosol: { refractive_index_real: 1.45 } });
const saved = rows.setups.find((r) => r.name === "UHSAS at n 1.45");
check("save_setup: job and diagram updated", sv.id && saved.config.job.params.n_re === 1.45 && saved.config.graph.nodes.find((n: any) => n.type === "source").params.n_re === 1.45);
const sim2 = await tool("predict_instruments", { setup: "UHSAS at n 1.45" });
check("saved setup runs", sim2.instruments?.length === 4 && sim2.aerosol.refractive_index_real === 1.45);
const bad = await tool("add_library_entry", { name: "x", component: "cpc_eff", diameter_nm: [5, 10], values: [0.5, 3] });
check("add_library_entry: checks values", /between 0 and 1/.test(bad.error || ""));
const add = await tool("add_library_entry", { name: "My CPC curve", component: "cpc_eff", diameter_nm: [3, 5, 10], values: [0.2, 0.7, 1] });
check("add_library_entry: private by default", add.added === "My CPC curve" && rows.library_entries.length === 2 && rows.library_entries[1].visibility === "private");
const pubd = await tool("set_visibility", { type: "library_entry", id: add.id, public: true });
check("set_visibility: publishes own entry", pubd.visibility === "public" && pubd.license === "CC BY 4.0");
const notMine = await tool("set_visibility", { type: "library_entry", id: "lib-1", public: false });
check("set_visibility: refuses others' entries", /Only the owner/.test(notMine.error || ""), JSON.stringify(notMine));
const sd = await tool("save_dataset", { name: "Chamber run 3", setup: "smps-optical", data });
check("save_dataset: private, with instruments", sd.id && rows.library_entries.find((r) => r.id === sd.id).visibility === "private" && sd.instruments.length === 3, JSON.stringify(sd));
const lsd = await tool("list_library", { kind: "dataset", mine_only: true });
check("list_library: my datasets", lsd.entries.length === 1 && lsd.entries[0].visibility === "private" && lsd.entries[0].instruments.length === 3);
const fit2 = await tool("fit_data", { setup: "smps-optical", dataset: "Chamber run 3", fit: ["refractive_index_real"], start: { refractive_index_real: 1.40 } });
check("fit_data from a saved dataset", Math.abs((fit2.fitted_properties?.["refractive index (real)"]?.best ?? 0) - 1.5) < 0.02, JSON.stringify(fit2).slice(0, 300));
console.log(ok ? "ALL PASS" : "SOME FAILED"); Deno.exit(ok ? 0 : 1);
