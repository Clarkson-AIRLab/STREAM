(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const UI = window.StreamUI;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
  const NS = "http://www.w3.org/2000/svg";
  const NW = 136, NH = 46, VW = 960, VH = 420;
  const CAT = window.STREAM_CATALOG || null;
  // ------------------------------------------------------------ instrument models (catalog + the user's own)
  const USER_KEY = "stream.userModels.v1";
  function userModels() { try { return JSON.parse(localStorage.getItem(USER_KEY) || "[]"); } catch (e) { return []; } }
  function saveUserModels(list) { try { localStorage.setItem(USER_KEY, JSON.stringify(list)); return true; } catch (e) { return false; } }
  const MODEL_TYPES = ["cpc", "ops", "source"];
  const VALUE_KEYS = { cpc: ["d50_nm", "d0_nm", "tau_s"], ops: ["wl_nm", "angles", "cal_n", "dmin_nm", "dmax_nm", "channels", "sig", "flow_lpm", "sample_s"],
    source: ["flow_lpm", "rh_pct", "m1N", "m1G", "m1S", "m2N", "m2G", "m2S", "m3N", "m3G", "m3S", "rho", "n_re", "n_im", "chi", "kappa"] };
  function modelsFor(type) { return ((CAT && CAT[type]) || []).concat(userModels().filter((m) => m.type === type)); }
  function findModel(type, id) { return id ? modelsFor(type).find((m) => m.id === id) || null : null; }
  function cpcValues(m) { return CAT ? CAT.cpcParams(m) : { d50_nm: m.d50_nm, d0_nm: m.d0_nm != null ? m.d0_nm : 0.45 * m.d50_nm, tau_s: m.tau_s || 0.6, d0from: "", taufrom: "" }; }
  function modelValues(type, m) {
    if (type === "cpc") { const v = cpcValues(m); return { d50_nm: v.d50_nm, d0_nm: v.d0_nm, tau_s: v.tau_s }; }
    if (type === "source" && m.modes && CAT && CAT.sourceParams) return CAT.sourceParams(m);
    const o = {}; VALUE_KEYS[type].forEach((k) => { if (m[k] != null) o[k] = m[k]; }); return o;
  }
  function modelOptions(type, sel) {
    const groups = new Map();
    modelsFor(type).forEach((m) => { const g = m.user ? (type === "source" ? "My sources" : "My models") : type === "source" ? m.group || "Other" : m.maker + (m.status === "discontinued" ? " (discontinued)" : ""); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(m); });
    const tag = (m) => (m.user || type === "source" ? "" : type === "cpc" ? " · " + m.d50_nm + " nm" : ` · ${m.dmin_nm}–${m.dmax_nm >= 1000 ? m.dmax_nm / 1000 + " µm" : m.dmax_nm + " nm"}`);
    const label = (m) => type === "source" && m.maker ? `${m.maker} ${m.model}` : m.model;
    return `<option value="">${type === "source" ? "Custom source" : "Custom values"}</option>` + [...groups].map(([g, list]) => `<optgroup label="${esc(g)}">${list.map((m) => `<option value="${esc(m.id)}" ${m.id === sel ? "selected" : ""}>${esc(label(m) + tag(m))}</option>`).join("")}</optgroup>`).join("");
  }
  const FIELD_NAMES = { modes: "output size distribution", rh_pct: "humidity", chi: "shape factor", d50_nm: "d50", flow_lpm: "flow", tau_s: "mixing time", d0_nm: "d0", cal_n: "calibration index", sig: "pulse-height spread", wl_nm: "light source", angles: "collection angles", channels: "channels" };
  function modelInfo(n) {
    const m = findModel(n.type, n.params.model);
    const upBtn = `<label class="small filebtn">Upload a ${n.type === "source" ? "source" : "model"} file<input type="file" id="dgi-upmodel" accept=".txt,.json,text/plain,application/json"></label>`;
    if (!m) return `<p class="delta">${n.type === "source" ? "Pick a generator to fill in its output and particle properties, or enter your own. A blank field keeps the value shown in grey, which the simulation uses now." : "Pick a model to fill in its values, or enter your own."}</p><div class="runbar"><button type="button" class="small" id="dgi-savemodel">Save as my ${n.type === "source" ? "source" : "model"}</button>${upBtn}</div><p class="formmsg" id="dgi-modelmsg"></p>`;
    const fmtN = (x) => x >= 1e4 ? x.toExponential(0).replace("e+", "e") : x;
    let bits, derived = "";
    if (n.type === "cpc") {
      const v = cpcValues(m);
      bits = [m.fluid, m.flow_lpm ? `${m.flow_lpm} L/min through the optics` : null, m.max_conc ? `single count to ${fmtN(m.max_conc)} cm⁻³` : null].filter(Boolean).join(" · ");
      derived = `<br>d0 ${v.d0_nm} nm (${esc(v.d0from)}); τ ${v.tau_s} s (${esc(v.taufrom)}).`;
    } else if (n.type === "source") {
      const v = modelValues("source", m), modes = [1, 2, 3].filter((i) => +v[`m${i}N`] > 0).map((i) => `${(+v[`m${i}N`]).toPrecision(2).replace(/\.0+$/, "")} cm⁻³ at ${v[`m${i}G`]} nm, σg ${v[`m${i}S`]}`);
      bits = [modes.length ? "Output: " + modes.join("; ") : null, v.rho ? `${v.rho} kg/m³, n ${v.n_re}${v.n_im ? " + " + v.n_im + "i" : ""}, κ ${v.kappa}${v.chi > 1 ? ", χ " + v.chi : ""}` : null, v.flow_lpm ? `${v.flow_lpm} L/min` : null].filter(Boolean).join(" · ");
    } else bits = [m.wl_nm === "white" ? "white light" : m.wl_nm ? `${m.wl_nm} nm light` : null, m.angles ? `collects ${m.angles}°` : null, m.flow_lpm ? `${m.flow_lpm} L/min` : null].filter(Boolean).join(" · ");
    const est = (m.assumed || []).length ? `<br><b>Estimated, not from the maker:</b> ${m.assumed.map((a) => FIELD_NAMES[a] || a).join(", ")}.` : "";
    return `<p class="delta">${esc(bits)}${derived}${m.notes ? "<br>" + esc(m.notes) : ""}${est}
      ${(m.sources || []).map((s) => s.u ? `<br><a href="${esc(s.u)}" target="_blank" rel="noopener">${esc(s.t)}</a>` : `<br>${esc(s.t)}`).join("")}</p>
      <div class="runbar"><button type="button" class="small" id="dgi-dlmodel">Download catalog entry</button>${m.user ? `<button type="button" class="small" id="dgi-rmmodel">Delete my ${n.type === "source" ? "source" : "model"}</button>` : ""}${upBtn}</div><p class="formmsg" id="dgi-modelmsg"></p>`;
  }
  // Match free text such as "TSI 3776" or "UHSAS" to a catalog entry (longest model name wins).
  function matchModel(type, text) {
    const t = String(text).toLowerCase().replace(/[^a-z0-9.]+/g, " ");
    let best = null, bl = 0;
    modelsFor(type).forEach((m) => { const key = String(m.model).toLowerCase().split(/[ (]/)[0].replace(/[^a-z0-9.]+/g, " ").trim(); if (key.length >= 3 && (" " + t + " ").includes(" " + key + " ") && key.length > bl) { best = m; bl = key.length; } });
    return best;
  }
  function entryText(m) { const o = Object.assign({}, m); delete o.user; delete o.type; return JSON.stringify(o, null, 2) + ","; }

  // ------------------------------------------------------------ component catalog
  // sim: "yes" = modeled; "pass" = on the path, transmitted unchanged for now; "no" = not simulated yet
  const P = (key, label, unit, def, kind) => ({ key, label, unit, def, kind: kind || "num" });
  const TYPES = {
    source: { label: "Aerosol source", sim: "yes", params: [Object.assign(P("model", "Type", "", "", "model"), { mtype: "source" }), P("rh_pct", "Relative humidity", "%", 30), P("flow_lpm", "Output flow", "L/min", null),
      P("m1N", "Mode 1 number", "cm⁻³", null), P("m1G", "Mode 1 GMD", "nm", null), P("m1S", "Mode 1 σg", "", null),
      P("m2N", "Mode 2 number", "cm⁻³", null), P("m2G", "Mode 2 GMD", "nm", null), P("m2S", "Mode 2 σg", "", null),
      P("m3N", "Mode 3 number", "cm⁻³", null), P("m3G", "Mode 3 GMD", "nm", null), P("m3S", "Mode 3 σg", "", null),
      P("rho", "Density", "kg/m³", null), P("n_re", "Refractive index", "", null), P("n_im", "Absorption (imag.)", "", null), P("chi", "Shape factor χ", "", null), P("kappa", "Hygroscopicity κ", "", null)] },
    impactor: { label: "Impactor", sim: "yes", params: [P("nozzle_mm", "Nozzle ⌀", "mm", 0.508), P("d50_nm", "Rated d50 (aero.)", "nm", 700), P("steepness", "Steepness", "", 8)] },
    cyclone: { label: "Cyclone", sim: "yes", params: [P("d50_nm", "d50", "nm", 1000), P("steepness", "Steepness", "", 4)] },
    neutralizer: { label: "Neutralizer", sim: "yes", params: [P("charges", "Charges tracked", "", 6), P("kind", "Source", "", "Radioactive", "text")] },
    dma: { label: "DMA", sim: "yes", params: [P("column", "Column", "", "long", "column"), P("sheath_lpm", "Sheath", "L/min", 3), P("aerosol_lpm", "Aerosol", "L/min", 0.3),
      P("v_start", "Voltage start", "V", 10), P("v_end", "Voltage end", "V", 9500), P("scan_s", "Up-scan", "s", 60), P("bin_s", "Count bin", "s", 0.5), P("loss_m", "Loss length", "m", 13)] },
    cpc: { label: "CPC", sim: "yes", params: [P("model", "Model", "", "", "model"), P("d50_nm", "d50", "nm", 7), P("d0_nm", "Cutoff d0", "nm", 3), P("tau_s", "Mixing time", "s", 0.6)] },
    diluter: { label: "Diluter", sim: "yes", params: [P("factor", "Dilution factor", "×", 10)] },
    dryer: { label: "Dryer", sim: "yes", params: [P("rh_out_pct", "Outlet RH", "%", 15), P("length_m", "Length", "m", 0.3), P("id_mm", "Flow path ⌀", "mm", 10)] },
    humidifier: { label: "Humidifier", sim: "pass", params: [] },
    mixing_chamber: { label: "Mixing chamber", sim: "pass", params: [] },
    splitter: { label: "Flow splitter", sim: "pass", params: [P("exhaust", "Exhaust line", "", "yes", "exhaust")] },
    valve: { label: "Valve", sim: "pass", params: [] },
    opc: { label: "OPC", sim: "no", params: [P("flow_lpm", "Sample flow", "L/min", 1), P("dmin_um", "Smallest size", "µm", 0.3), P("dmax_um", "Largest size", "µm", 10), P("channels", "Channels", "", 16)] },
    ops: { label: "Optical spectrometer", sim: "yes", params: [Object.assign(P("model", "Model", "", "", "model"), { mtype: "ops" }), P("wl_nm", "Light, nm or white", "", "633", "text"), P("angles", "Collection angles", "°", "30-150", "text"),
      P("cal_n", "Calibration index", "", 1.59), P("dmin_nm", "Smallest size", "nm", 100), P("dmax_nm", "Largest size", "nm", 3000), P("channels", "Channels", "", 32), P("sig", "Pulse spread σ (ln)", "", 0.08),
      P("flow_lpm", "Sample flow", "L/min", 0.1), P("sample_s", "Sample time", "s", 10), P("merge", "Merge every n channels", "", 1), P("response", "Response", "", "catalog", "response")] },
    aps: { label: "APS", sim: "yes", params: [P("flow_lpm", "Sample flow", "L/min", 1), P("sample_s", "Sample time", "s", 20), P("d50_lo_um", "Lower d50", "µm", 0.6), P("cut_um", "Inlet cut", "µm", 15), P("res", "Resolution σg", "", 1.05)] },
    electrometer: { label: "Electrometer", sim: "no", params: [] },
    aac: { label: "AAC (aerodynamic classifier)", sim: "no", params: [P("d_set_nm", "Set aerodynamic size", "nm", 500), P("sheath_lpm", "Sheath", "L/min", 3), P("aerosol_lpm", "Aerosol", "L/min", 0.3)] },
    cpma: { label: "CPMA (mass classifier)", sim: "no", params: [P("m_set_fg", "Set mass", "fg", 1), P("res", "Resolution Rm", "", 3), P("flow_lpm", "Flow", "L/min", 0.3)] },
    apm: { label: "APM (aerosol particle mass analyzer)", sim: "no", params: [P("m_set_fg", "Set mass", "fg", 1), P("flow_lpm", "Flow", "L/min", 0.3)] },
    sensor: { label: "Low-cost PM sensor", sim: "no", params: [P("model", "Make and model", "", "", "text"), P("flow_lpm", "Flow", "L/min", 0.1)] },
    filter: { label: "Filter", sim: "no", params: [] },
    pump: { label: "Pump", sim: "no", params: [] },
    mfc: { label: "Flow controller", sim: "no", params: [] },
    other: { label: "Other", sim: "no", params: [] },
  };
  const defaults = (type) => Object.fromEntries((TYPES[type] || TYPES.other).params.map((p) => [p.key, p.def]));
  // General kinds of block. "Add" offers these; a block's Type list offers only the types of its own kind.
  const CATS = [
    { key: "source", label: "Aerosol source", types: ["source"] },
    { key: "cond", label: "Aerosol conditioner (neutralizer, dryer, diluter…)", types: ["neutralizer", "dryer", "diluter", "humidifier", "mixing_chamber"] },
    { key: "imp", label: "Impactor or inlet", types: ["impactor", "cyclone"] },
    { key: "cls", label: "Aerosol classifier (DMA, AAC, CPMA…)", types: ["dma", "aac", "cpma", "apm"] },
    { key: "tube", label: "Tubing", types: [] },
    { key: "sensor", label: "Sensor", types: ["sensor"] },
    { key: "inst", label: "Instrument (CPC, APS, optical…)", types: ["cpc", "aps", "ops", "opc", "electrometer", "filter"] },
    { key: "acc", label: "Accessory (splitter, valve, pump…)", types: ["splitter", "valve", "pump", "mfc", "other"] },
  ];
  const catOf = (type) => CATS.find((c) => c.types.includes(type)) || CATS[CATS.length - 1];

  // ------------------------------------------------------------ units shown in the diagram (values are stored in m, mm, L/min)
  const UNITS = { len: { m: 1, cm: 0.01, mm: 0.001, in: 0.0254, ft: 0.3048 }, dia: { mm: 1, cm: 10, in: 25.4 }, flow: { "L/min": 1, "cm³/s": 0.06, "m³/h": 1000 / 60, cfm: 28.3168 } };
  const UNIT_KEY = "stream.units.v1";
  const U = (() => { let u = {}; try { u = JSON.parse(localStorage.getItem(UNIT_KEY) || "{}"); } catch (e) { u = {}; }
    const out = { len: "m", dia: "mm", flow: "L/min" }; Object.keys(out).forEach((q) => { if (u[q] && UNITS[q][u[q]]) out[q] = u[q]; }); return out; })();
  // which quantity a stored field holds, from its unit and key
  const qtyOf = (unit, key) => unit === "L/min" ? "flow" : unit === "m" ? "len" : unit === "mm" && /(^id_|_mm$|nozzle)/.test(key) ? "dia" : null;
  const sig = (v) => +(+v).toPrecision(5);
  const toDisp = (v, q) => (v == null || v === "" || !isFinite(+v) || !q ? v : sig(+v / UNITS[q][U[q]]));
  const fromDisp = (x, q) => (x == null || x === "" || !isFinite(+x) || !q ? x : +x * UNITS[q][U[q]]);
  const fmtQty = (v, q) => `${toDisp(v, q)} ${U[q]}`;

  // ------------------------------------------------------------ tubing materials
  const MATERIALS = [
    ["", "Not set (treated as conductive)", true], ["ss", "Stainless steel", true], ["cu", "Copper", true], ["al", "Aluminium", true], ["csil", "Conductive silicone", true],
    ["tygon", "Tygon / PVC", false], ["ptfe", "PTFE (Teflon)", false], ["pe", "Polyethylene", false], ["nylon", "Nylon", false], ["glass", "Glass", false],
  ];
  const conductive = (m) => { const r = MATERIALS.find((x) => x[0] === (m || "")); return !r || r[2]; };
  const materialName = (m) => { const r = MATERIALS.find((x) => x[0] === (m || "")); return r ? r[1] : "Not set"; };

  // ------------------------------------------------------------ flows: what each block takes in and gives out
  // Defaults, each overridable on the block (n.flow = { in, out }, L/min; null = default):
  //   source        gives its output flow; if not set it supplies whatever downstream draws
  //   instruments   take a fixed inlet flow (APS 5 L/min total; CPC from its model; optical from its sample flow)
  //   classifiers   take and give their aerosol flow (sheath and excess flows are internal)
  //   diluter       gives inlet flow × dilution factor
  //   splitter      sends each outlet what it draws; with an exhaust line the rest leaves there
  //   other blocks  pass on what arrives
  const NO_OUT = ["cpc", "aps", "ops", "opc", "sensor", "electrometer"];   // no outlet circle (see render)
  const SINKS = ["cpc", "aps", "ops", "opc", "sensor", "electrometer", "filter", "pump"];
  const FIXED = ["dma", "aac", "cpma", "apm"];
  function defaultIn(n) {
    const p = n.params || {};
    if (n.type === "aps") return 5;
    if (n.type === "cpc") { const m = findModel("cpc", p.model); if (!m) return null; return Array.isArray(m.inlet_lpm) ? m.inlet_lpm : (m.inlet_lpm || m.flow_lpm || null); }
    if (["ops", "opc", "sensor"].includes(n.type)) return +p.flow_lpm || null;
    if (n.type === "dma" || n.type === "aac") return +p.aerosol_lpm || 0.3;
    if (n.type === "cpma" || n.type === "apm") return +p.flow_lpm || 0.3;
    return null;
  }
  function flowPlan(g) {
    const byId = new Map(g.nodes.map((n) => [n.id, n]));
    const ins = (n) => g.edges.filter((e) => e.to === n.id && byId.has(e.from)), outs = (n) => g.edges.filter((e) => e.from === n.id && byId.has(e.to));
    const fl = (n) => n.flow || {};
    const isSplit = (n) => n.type === "splitter" || outs(n).length > 1;
    const exhaust = (n) => n.type === "splitter" && (n.params.exhaust || "yes") === "yes";
    // what a block draws at its inlet (null = takes whatever arrives); an array means any of these settings
    const memoD = new Map(), memoS = new Map(), memoE = new Map();
    function demand(n, seen) {
      if (memoD.has(n.id)) return memoD.get(n.id);
      seen = seen || new Set(); if (seen.has(n.id)) return null; seen.add(n.id);
      let d = fl(n).in != null ? +fl(n).in : defaultIn(n);
      if (d == null && !SINKS.includes(n.type)) {
        const kids = outs(n).map((e) => edgeDemand(e, seen));
        if (kids.length && kids.every((k) => k != null)) { d = kids.reduce((a, k) => a + (Array.isArray(k) ? k[0] : k), 0); if (n.type === "diluter") d = d / Math.max(1, +n.params.factor || 1); }
      }
      memoD.set(n.id, d); return d;
    }
    function edgeDemand(e, seen) { const to = byId.get(e.to), d = demand(to, seen); if (d == null) return null; const k = ins(to).length || 1; return Array.isArray(d) ? d.map((v) => v / k) : d / k; }
    // what a block gives at its outlet (null = undetermined: follows what downstream draws)
    function supplyOut(n, seen) {
      if (memoS.has(n.id)) return memoS.get(n.id);
      seen = seen || new Set(); if (seen.has(n.id)) return null; seen.add(n.id);
      let s;
      if (fl(n).out != null) s = +fl(n).out;
      else if (n.type === "source") s = n.params.flow_lpm != null && n.params.flow_lpm !== "" ? +n.params.flow_lpm : null;
      else if (FIXED.includes(n.type)) s = defaultIn(n);
      else { const si = supplyIn(n, seen); s = si == null ? null : n.type === "diluter" ? si * Math.max(1, +n.params.factor || 1) : si; }
      memoS.set(n.id, s); return s;
    }
    function supplyIn(n, seen) { const es = ins(n); if (!es.length) return null; let t = 0; for (const e of es) { const v = edgeSupply(e, seen); if (v == null) return null; t += v; } return t; }
    function edgeSupply(e, seen) {
      if (memoE.has(e.id)) return memoE.get(e.id);
      const from = byId.get(e.from), os = outs(from), tot = supplyOut(from, seen);
      let v;
      if (tot == null) v = null;
      else if (os.length === 1 && !exhaust(from)) v = tot;
      else {
        const ds = os.map((x) => { const d = edgeDemand(x); return Array.isArray(d) ? d[0] : d; });
        const sum = ds.reduce((a, d) => a + (d || 0), 0), mine = ds[os.indexOf(e)];
        if (ds.every((d) => d != null) && sum > 0) v = exhaust(from) && tot >= sum ? mine : tot * mine / sum;
        else v = tot / os.length;
      }
      memoE.set(e.id, v); return v;
    }
    // flow in each tube: written on it, else what is supplied, else what is drawn
    const edgeQ = new Map(), issues = [], info = [];
    g.edges.forEach((e) => {
      if (!byId.has(e.from) || !byId.has(e.to)) return;
      const s = edgeSupply(e), d = edgeDemand(e), dn = Array.isArray(d) ? d[0] : d;
      edgeQ.set(e.id, +e.flow_lpm || s || dn || null);
    });
    g.nodes.forEach((n) => {
      const es = ins(n); if (!es.length) return;
      const S = supplyIn(n), Draw = fl(n).in != null ? +fl(n).in : defaultIn(n);
      if (n.type === "splitter" && exhaust(n) && S != null) {
        const kids = outs(n).map((e) => { const d = edgeDemand(e); return Array.isArray(d) ? d[0] : d; });
        if (kids.every((k) => k != null)) { const need = kids.reduce((a, k) => a + k, 0), ex = S - need;
          if (ex > 0.005) info.push({ node: n.id, text: `${n.label}: ${fmtQty(ex, "flow")} leaves through the exhaust line.` });
          else if (ex < -Math.max(0.005, 0.02 * need)) issues.push({ node: n.id, edges: es.map((e) => e.id), kind: "short", text: `${n.label}: its outlets draw ${fmtQty(need, "flow")} but only ${fmtQty(S, "flow")} arrives. Add filtered make-up air, or lower a downstream flow.` }); }
        return;
      }
      if (S == null || Draw == null) return;
      const opts = Array.isArray(Draw) ? Draw : [Draw], D = opts.reduce((a, v) => (Math.abs(v - S) < Math.abs(a - S) ? v : a), opts[0]), tol = Math.max(0.005, 0.02 * D);
      if (S > D + tol) issues.push({ node: n.id, edges: es.map((e) => e.id), kind: "excess", text: `${fmtQty(S, "flow")} arrives at ${n.label}, which takes ${fmtQty(D, "flow")}. Add a splitter with an exhaust line before it to remove the extra ${fmtQty(S - D, "flow")}.` });
      else if (S < D - tol) issues.push({ node: n.id, edges: es.map((e) => e.id), kind: "short", text: `${n.label} draws ${fmtQty(D, "flow")} but only ${fmtQty(S, "flow")} arrives. Add filtered make-up air (or dilution air) before it, or lower its flow; otherwise it pulls air from wherever it can.` });
    });
    return { edgeQ, issues, info, demand: (n) => demand(n), supplyIn: (n) => supplyIn(n), supplyOut: (n) => supplyOut(n) };
  }

  // ------------------------------------------------------------ templates
  let uid = 0; const nid = () => "n" + (++uid) + Math.random().toString(36).slice(2, 5);
  function mk(type, label, x, y, params) { return { id: nid(), type, label: label || TYPES[type].label, x, y, params: Object.assign(defaults(type), params || {}) }; }
  function ed(a, b, o) { return Object.assign({ id: nid(), from: a.id, to: b.id, length_m: null, id_mm: null, bends: null, flow_lpm: null }, o || {}); }
  const TEMPLATES = [
    { key: "smps", name: "SMPS, long DMA", desc: "Generator line, impactor, neutralizer, long-column DMA and CPC. The default setup.", build() {
      const s = mk("source", "Aerosol source", 90, 200), i = mk("impactor", null, 270, 200), n = mk("neutralizer", null, 450, 200), d = mk("dma", "DMA (long)", 630, 200), c = mk("cpc", null, 830, 200);
      return { nodes: [s, i, n, d, c], edges: [ed(s, i, { length_m: 2, id_mm: 4.6, bends: 2 }), ed(i, n), ed(n, d), ed(d, c, { length_m: 0.3, id_mm: 4.6 })] }; } },
    { key: "nano", name: "Nano SMPS", desc: "Short line, nano DMA at 15/1.5 L/min and a 2.5 nm CPC for sub-50 nm particles.", aerosol: [[8000, 15e-9, 1.5], [2000, 40e-9, 1.5], [0, 1.5e-6, 1.8]], build() {
      const s = mk("source", "Aerosol source", 120, 200), n = mk("neutralizer", null, 350, 200), d = mk("dma", "DMA (nano)", 580, 200, { column: "nano", sheath_lpm: 15, aerosol_lpm: 1.5, v_start: 10, v_end: 9500, loss_m: 3.6 }), c = mk("cpc", "CPC (2.5 nm)", 810, 200, { d50_nm: 2.5, d0_nm: 1.5, tau_s: 0.3 });
      return { nodes: [s, n, d, c], edges: [ed(s, n, { length_m: 0.5, id_mm: 4.6, bends: 1 }), ed(n, d), ed(d, c, { length_m: 0.3, id_mm: 4.6 })] }; } },
    { key: "fast", name: "Fast-scanning SMPS", desc: "Same train as the default with a 10 s up-scan, where scanning and CPC smearing matter most.", build() {
      const g = TEMPLATES[0].build(); g.nodes.find((x) => x.type === "dma").params.scan_s = 10; g.nodes.find((x) => x.type === "dma").params.bin_s = 0.1; g.nodes.find((x) => x.type === "dma").label = "DMA (fast scan)"; return g; } },
    { key: "ambient", name: "Ambient inlet, SMPS + APS + OPC", desc: "5 m humid inlet at 5 L/min split three ways: APS, OPC, and a dried SMPS branch.", aerosol: [[3000, 40e-9, 1.6], [1500, 150e-9, 1.5], [10, 2e-6, 1.8]], build() {
      const s = mk("source", "Ambient air", 80, 210, { rh_pct: 70 }), sp = mk("splitter", null, 250, 210), o = mk("opc", null, 430, 60), ap = mk("aps", null, 430, 150), dr = mk("dryer", null, 430, 270), i = mk("impactor", null, 600, 270),
        n = mk("neutralizer", null, 600, 370), d = mk("dma", "DMA (long)", 790, 370), c = mk("cpc", null, 790, 270);
      return { nodes: [s, sp, o, ap, dr, i, n, d, c], edges: [ed(s, sp, { length_m: 5, id_mm: 9.5, bends: 3, flow_lpm: 5 }), ed(sp, o, { length_m: 0.5, id_mm: 4.6, flow_lpm: 2.7 }), ed(sp, ap, { length_m: 0.4, id_mm: 9.5 }),
        ed(sp, dr, { length_m: 0.5, id_mm: 4.6 }), ed(dr, i, { length_m: 0.3, id_mm: 4.6 }), ed(i, n), ed(n, d), ed(d, c, { length_m: 0.3, id_mm: 4.6 })] }; } },
    { key: "neutapps", name: "One neutralizer, SMPS + APS", desc: "Humid aerosol dried, neutralized once, then fed to both a DMA–CPC and an APS.", aerosol: [[3000, 40e-9, 1.6], [1500, 150e-9, 1.5], [20, 1.5e-6, 1.8]], build() {
      const s = mk("source", "Aerosol source", 90, 210, { rh_pct: 80 }), dr = mk("dryer", "Diffusion dryer", 270, 210), n = mk("neutralizer", null, 450, 210),
        d = mk("dma", "DMA (long)", 640, 130), c = mk("cpc", null, 840, 130), ap = mk("aps", null, 640, 300);
      return { nodes: [s, dr, n, d, c, ap], edges: [ed(s, dr, { length_m: 1.5, id_mm: 9.5, bends: 1 }), ed(dr, n, { length_m: 0.2, id_mm: 9.5 }), ed(n, d, { length_m: 0.3, id_mm: 6.35 }),
        ed(d, c, { length_m: 0.3, id_mm: 4.6 }), ed(n, ap, { length_m: 0.5, id_mm: 9.5, bends: 1 })] }; } },
    { key: "atomizer", name: "Atomizer with diluter", desc: "Atomizer output diluted 20×, dried and classified. Source concentration set high to match.", aerosol: [[60000, 40e-9, 1.6], [30000, 150e-9, 1.5], [100, 1.5e-6, 1.8]], build() {
      const s = mk("source", "Atomizer", 90, 200), dl = mk("diluter", null, 260, 200, { factor: 20 }), dr = mk("dryer", "Diffusion dryer", 430, 200), n = mk("neutralizer", null, 600, 200), d = mk("dma", "DMA (long)", 770, 120), c = mk("cpc", null, 770, 290);
      return { nodes: [s, dl, dr, n, d, c], edges: [ed(s, dl, { length_m: 0.5, id_mm: 6.35 }), ed(dl, dr, { length_m: 0.3, id_mm: 6.35 }), ed(dr, n, { length_m: 0.5, id_mm: 4.6, bends: 1 }), ed(n, d), ed(d, c, { length_m: 0.3, id_mm: 4.6 })] }; } },
  ];
  // Whole instruments defined as data in src/instruments.js become template cards too.
  (CAT ? CAT.systems : []).forEach((sys) => TEMPLATES.push({ key: sys.key, name: sys.name, desc: sys.desc, aerosol: sys.aerosol, notes: sys.notes, build() {
    const byK = {}; const nodes = sys.nodes.map((nd) => { const m = nd.model ? findModel(nd.type, nd.model) : null; return (byK[nd.k] = mk(nd.type, nd.label, nd.x, nd.y, Object.assign({}, m ? modelValues(nd.type, m) : {}, nd.params || {}, nd.model ? { model: nd.model } : {}))); });
    return { nodes, edges: sys.edges.map((e) => { const o = Object.assign({}, e); delete o.from; delete o.to; return ed(byK[e.from], byK[e.to], o); }) }; } }));

  // ------------------------------------------------------------ state
  const st = { graph: null, sel: null, image: null, imageName: "", source: "", templateKey: null };
  let dirty = false;
  Object.defineProperty(st, "dirty", { get: () => dirty, set: (v) => { dirty = !!v; document.body.classList.toggle("dg-pending", dirty); }, enumerable: true });

  // ------------------------------------------------------------ path analysis
  function findPath(g, isTarget, mustPass) {
    const out = new Map(); g.edges.forEach((e) => { if (!out.has(e.from)) out.set(e.from, []); out.get(e.from).push(e); });
    const byId = new Map(g.nodes.map((n) => [n.id, n]));
    let best = null;
    const dfs = (nodeId, nodes, edges, seen) => {
      const n = byId.get(nodeId);
      if (isTarget(n) && (!mustPass || nodes.some(mustPass))) { if (!best || nodes.length < best.nodes.length) best = { nodes: nodes.slice(), edges: edges.slice() }; return; }
      (out.get(nodeId) || []).forEach((e) => { if (seen.has(e.to) || !byId.has(e.to)) return; seen.add(e.to); nodes.push(byId.get(e.to)); edges.push(e); dfs(e.to, nodes, edges, seen); nodes.pop(); edges.pop(); seen.delete(e.to); });
    };
    g.nodes.filter((n) => n.type === "source").forEach((s) => dfs(s.id, [s], [], new Set([s.id])));
    return best;
  }
  // tube segments along a branch, each at the RH the aerosol has at that point
  function segmentsAlong(path, upto, edgeQ, skipLastNode) {
    let rh = (+path.nodes[0].params.rh_pct || 0) / 100, dil = 1;
    const segs = [], assumed = { d: false };
    for (let k = 0; k < upto; k++) {
      const e = path.edges[k], next = path.nodes[k + 1], Q = edgeQ.get(e.id) || +e.flow_lpm || 1;
      const nodeCounts = !(skipLastNode && k === upto - 1);
      if (+e.length_m > 0) { const D = +e.id_mm || (assumed.d = true, 4.6); segs.push({ L: +e.length_m, D: D * 1e-3, Q: Q / 60000, bends: +e.bends || 0, rh }); }
      if (nodeCounts && next.type === "dryer") {
        if (+next.params.length_m > 0) segs.push({ L: +next.params.length_m, D: (+next.params.id_mm || 10) * 1e-3, Q: Q / 60000, bends: 0, rh: (+next.params.rh_out_pct || 0) / 100 });
        rh = Math.min(rh, (+next.params.rh_out_pct || 0) / 100);
      }
      if (nodeCounts && next.type === "diluter") dil *= Math.max(1, +next.params.factor || 1);
    }
    return { segs, rh, dil, assumed: assumed.d };
  }
  function plan(g) {
    const notes = [];
    if (!g.nodes.some((n) => n.type === "source")) return { ok: false, notes: ["Add an aerosol source block."] };
    const path = findPath(g, (n) => n.type === "cpc", (n) => n.type === "dma");            // DMA–CPC train, if any
    const apsPath = findPath(g, (n) => n.type === "aps");
    // every optical spectrometer reachable from the source gets its own path
    const opsPaths = g.nodes.filter((n) => n.type === "ops").map((node) => findPath(g, (n) => n === node)).filter(Boolean);
    const cpcPath = path ? null : findPath(g, (n) => n.type === "cpc");
    const anyPath = path || apsPath || opsPaths[0] || cpcPath || findPath(g, (n) => n.type !== "source" && TYPES[n.type] && (SINKS.includes(n.type) || FIXED.includes(n.type)));
    if (!anyPath) {
      const back = backwardEdges(g), byId = new Map(g.nodes.map((n) => [n.id, n]));
      if (back.length) return { ok: false, back, notes: back.map((e) => `The tube from ${byId.get(e.from).label} to ${byId.get(e.to).label} points the wrong way: flow goes from the source toward the instruments.`) };
      return { ok: false, notes: ["Connect the aerosol source to an instrument (for example an APS, an optical spectrometer, a CPC, or a DMA followed by a CPC), in flow order: from the source toward the instrument."] };
    }
    const fp = flowPlan(g), edgeQ = fp.edgeQ;
    const ap = apsPath ? segmentsAlong(apsPath, apsPath.edges.length, edgeQ) : null;
    const opsB = opsPaths.map((op) => { const node = op.nodes[op.nodes.length - 1], sg = segmentsAlong(op, op.edges.length, edgeQ); return { label: node.label, params: Object.assign({}, node.params), segments: sg.segs, rh: sg.rh, dil: sg.dil, assumed: sg.assumed, path: op }; });
    let smps = null;
    if (path) {
      const di = path.nodes.findIndex((n) => n.type === "dma");
      const dma = path.nodes[di], cpc = path.nodes[path.nodes.length - 1];
      const qa = +dma.params.aerosol_lpm || 0.3;
      const sm = segmentsAlong(path, di, edgeQ);
      // equivalent single tube for display (diffusion-equivalent length at the DMA aerosol flow)
      let Leq = 0, Lsum = 0, Dw = 0, bends = 0;
      sm.segs.forEach((sg) => { Leq += sg.L * (qa / 60000) / sg.Q; Lsum += sg.L; Dw += sg.L * sg.D * 1e3; bends += sg.bends; });
      let vol = 0, assumedPost = false;
      path.edges.slice(di).forEach((e) => { const L = +e.length_m || 0; if (!L) return; const D = +e.id_mm || (assumedPost = true, 4.6); vol += Math.PI / 4 * Math.pow(D * 1e-3, 2) * L / ((+e.flow_lpm || qa) / 60000); });
      const before = path.nodes.slice(1, di);
      const imp = before.find((n) => n.type === "impactor" || n.type === "cyclone");
      const neu = before.find((n) => n.type === "neutralizer");
      const dryer = path.nodes.slice(0, di).find((n) => n.type === "dryer");
      // flow through the impactor = flow in the tube entering it (it sets the jet velocity and so the cut size)
      let impQ = null;
      if (imp) { const k = path.nodes.indexOf(imp); const eIn = path.edges[k - 1]; impQ = eIn && edgeQ.get(eIn.id) ? edgeQ.get(eIn.id) / 60000 : null; }
      if (!neu) notes.push("No neutralizer before the DMA. The simulation still assumes a bipolar charge distribution.");
      smps = { sm, qa, di, dma, cpc, Leq, Lsum, Dw, bends, vol, assumedPost, imp, neu, dryer, impQ };
    } else if (cpcPath) notes.push("A CPC without a DMA counts the total number. Select it to see what it counts in the probe; Results show only instruments that size particles.");
    if (!path && !apsPath && !opsPaths.length && !cpcPath) notes.push("None of the connected instruments are simulated yet; select a block to probe the aerosol reaching it.");
    const onAny = new Set([].concat(path ? path.nodes : [], apsPath ? apsPath.nodes : [], cpcPath ? cpcPath.nodes : [], ...opsPaths.map((op) => op.nodes), anyPath.nodes));
    const onEdges = new Set([].concat(path ? path.edges : [], apsPath ? apsPath.edges : [], cpcPath ? cpcPath.edges : [], ...opsPaths.map((op) => op.edges), anyPath.edges));
    [...onAny].filter((n) => TYPES[n.type] && TYPES[n.type].sim === "pass").forEach((n) => notes.push(`${n.label}: passed through unchanged for now.`));
    [...onAny].filter((n) => TYPES[n.type] && TYPES[n.type].sim === "no").forEach((n) => notes.push(`${n.label} sits on a simulated path but isn't modeled yet.`));
    const off = g.nodes.filter((n) => !onAny.has(n) && n.type !== "source");
    if (off.length) notes.push(`Shown but not simulated yet: ${off.map((n) => n.label).join(", ")}.`);
    if (g.nodes.filter((n) => n.type === "aps").length > 1 || g.nodes.filter((n) => n.type === "dma").length > 1) notes.push("Only the first DMA–CPC train and the first APS are simulated.");
    if ((smps && (smps.sm.assumed || smps.assumedPost)) || (ap && ap.assumed) || opsB.some((o) => o.assumed)) notes.push("Some tubes have no inner diameter; 4.6 mm was assumed.");
    // non-conductive tubing carrying charged particles
    const charged = new Set(); g.nodes.filter((n) => n.type === "neutralizer" || n.type === "dma").forEach((n) => { const st2 = [n.id]; while (st2.length) { const id = st2.pop(); g.edges.filter((e) => e.from === id).forEach((e) => { if (!charged.has(e.id)) { charged.add(e.id); st2.push(e.to); } }); } });
    const ncs = g.edges.filter((e) => onEdges.has(e) && e.material && !conductive(e.material) && charged.has(e.id));
    if (ncs.length) notes.push(`Charged particles pass through non-conductive tubing (${[...new Set(ncs.map((e) => materialName(e.material)))].join(", ")}). Static charge on such tubing can remove them, most of all small particles; STREAM does not model this yet and treats the tubing as conductive.`);
    const src = anyPath.nodes[0];
    const values = {
      rhSrc: +src.params.rh_pct || 0, dil: smps ? smps.sm.dil : 1,
      aps: apsPath ? apsPath.nodes[apsPath.nodes.length - 1].params : null,
      ops: opsB.length ? opsB[0].params : null,
      branches: { smps: smps ? { segments: smps.sm.segs, rh: smps.sm.rh, dil: smps.sm.dil, impactorQ: smps.impQ } : null, aps: ap ? { segments: ap.segs, rh: ap.rh, dil: ap.dil } : null,
        ops: opsB.map((o) => ({ label: o.label, params: o.params, segments: o.segments, rh: o.rh, dil: o.dil })) },
    };
    if (smps) Object.assign(values, {
      lineL: +smps.Leq.toFixed(3), lineD: +(smps.Lsum ? smps.Dw / smps.Lsum : 4.6).toFixed(2), lineB: smps.bends,
      dryer: smps.dryer ? smps.dryer.params : null, impactor: smps.imp ? { d50: +smps.imp.params.d50_nm, s: +smps.imp.params.steepness, nz: +smps.imp.params.nozzle_mm || null } : null,
      kmax: smps.neu ? +smps.neu.params.charges : null, dma: smps.dma.params, cpc: smps.cpc.params, tpl: smps.vol ? +smps.vol.toFixed(2) : null });
    else Object.assign(values, { dryer: (apsPath || opsPaths[0] || anyPath).nodes.find((n) => n.type === "dryer") ? (apsPath || opsPaths[0] || anyPath).nodes.find((n) => n.type === "dryer").params : null, dma: null, cpc: null });
    return { ok: true, sourceId: src.id, path, apsPath, opsPaths, cpcPath, anyPath, edgeQ, flow: fp, notes, values };
  }

  // ------------------------------------------------------------ rendering
  const svg = $("dg-svg");
  const el = (tag, attrs, parent) => { const e = document.createElementNS(NS, tag); Object.entries(attrs || {}).forEach(([k, v]) => e.setAttribute(k, v)); if (parent) parent.appendChild(e); return e; };
  const edgeLabel = (e) => [e.length_m ? fmtQty(e.length_m, "len") : "", e.id_mm ? `⌀${fmtQty(e.id_mm, "dia")}` : "", +e.bends ? `${+e.bends} bend${+e.bends > 1 ? "s" : ""}` : "", e.flow_lpm ? fmtQty(e.flow_lpm, "flow") : ""].filter(Boolean).join(" · ");
  // every tube leaves a block's output circle (right edge) and enters the next block's input circle (left edge);
  // when the next block is behind or level with it, the curve swings out and around
  function curve(a, b) {
    const x1 = a.x + NW / 2 + 6, y1 = a.y, x2 = b.x - NW / 2 - 7, y2 = b.y;
    const k = Math.max(40, Math.abs(x2 - x1) / 2, x2 < x1 ? Math.min(160, Math.abs(y2 - y1) / 2 + 40) : 0);
    const d = `M${x1},${y1} C${x1 + k},${y1} ${x2 - k},${y2} ${x2},${y2}`;
    // label near the middle of the curve (cubic at t = 0.5)
    return { d, mx: 0.125 * x1 + 0.375 * (x1 + k) + 0.375 * (x2 - k) + 0.125 * x2, my: (y1 + y2) / 2 };
  }

  // in the compact view the drawing is fitted to the blocks; the detailed view keeps the full canvas
  function fitView() {
    if (!document.body.classList.contains("compact")) { svg.style.width = svg.style.height = ""; svg.setAttribute("viewBox", "0 0 960 420"); return; }
    if (drag && drag.kind === "move") return;
    const ns = st.graph.nodes; if (!ns.length) { svg.setAttribute("viewBox", "0 0 960 420"); return; }
    let x0 = Math.min(...ns.map((n) => n.x)) - NW / 2 - 24, y0 = Math.min(...ns.map((n) => n.y)) - NH / 2 - 26, x1 = Math.max(...ns.map((n) => n.x)) + NW / 2 + 30, y1 = Math.max(...ns.map((n) => n.y)) + NH / 2 + 22;
    // never magnify the blocks past ~1.5× the page's text size: a small setup stays centred instead of ballooning
    // and never shrink them below ~0.75× it: a big setup scrolls inside the canvas instead of turning unreadable
    const t = window.streamTextScale ? window.streamTextScale() : 1, k = t * 1.5, box = svg.parentElement.getBoundingClientRect();
    const r = { width: box.width - 2, height: box.height - 2 };
    const minW = Math.max(520, r.width > 50 ? r.width / k : 0), minH = Math.max(200, r.height > 50 ? r.height / k : 0);
    if (x1 - x0 < minW) { const c = (x0 + x1) / 2; x0 = c - minW / 2; x1 = c + minW / 2; } if (y1 - y0 < minH) { const c = (y0 + y1) / 2; y0 = c - minH / 2; y1 = c + minH / 2; }
    const sc = Math.min(r.width / (x1 - x0), r.height / (y1 - y0)), lo = 0.75 * t;
    if (r.width > 50 && r.height > 50 && sc < lo) { svg.style.width = Math.round((x1 - x0) * lo) + "px"; svg.style.height = Math.round((y1 - y0) * lo) + "px"; }
    else { svg.style.width = ""; svg.style.height = ""; }
    svg.setAttribute("viewBox", `${Math.round(x0)} ${Math.round(y0)} ${Math.round(x1 - x0)} ${Math.round(y1 - y0)}`);
  }
  window.addEventListener("stream:layout", () => { if (st.graph) render(); });
  function render() {
    const g = st.graph; svg.innerHTML = ""; fitView();
    const defs = el("defs", {}, svg);
    const mkr = el("marker", { id: "dg-arrow", viewBox: "0 0 10 10", refX: "9", refY: "5", markerWidth: "8", markerHeight: "8", markerUnits: "userSpaceOnUse", orient: "auto-start-reverse" }, defs);
    el("path", { d: "M0,0 L10,5 L0,10 z", fill: "var(--ink-3)" }, mkr);
    const mkr2 = el("marker", { id: "dg-arrow2", viewBox: "0 0 10 10", refX: "9", refY: "5", markerWidth: "8", markerHeight: "8", markerUnits: "userSpaceOnUse", orient: "auto-start-reverse" }, defs);
    el("path", { d: "M0,0 L10,5 L0,10 z", fill: "var(--accent)" }, mkr2);
    if (st.image && $("dg-trace").checked) el("image", { href: st.image, x: 0, y: 0, width: VW, height: VH, preserveAspectRatio: "xMidYMid meet", opacity: "0.28" }, svg);
    const pl = plan(g);
    const opsN = pl.ok ? pl.opsPaths.flatMap((op) => op.nodes) : [], opsE = pl.ok ? pl.opsPaths.flatMap((op) => op.edges) : [];
    const trains = pl.ok ? [pl.path, pl.apsPath, pl.cpcPath, pl.anyPath].filter(Boolean) : [];
    const pathNodes = trains.flatMap((t) => t.nodes).concat(opsN), pathEdges = trains.flatMap((t) => t.edges).concat(opsE);
    const onPath = new Set(pathNodes.map((n) => n.id)), onEdge = new Set(pathEdges.map((e) => e.id));
    const warnE = new Set(pl.ok ? pl.flow.issues.flatMap((i) => i.edges) : []), warnN = new Set(pl.ok ? pl.flow.issues.map((i) => i.node) : []);
    const byId = new Map(g.nodes.map((n) => [n.id, n]));
    const eg = el("g", {}, svg);
    g.edges.forEach((e) => {
      const a = byId.get(e.from), b = byId.get(e.to); if (!a || !b) return;
      const c = curve(a, b);
      const cls = "edge" + (onEdge.has(e.id) ? " onpath" : "") + (warnE.has(e.id) ? " flowwarn" : "") + (conductive(e.material) ? "" : " nonconductive") + (st.sel && st.sel.kind === "edge" && st.sel.id === e.id ? " sel" : "");
      el("path", { d: c.d, class: cls, "marker-end": onEdge.has(e.id) ? "url(#dg-arrow2)" : "url(#dg-arrow)" }, eg);
      const hit = el("path", { d: c.d, class: "edgehit", "data-edge": e.id, tabindex: "0", role: "button", "aria-label": `Connection ${a.label} to ${b.label}` }, eg);
      hit.addEventListener("click", () => select({ kind: "edge", id: e.id }));
      hit.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); select({ kind: "edge", id: e.id }); } });
      let lab = edgeLabel(e); if (!e.flow_lpm && pl.ok && pl.edgeQ.get(e.id)) lab = (lab ? lab + " · " : "") + `≈${fmtQty(pl.edgeQ.get(e.id), "flow")}`; if (lab) { const t = el("text", { x: c.mx, y: c.my - 6, "text-anchor": "middle", class: "elabel" }, eg); t.textContent = lab; }
    });
    g.nodes.forEach((n) => {
      const T = TYPES[n.type] || TYPES.other;
      const cls = "node" + (onPath.has(n.id) ? " onpath" : "") + (warnN.has(n.id) ? " flowwarn" : "") + (st.drawTube && st.drawTube.from === n.id ? " tubefrom" : "") + (T.sim === "no" ? " unsim" : "") + (st.sel && st.sel.kind === "node" && st.sel.id === n.id ? " sel" : "");
      const grp = el("g", { class: cls, transform: `translate(${n.x - NW / 2},${n.y - NH / 2})`, "data-node": n.id, tabindex: "0", role: "button", "aria-label": `${n.label}, ${T.label}` }, svg);
      el("rect", { class: "box", width: NW, height: NH, rx: 5 }, grp);
      const t1 = el("text", { class: "t1", x: 10, y: 19 }, grp); t1.textContent = n.label.length > 19 ? n.label.slice(0, 18) + "…" : n.label;
      const t2 = el("text", { class: "t2", x: 10, y: 35 }, grp); t2.textContent = (T.label.toUpperCase() + (T.sim === "no" ? " · NOT SIMULATED" : T.sim === "pass" ? " · PASS-THROUGH" : "")).slice(0, 26);
      if (n.type !== "source") el("circle", { class: "port in", cx: 0, cy: NH / 2, r: 6, "data-port-in": n.id }, grp);
      // instruments and sensors take air in and give none out (their exhaust isn't part of the setup), so they get
      // no outlet circle, unless a tube already leaves one (e.g. to an external pump)
      if (!NO_OUT.includes(n.type) || g.edges.some((e) => e.from === n.id)) el("circle", { class: "port", cx: NW, cy: NH / 2, r: 6, "data-port": n.id }, grp);
      grp.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); select({ kind: "node", id: n.id }); } });
    });
    renderPath(pl);
    saveLast();
  }
  function renderPath(pl) {
    const box = $("dg-path");
    if (!pl.ok) {
      box.innerHTML = pl.notes.map((t, i) => `<span class="warn">${esc(t)}${pl.back && pl.back[i] ? ` <button type="button" class="small" data-flip="${pl.back[i].id}">Reverse this tube</button>` : ""}</span>`).join("");
      $("dg-summary").innerHTML = ""; $("dg-apply").disabled = true; return;
    }
    const flowBad = pl.flow.issues.length > 0 && !st.ignoreFlow;
    $("dg-apply").disabled = flowBad;
    const pathLine = (label, p) => `<span>${label}: ${p.nodes.map((n) => esc(n.label)).join(" → ")}</span>`;
    box.innerHTML = (pl.path ? pathLine("SMPS path", pl.path) : "") + (pl.apsPath ? pathLine("APS path", pl.apsPath) : "") + pl.opsPaths.map((op) => pathLine("Optical path", op)).join("") + (pl.cpcPath ? pathLine("CPC path", pl.cpcPath) : "")
      + pl.flow.issues.map((i) => `<span class="warn flow">Flow: ${esc(i.text)}</span>`).join("")
      + (pl.flow.issues.length ? (st.ignoreFlow ? `<span class="warn flow">Running anyway: the simulation assumes each block gets the flow it needs.</span>` : `<span class="warn flow">Fix the flows to run this setup, or <button type="button" class="small" id="dg-flowignore">run anyway</button> (the simulation then assumes each block gets the flow it needs).</span>`) : "") + pl.flow.info.map((i) => `<span>Flow: ${esc(i.text)}</span>`).join("")
      + pl.notes.map((t) => `<span class="warn">${esc(t)}</span>`).join("");
    const v = pl.values;
    const B = v.branches;
    $("dg-summary").innerHTML = (B.smps ? `SMPS: ${B.smps.segments.length} tube segment${B.smps.segments.length === 1 ? "" : "s"} (equivalent ${fmtQty(v.lineL, "len")}, ⌀${fmtQty(v.lineD, "dia")}, ${v.lineB} bends) · RH at DMA ${Math.round(B.smps.rh * 100)}% · dilution ×${v.dil} · ${v.impactor ? `impactor d50 ${v.impactor.d50} nm` : "no impactor"} · DMA ${esc(v.dma.column)} ${fmtQty(v.dma.sheath_lpm, "flow")}/${fmtQty(v.dma.aerosol_lpm, "flow")}, ${v.dma.scan_s} s scan · CPC d50 ${v.cpc.d50_nm} nm${v.tpl != null ? ` · plumbing delay ${v.tpl} s from tube volume` : ""}` : "No DMA–CPC train: Results show the other instruments only.") +
      (B.aps ? `<br>APS: ${B.aps.segments.length} tube segment${B.aps.segments.length === 1 ? "" : "s"} · RH ${Math.round(B.aps.rh * 100)}% · ${fmtQty(v.aps.flow_lpm, "flow")} sample, ${v.aps.sample_s} s samples` : "")
      + (B.ops.length ? `<br>Optical: ${B.ops.map((o) => `${esc(o.label)}, ${o.segments.length} tube segment${o.segments.length === 1 ? "" : "s"}`).join("; ")}` : "");
  }

  // ------------------------------------------------------------ interaction: drag, connect, select
  function svgPt(ev) { const p = svg.createSVGPoint(); p.x = ev.clientX; p.y = ev.clientY; return p.matrixTransform(svg.getScreenCTM().inverse()); }
  function nodeAt(pt) { return st.graph.nodes.find((n) => Math.abs(pt.x - n.x) <= NW / 2 && Math.abs(pt.y - n.y) <= NH / 2); }
  let drag = null;
  svg.addEventListener("pointerdown", (ev) => {
    const port = ev.target.closest("[data-port]"), portIn = ev.target.closest("[data-port-in]"), node = ev.target.closest("[data-node]");
    if (port || portIn) { ev.preventDefault(); const id = port ? port.dataset.port : portIn.dataset.portIn, n = st.graph.nodes.find((x) => x.id === id);
      drag = { kind: "link", from: n, into: !!portIn, line: el("path", { class: "drag-line" }, svg) }; try { svg.setPointerCapture(ev.pointerId); } catch (e) { /* pointer already gone */ } return; }
    if (node) { ev.preventDefault(); const n = st.graph.nodes.find((x) => x.id === node.dataset.node); const pt = svgPt(ev);
      drag = { kind: "move", n, dx: pt.x - n.x, dy: pt.y - n.y, moved: false, x0: ev.clientX, y0: ev.clientY, nx0: n.x, ny0: n.y }; try { svg.setPointerCapture(ev.pointerId); } catch (e) { /* pointer already gone */ } }
  });
  svg.addEventListener("pointermove", (ev) => {
    if (!drag) return; const pt = svgPt(ev);
    if (drag.kind === "move") {
      // a click is not a drag: moving less than 5 screen pixels keeps the block where it was and selects it
      if (!drag.moved && Math.hypot(ev.clientX - drag.x0, ev.clientY - drag.y0) < 5) return;
      drag.moved = true;
      drag.n.x = Math.min(Math.max(pt.x - drag.dx, NW / 2), VW - NW / 2); drag.n.y = Math.min(Math.max(pt.y - drag.dy, NH / 2), VH - NH / 2); render();
    } else { const a = drag.from, ax = drag.into ? a.x - NW / 2 : a.x + NW / 2; drag.line.setAttribute("d", `M${ax},${a.y} L${pt.x},${pt.y}`); }
  });
  let lastUp = 0;
  svg.addEventListener("pointerup", (ev) => {
    if (!drag) return; const d = drag; drag = null; lastUp = Date.now();
    try { svg.releasePointerCapture(ev.pointerId); } catch (e) { /* not captured */ }
    if (d.kind === "move") { if (!d.moved) { if (st.drawTube) tubeClick(d.n); else select({ kind: "node", id: d.n.id }); } else changed(false); return; }
    const target = nodeAt(svgPt(ev)); d.line.remove();
    if (target && target.id !== d.from.id) { if (d.into) connect(target.id, d.from.id); else connect(d.from.id, target.id); } else render();
  });
  // a click on empty canvas clears the selection. Safari sends the click that ends a block press to the canvas
  // (it held the pointer capture), so a click right after a press, or one over a block, is not an empty-canvas click.
  svg.addEventListener("click", (ev) => {
    if (ev.target !== svg || Date.now() - lastUp < 350 || nodeAt(svgPt(ev))) return;
    st.sel = null; render(); inspect(); scheduleProbe();
  });
  // "Draw tubing": click the block a tube starts from, then the block it goes to
  function setTubeMode(on) {
    st.drawTube = on ? { from: null } : null;
    $("dg-tube").setAttribute("aria-pressed", String(!!on)); svg.classList.toggle("drawing", !!on);
    $("dg-applymsg").textContent = on ? "Draw tubing: click the block the tube starts from, then the block it goes to. Press Esc or the button again to stop." : ""; $("dg-applymsg").className = "formmsg";
    render();
  }
  function tubeClick(n) {
    if (!st.drawTube.from) { st.drawTube.from = n.id; $("dg-applymsg").textContent = `From ${n.label}: now click the block the tube goes to.`; render(); return; }
    if (st.drawTube.from === n.id) { st.drawTube.from = null; render(); return; }
    const from = st.drawTube.from; setTubeMode(false); connect(from, n.id);
  }
  $("dg-tube").addEventListener("click", () => setTubeMode(!st.drawTube));
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && st.drawTube) setTubeMode(false); });
  // Delete or Backspace removes the selected block or tube (not while typing in a field or with a window open);
  // Undo, or Ctrl/Cmd+Z, brings it back.
  let delUndo = null;
  const typing = (el) => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
  document.addEventListener("keydown", (ev) => {
    const onWorkspace = !document.body.dataset.curPage || document.body.dataset.curPage === "workspace";
    if (!onWorkspace || typing(ev.target) || document.querySelector("dialog[open]") || document.querySelector(".tour-pop")) return;
    if ((ev.key === "z" || ev.key === "Z") && (ev.metaKey || ev.ctrlKey) && !ev.shiftKey && delUndo) { ev.preventDefault(); undoDelete(); return; }
    if ((ev.key !== "Delete" && ev.key !== "Backspace") || !st.sel || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    const btn = $(st.sel.kind === "node" ? "dgi-del" : "dge-del"); if (!btn) return;
    ev.preventDefault();
    const g = st.graph, it = st.sel.kind === "node" ? g.nodes.find((x) => x.id === st.sel.id) : null;
    delUndo = { nodes: g.nodes.slice(), edges: g.edges.slice() };   // the same block objects, so attached data come back too
    btn.click();
    const m = $("dg-applymsg");
    m.className = "formmsg";
    m.innerHTML = `${it ? `Deleted ${esc(it.label)}` : "Deleted the tube"}. <button type="button" class="small" id="dg-undo">Undo</button> <span class="delta">(Ctrl/⌘+Z)</span>`;
    $("dg-undo").addEventListener("click", undoDelete);
  });
  function undoDelete() {
    if (!delUndo) return;
    st.graph.nodes = delUndo.nodes; st.graph.edges = delUndo.edges; delUndo = null; st.sel = null;
    changed(true); $("dg-applymsg").textContent = "Restored. Run simulation to update the results.";
  }
  // unit choices
  [["len", "dg-u-len"], ["dia", "dg-u-dia"], ["flow", "dg-u-flow"]].forEach(([q, id]) => {
    $(id).innerHTML = Object.keys(UNITS[q]).map((u) => `<option value="${u}" ${u === U[q] ? "selected" : ""}>${u}</option>`).join("");
    $(id).addEventListener("change", () => { U[q] = $(id).value; try { localStorage.setItem(UNIT_KEY, JSON.stringify(U)); } catch (e) {} render(); inspect(); });
  });
  // a tube drawn backwards (into the source, or out of an instrument that only takes air in) is turned round
  const ENDS = ["aps", "ops", "opc", "cpc", "sensor", "electrometer", "filter", "pump"];
  function connect(a, b) {
    const A = st.graph.nodes.find((n) => n.id === a), Bn = st.graph.nodes.find((n) => n.id === b);
    let flipped = false;
    if (A && Bn && (Bn.type === "source" || (ENDS.includes(A.type) && !ENDS.includes(Bn.type))) && A.type !== "source") { [a, b] = [b, a]; flipped = true; }
    if (st.graph.edges.some((e) => e.from === a && e.to === b)) { render(); return; }
    const e = { id: nid(), from: a, to: b, length_m: null, id_mm: null, bends: null, flow_lpm: null, material: null };
    st.graph.edges.push(e); st.sel = { kind: "edge", id: e.id }; changed(true);
    if (flipped) { $("dg-applymsg").textContent = `Tubes run in the flow direction, so this one goes from ${Bn.label} to ${A.label}.`; $("dg-applymsg").className = "formmsg"; }
  }
  // tubes that point the wrong way: into a source, or out of an instrument into something that isn't one
  function backwardEdges(g) {
    const byId = new Map(g.nodes.map((n) => [n.id, n]));
    return g.edges.filter((e) => { const f = byId.get(e.from), t = byId.get(e.to); return f && t && (t.type === "source" || (ENDS.includes(f.type) && !ENDS.includes(t.type) && f.type !== "source")); });
  }
  document.addEventListener("click", (ev) => {
    const b = ev.target && ev.target.closest && ev.target.closest("[data-flip]"); if (!b) return;
    const e = st.graph.edges.find((x) => x.id === b.dataset.flip); if (!e) return;
    [e.from, e.to] = [e.to, e.from]; changed(true);
  });
  document.addEventListener("click", (ev) => { if (ev.target && ev.target.id === "dg-flowignore") { st.ignoreFlow = true; render(); $("dg-applymsg").textContent = "Flow problems ignored for this diagram. Run simulation to use it or Run simulation."; } });
  // a second click on the same block within half a second opens Look inside (a real dblclick can be lost because
  // the first click redraws the block)
  let lastSel = { id: null, t: 0 };
  function select(s) {
    const now = Date.now(), again = s && s.kind === "node" && lastSel.id === s.id && now - lastSel.t < 450;
    lastSel = { id: s && s.kind === "node" ? s.id : null, t: now };
    st.sel = s; render(); inspect(); scheduleProbe();
    if (again) openBlock();
  }
  function changed(reinspect) { st.dirty = true; st.ignoreFlow = false; $("dg-applymsg").textContent = "Diagram changed. Run simulation to update the results."; $("dg-applymsg").className = "formmsg"; if (st.source && !/edited/.test(st.source)) setSource(st.source + " · edited"); render(); if (reinspect) inspect(); scheduleProbe(); }

  // ------------------------------------------------------------ external mixture: particle types on the source block
  const MIX_PROPS = [["rho", "Density", "kg/m³"], ["n_re", "Refractive index n", ""], ["n_im", "Absorption k", ""], ["chi", "Shape factor χ", ""], ["kappa", "Hygroscopicity κ", ""]];
  const MIX_MODES = [1, 2, 3].flatMap((i) => [[`m${i}N`, `Mode ${i} number`, "cm⁻³"], [`m${i}G`, `Mode ${i} GMD`, "nm"], [`m${i}S`, `Mode ${i} σg`, ""]]);
  // the source's own values (or those in use) as the first type when a mixture is started
  function sourceAsType(n) {
    const t = { name: n.params.model ? (findModel("source", n.params.model) || {}).model || n.label : "Type 1" };
    MIX_MODES.concat(MIX_PROPS).forEach(([k]) => { const v = n.params[k] != null && n.params[k] !== "" ? n.params[k] : SRC_FIELDS[k] && $(SRC_FIELDS[k]) ? $(SRC_FIELDS[k]).value : ""; t[k] = v === "" || v == null ? null : +v; });
    return t;
  }
  function mixHtml(n) {
    const mix = Array.isArray(n.params.mix) ? n.params.mix : [];
    const presets = modelsFor("source").filter((m) => m.modes || m.m1N != null);
    const num = (i, k, v) => `<input type="number" step="any" data-mx="${i}:${k}" value="${v == null ? "" : esc(v)}" aria-label="${k}">`;
    const cards = mix.map((t, i) => `<div class="mixcard"><div class="mixhead"><input type="text" data-mx="${i}:name" value="${esc(t.name || "")}" aria-label="Type name">
        <select data-mxpre="${i}" aria-label="Fill from a source preset"><option value="">Fill from a preset…</option>${presets.map((m) => `<option value="${esc(m.id)}">${esc(m.maker ? m.maker + " " + m.model : m.model)}</option>`).join("")}</select>
        <button type="button" class="small" data-mxrm="${i}">Remove</button></div>
      <table class="mixtbl"><tr><th></th><th>N <small>cm⁻³</small></th><th>GMD <small>nm</small></th><th>σg</th></tr>
        ${[1, 2, 3].map((k) => `<tr><th>Mode ${k}</th><td>${num(i, `m${k}N`, t[`m${k}N`])}</td><td>${num(i, `m${k}G`, t[`m${k}G`])}</td><td>${num(i, `m${k}S`, t[`m${k}S`])}</td></tr>`).join("")}</table>
      <div class="mixprops">${MIX_PROPS.map(([k, l, u]) => `<label>${l}${u ? ` <small>${u}</small>` : ""}${num(i, k, t[k])}</label>`).join("")}</div></div>`).join("");
    return `<details class="dg-mix" ${mix.length ? "open" : ""}><summary>Particle types (external mixture)${mix.length ? ` · ${mix.length}` : ""}</summary>
      <p class="delta">${mix.length ? "The aerosol is the sum of these types, each with its own sizes and properties; the size modes above are not used. The properties above are the single effective set that inversion A assumes, as instrument software does; inversion B knows the mixture. A blank property takes the effective value." : "When particles differ in composition or shape (an external mixture), give each type its own size distribution and properties. The first type starts as the aerosol above."}</p>
      ${cards}<div class="runbar"><button type="button" class="small" id="dgi-mixadd">Add a particle type</button>${mix.length ? `<button type="button" class="small" id="dgi-mixclear">Back to one type</button>` : ""}</div></details>`;
  }
  function wireMix(n) {
    const box = $("dg-inspector");
    box.querySelectorAll("[data-mx]").forEach((inp) => inp.addEventListener("input", () => {
      const [i, k] = inp.dataset.mx.split(":"), t = n.params.mix[+i]; if (!t) return;
      t[k] = k === "name" ? inp.value : inp.value === "" ? null : +inp.value; changed(false);
    }));
    box.querySelectorAll("[data-mxpre]").forEach((sel) => sel.addEventListener("change", () => {
      const m = findModel("source", sel.value), t = n.params.mix[+sel.dataset.mxpre]; if (!m || !t) return;
      const v = modelValues("source", m); MIX_MODES.concat(MIX_PROPS).forEach(([k]) => { t[k] = v[k] != null && v[k] !== "" ? +v[k] : null; });
      if (!t.name || /^Type \d+$/.test(t.name)) t.name = m.model; changed(true);
    }));
    box.querySelectorAll("[data-mxrm]").forEach((b) => b.addEventListener("click", () => { n.params.mix.splice(+b.dataset.mxrm, 1); if (!n.params.mix.length) delete n.params.mix; changed(true); }));
    if ($("dgi-mixadd")) $("dgi-mixadd").addEventListener("click", () => {
      if (!Array.isArray(n.params.mix) || !n.params.mix.length) n.params.mix = [sourceAsType(n)];
      n.params.mix.push({ name: `Type ${n.params.mix.length + 1}`, m1N: null, m1G: null, m1S: null }); changed(true);
    });
    if ($("dgi-mixclear")) $("dgi-mixclear").addEventListener("click", () => { delete n.params.mix; changed(true); });
  }
  // the source's types as the engine wants them (modes in m); null for a single type
  function mixOf(srcN) {
    const raw = srcN && Array.isArray(srcN.params.mix) ? srcN.params.mix : [];
    const out = raw.map((t) => { const o = { name: t.name || "type", modes: [1, 2, 3].filter((i) => +t[`m${i}N`] > 0 && +t[`m${i}G`] > 0 && +t[`m${i}S`] > 1).map((i) => [+t[`m${i}N`], +t[`m${i}G`] * 1e-9, +t[`m${i}S`]]) };
      MIX_PROPS.forEach(([k]) => { if (t[k] != null && t[k] !== "" && isFinite(+t[k])) o[k] = +t[k]; }); return o; }).filter((t) => t.modes.length);
    return out.length ? out : null;
  }

  // ------------------------------------------------------------ inspector
  // source-block fields and the simulation fields they fill on Apply (a blank field shows the value in use)
  const SRC_FIELDS = { m1N: "m1N", m1G: "m1G", m1S: "m1S", m2N: "m2N", m2G: "m2G", m2S: "m2S", m3N: "m3N", m3G: "m3G", m3S: "m3S", rho: "rho", n_re: "nre", n_im: "nim", chi: "chi", kappa: "kappa" };
  function fieldHtml(p, v, idp) {
    if (p.kind === "column") return `<div class="fld"><label for="${idp}">${p.label}</label><select id="${idp}" data-p="${p.key}"><option value="long" ${v === "long" ? "selected" : ""}>Long</option><option value="nano" ${v === "nano" ? "selected" : ""}>Nano</option></select></div>`;
    if (p.kind === "text") return `<div class="fld"><label for="${idp}">${p.label}</label><input type="text" id="${idp}" data-p="${p.key}" value="${esc(v)}"></div>`;
    if (p.kind === "response") {
      const n = st.sel && st.graph.nodes.find((x) => x.id === st.sel.id), cr = n && n.params.model && CAT && CAT.community && CAT.community.responses[n.params.model];
      return `<div class="fld"><label for="${idp}">${p.label}</label><select id="${idp}" data-p="${p.key}"><option value="catalog" ${v !== "community" ? "selected" : ""}>Catalog</option>${cr ? `<option value="community" ${v === "community" ? "selected" : ""}>Community-corrected (${cr.datasets} datasets, ${cr.contributors} groups)</option>` : `<option value="catalog" disabled>Community-corrected: none yet for this model</option>`}</select></div>`;
    }
    if (p.kind === "model") return `<div class="fld"><label for="${idp}">${p.label}</label><select id="${idp}" data-p="${p.key}">${modelOptions(p.mtype || "cpc", v)}</select></div>`;
    if (p.kind === "exhaust") return `<div class="fld"><label for="${idp}">${p.label}</label><select id="${idp}" data-p="${p.key}"><option value="yes" ${v !== "no" ? "selected" : ""}>Yes: extra flow leaves here</option><option value="no" ${v === "no" ? "selected" : ""}>No: all flow goes to the outlets</option></select></div>`;
    const q = qtyOf(p.unit, p.key), unit = q ? U[q] : p.unit;
    const inUse = SRC_FIELDS[p.key] && $(SRC_FIELDS[p.key]) ? $(SRC_FIELDS[p.key]).value : "";
    const ph = p.def != null ? "" : p.key === "flow_lpm" ? "what is drawn" : inUse !== "" ? esc(toDisp(inUse, q)) : "";
    return `<div class="fld"><label for="${idp}">${p.label}${unit ? ` <small>${unit}</small>` : ""}</label><input type="number" step="any" id="${idp}" data-p="${p.key}" value="${v == null ? "" : esc(toDisp(v, q))}"${ph ? ` placeholder="${ph}"` : ""}></div>`;
  }
  function wireModelButtons(n) {
    const save = $("dgi-savemodel"), dl = $("dgi-dlmodel"), rm = $("dgi-rmmodel");
    if (save) save.addEventListener("click", () => {
      const name = (window.prompt(n.type === "source" ? "Name for this source (for example, generator and material):" : "Name for this model (for example, maker and model):", n.label) || "").trim(); if (!name) return;
      const src = (window.prompt("Where do these values come from? Calibration certificate, paper or URL (optional):", "") || "").trim();
      const vals = {}; VALUE_KEYS[n.type].forEach((k) => { const v = n.params[k]; vals[k] = typeof v === "string" && v.trim() !== "" && isFinite(+v) && k !== "angles" && k !== "wl_nm" ? +v : v; });
      const m = Object.assign({ id: "my-" + name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") + "-" + Date.now().toString(36).slice(-4), type: n.type, user: true, maker: "", model: name, status: "current" },
        vals, { notes: "Saved from the STREAM diagram editor.", sources: src ? [{ t: src, u: /^https?:\/\//.test(src) ? src : "" }] : [] });
      const list = userModels(); list.push(m);
      if (!saveUserModels(list)) { window.alert("This browser would not save the model. Its values stay on this block."); return; }
      n.params.model = m.id; changed(true);
    });
    if (dl) dl.addEventListener("click", () => {
      const m = findModel(n.type, n.params.model); if (!m) return;
      const text = `// STREAM ${n.type} entry. To share it, add it to the ${n.type === "cpc" ? "CPC" : n.type === "ops" ? "OPS" : "SOURCES"} list in src/instruments.js (fill in maker and sources) and open a pull request.\n// Anyone can also load this file with "Upload a ${n.type === "source" ? "source" : "model"} file" in the diagram.\n` + entryText(Object.assign({ type: n.type }, m)) + "\n";
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" })); a.download = `stream-${n.type}-${m.id}.txt`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    });
    if (rm) rm.addEventListener("click", () => { saveUserModels(userModels().filter((x) => x.id !== n.params.model)); n.params.model = ""; changed(true); });
    const up = $("dgi-upmodel");
    if (up) up.addEventListener("change", async (ev) => {
      const f = ev.target.files[0]; ev.target.value = ""; if (!f) return;
      const say = (t, bad) => { const el = $("dgi-modelmsg"); if (el) { el.textContent = t; el.className = "formmsg " + (bad ? "err" : "ok"); } };
      try {
        if (f.size > 200000) throw new Error("That file is too large for a catalog entry.");
        const raw = (await f.text()).split(/\r?\n/).filter((l) => !/^\s*\/\//.test(l)).join("\n").trim().replace(/,\s*$/, "");
        let e; try { e = JSON.parse(raw); } catch (err) { throw new Error("Couldn't read that file. Upload an entry downloaded from STREAM (Download catalog entry)."); }
        if (!e || typeof e !== "object" || Array.isArray(e)) throw new Error("The file doesn't hold a single entry.");
        if (e.type && e.type !== n.type) throw new Error(`That entry is for a ${e.type}, not this block.`);
        const vals = n.type === "source" && Array.isArray(e.modes) && CAT ? CAT.sourceParams(e) : e;
        const keys = VALUE_KEYS[n.type].filter((k) => vals[k] != null);
        if (!keys.length) throw new Error("The entry has none of the values this block uses.");
        const name = String(e.model || e.name || f.name.replace(/\.[^.]+$/, "")).slice(0, 80);
        const m = { id: "my-" + name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) + "-" + Date.now().toString(36).slice(-4), type: n.type, user: true, maker: String(e.maker || "").slice(0, 40), model: name, status: "current",
          notes: String(e.notes || "Uploaded to the STREAM diagram editor.").slice(0, 400), sources: Array.isArray(e.sources) ? e.sources.slice(0, 5).filter((s) => s && typeof s.t === "string").map((s) => ({ t: s.t.slice(0, 200), u: /^https?:\/\//.test(s.u || "") ? s.u : "" })) : [], assumed: Array.isArray(e.assumed) ? e.assumed.filter((a) => typeof a === "string").slice(0, 20) : [] };
        keys.forEach((k) => { const v = vals[k]; m[k] = typeof v === "number" || (typeof v === "string" && (k === "angles" || k === "wl_nm")) ? v : +v; });
        const list = userModels(); list.push(m);
        if (!saveUserModels(list)) throw new Error("This browser would not save it.");
        n.params.model = m.id; Object.assign(n.params, modelValues(n.type, m)); changed(true);
      } catch (err) { say(err.message, true); }
    });
  }
  // inlet and outlet flow of a block: default shown as the placeholder, a typed value overrides it
  function flowFields(n) {
    const pl0 = plan(st.graph), fp = pl0.ok ? pl0.flow : flowPlan(st.graph), fl = n.flow || {};
    const hasIn = n.type !== "source", hasOut = !SINKS.includes(n.type) || st.graph.edges.some((e) => e.from === n.id);
    const show = (v) => (v == null ? "" : Array.isArray(v) ? v.map((x) => toDisp(x, "flow")).join(" or ") : toDisp(v, "flow"));
    const dIn = defaultIn(n), sIn = hasIn ? fp.supplyIn(n) : null, sOut = fp.supplyOut(n);
    const inPh = dIn != null ? `${show(dIn)}` : "what arrives", outPh = n.type === "source" ? (n.params.flow_lpm ? `${show(n.params.flow_lpm)} (output flow)` : "gives what is drawn")
      : FIXED.includes(n.type) ? `${show(dIn)} (aerosol flow)` : n.type === "diluter" ? "inlet × dilution factor" : "passes on what arrives";
    const row = (k, label, ph) => `<div class="fld"><label for="dgi-flow-${k}">${label} <small>${U.flow}</small></label><input type="number" step="any" min="0" id="dgi-flow-${k}" data-flow="${k}" value="${fl[k] == null ? "" : esc(toDisp(fl[k], "flow"))}" placeholder="${esc(ph)}"></div>`;
    const iss = pl0.ok ? pl0.flow.issues.filter((i) => i.node === n.id) : [];
    return `<div class="dgi-flows"><h4>Flows</h4>${hasIn ? row("in", "Inlet draws", inPh) : ""}${hasOut && n.type !== "source" ? row("out", "Outlet gives", outPh) : ""}
      <p class="delta">${[hasIn && dIn != null && fl.in == null ? `Default inlet ${show(dIn)} ${U.flow}` : "", hasIn && sIn != null ? `Arriving: ${fmtQty(sIn, "flow")}` : hasIn ? "Arriving: set by what the block draws" : "", hasOut && sOut != null ? `Leaving: ${fmtQty(sOut, "flow")}` : ""].filter(Boolean).join(" · ")}</p>
      ${iss.map((i) => `<p class="formmsg err">${esc(i.text)}</p>`).join("")}</div>`;
  }
  let openBlock = function () {
    if (!st.sel) return;
    const g = st.graph, it = st.sel.kind === "node" ? g.nodes.find((x) => x.id === st.sel.id) : null;
    const e = st.sel.kind !== "node" ? g.edges[st.sel.i] || g.edges.find((x) => x.id === st.sel.id) : null;
    $("blockDlgH").textContent = it ? `Inside: ${it.label}` : "Inside this tube";
    const d = $("blockDlg"); if (!d.open) { if (d.showModal) d.showModal(); else d.setAttribute("open", ""); }
    window.streamTrack && window.streamTrack("look-inside");
  };
  $("blockDlgClose").addEventListener("click", () => $("blockDlg").close());
  $("dg-svg").addEventListener("dblclick", (ev) => { if (st.sel && st.sel.kind === "node" && !$("blockDlg").open) setTimeout(openBlock, 0); });
  function inspect() {
    inspectFields();
    const box = $("dg-inspector");
    if (st.sel && box && !box.querySelector(".dg-look")) {
      const b = document.createElement("button"); b.type = "button"; b.className = "small dg-look";
      b.textContent = "Look inside this block"; b.title = "The aerosol at this point, the transfer function, and measured data you attach here. Double-click a block to open this too.";
      b.addEventListener("click", openBlock); box.prepend(b);
    }
    if (st.sel && box) {
      // in and out of the selected block or tube: forward with its model, and back-calculated from the instruments
      const io = document.createElement("details"); io.className = "dg-io"; io.id = "dgi-io"; io.open = st.ioOpen !== false;
      io.innerHTML = `<summary>In and out <span class="delta">forward and back-calculated</span></summary><div id="dgi-iobody"><p class="delta">Working it out…</p></div>`;
      io.addEventListener("toggle", () => { st.ioOpen = io.open; if (io.open) renderIO(); });
      const head = box.querySelector(".sec-head"); if (head) head.after(io); else box.prepend(io);
      ioTimer && clearTimeout(ioTimer); ioTimer = setTimeout(renderIO, 20);
    }
  }
  let ioTimer = null;
  function inspectFields() {
    const box = $("dg-inspector"), g = st.graph;
    if (!st.sel) { box.innerHTML = `<p class="delta">Click a block or a tube to edit it. Double-click a block to look inside it.</p><p class="delta">Add blocks with <b>Add</b>; connect them by dragging from a block's dot on its right edge, or with <b>Draw tubing</b>. <b>Setup ▾</b> has templates, your saved setups and saving.</p>`; return; }
    if (st.sel.kind === "node") {
      const n = g.nodes.find((x) => x.id === st.sel.id); if (!n) { st.sel = null; inspect(); return; }
      const T = TYPES[n.type] || TYPES.other;
      const others = g.nodes.filter((x) => x.id !== n.id);
      box.innerHTML = `<div class="sec-head"><h3>${esc(n.label)}</h3><span class="pill ${T.sim === "yes" ? "ok" : T.sim === "pass" ? "" : "warn"}">${T.sim === "yes" ? "Simulated" : T.sim === "pass" ? "Pass-through" : "Not simulated yet"}</span></div>
        <div class="fld"><label for="dgi-label">Label</label><input type="text" id="dgi-label" value="${esc(n.label)}"></div>
        <div class="fld"><label for="dgi-kind">Kind</label><select id="dgi-kind">${CATS.filter((c) => c.types.length).map((c) => `<option value="${c.key}" ${c === catOf(n.type) ? "selected" : ""}>${c.label.replace(/ \(.*$/, "")}</option>`).join("")}</select></div>
        ${n.type === "source" ? "" : `<div class="fld"><label for="dgi-type">Type</label><select id="dgi-type">${catOf(n.type).types.map((k) => `<option value="${k}" ${k === n.type ? "selected" : ""}>${TYPES[k].label}</option>`).join("")}</select></div>`}
        ${T.params.map((p) => fieldHtml(p, n.params[p.key], "dgi-p-" + p.key)).join("")}
        ${MODEL_TYPES.includes(n.type) ? `<div id="dgi-modelinfo">${modelInfo(n)}</div>` : ""}
        ${n.type === "source" ? mixHtml(n) : ""}
        ${flowFields(n)}
        ${others.length ? `<div class="fld"><label for="dgi-to">Connect to</label><span style="display:flex;gap:4px"><select id="dgi-to">${others.map((o) => `<option value="${o.id}">${esc(o.label)}</option>`).join("")}</select><button type="button" class="small" id="dgi-link">Add</button></span></div>` : ""}
        <div class="runbar"><button type="button" class="small" id="dgi-del">Delete block</button></div>`;
      $("dgi-label").addEventListener("input", (e) => { n.label = e.target.value || T.label; changed(false); });
      if (n.type === "source") wireMix(n);
      // changing the kind turns the block into that kind's first type; position, tubes and measured data stay
      $("dgi-kind").addEventListener("change", (e) => {
        const cat = CATS.find((c) => c.key === e.target.value); if (!cat || !cat.types.length || cat === catOf(n.type)) return;
        const wasDefault = n.label === T.label || (n.type === "source" && n.params._autoLabel === n.label);
        n.type = cat.types[0]; n.params = defaults(n.type); n.flow = {}; delete n.userTF;
        if (wasDefault) n.label = TYPES[n.type].label;
        changed(true);
        const back = backwardEdges(st.graph).filter((x) => x.from === n.id || x.to === n.id);
        const tl = TYPES[n.type].label, shown = /^[A-Z]{2}/.test(tl) ? tl : tl.toLowerCase();
        $("dg-applymsg").textContent = `${n.label} is now ${/^[AEIOU]/i.test(shown) ? "an" : "a"} ${shown}; its settings were reset to that type's defaults.` + (back.length ? " Some of its tubes now point the wrong way; see the note under the diagram." : "");
        $("dg-applymsg").className = "formmsg";
      });
      if ($("dgi-type")) $("dgi-type").addEventListener("change", (e) => {
        const to = e.target.value, keep = {}, def = defaults(to);
        // carry over only settings the new type also has, except the instrument model (a CPC model isn't an APS model)
        Object.keys(def).forEach((k) => { if (k !== "model" && n.params && n.params[k] != null && n.params[k] !== "") keep[k] = n.params[k]; });
        if (n.label === T.label) n.label = TYPES[to].label;
        n.type = to; n.params = Object.assign(def, keep); n.flow = {}; delete n.userTF;
        changed(true);
        $("dg-applymsg").textContent = `${n.label} is now ${/^[aeiou]/i.test(TYPES[to].label) ? "an" : "a"} ${TYPES[to].label}. Run simulation to update the results.`;
      });
      box.querySelectorAll("[data-p]").forEach((inp) => inp.addEventListener(inp.tagName === "SELECT" ? "change" : "input", () => {
        const p = T.params.find((x) => x.key === inp.dataset.p);
        n.params[p.key] = p.kind === "num" ? (inp.value === "" ? p.def : fromDisp(parseFloat(inp.value), qtyOf(p.unit, p.key))) : inp.value;
        if (p.key === "column") n.params.loss_m = inp.value === "nano" ? 3.6 : 13;
        if (p.key === "model") { const m = findModel(n.type, inp.value); if (m) { Object.assign(n.params, modelValues(n.type, m)); if (n.label === T.label || (n.type === "cpc" && /^CPC\b/.test(n.label)) || (n.type === "source" && n.params._autoLabel === n.label)) { n.label = n.type === "cpc" ? "CPC " + m.model : n.type === "source" ? m.model.split(",")[0].slice(0, 40) : m.model; if (n.type === "source") n.params._autoLabel = n.label; } } }
        else if (MODEL_TYPES.includes(n.type) && n.params.model && VALUE_KEYS[n.type].includes(p.key)) { n.params.model = ""; const sel = $("dgi-p-model"); if (sel) sel.value = ""; $("dgi-modelinfo").innerHTML = modelInfo(n); wireModelButtons(n); changed(false); return; }
        changed(p.key === "column" || p.key === "model");
      }));
      if (MODEL_TYPES.includes(n.type)) wireModelButtons(n);
      box.querySelectorAll("[data-flow]").forEach((inp) => inp.addEventListener("input", () => {
        n.flow = n.flow || {}; n.flow[inp.dataset.flow] = inp.value === "" ? null : fromDisp(parseFloat(inp.value), "flow"); changed(false);
      }));
      if ($("dgi-link")) $("dgi-link").addEventListener("click", () => connect(n.id, $("dgi-to").value));
      $("dgi-del").addEventListener("click", () => { g.nodes = g.nodes.filter((x) => x.id !== n.id); g.edges = g.edges.filter((e) => e.from !== n.id && e.to !== n.id); st.sel = null; changed(true); });
    } else {
      const e = g.edges.find((x) => x.id === st.sel.id); if (!e) { st.sel = null; inspect(); return; }
      const a = g.nodes.find((x) => x.id === e.from), b = g.nodes.find((x) => x.id === e.to);
      const f = (k, label, q) => `<div class="fld"><label for="dge-${k}">${label} <small>${q ? U[q] : ""}</small></label><input type="number" step="any" min="0" id="dge-${k}" data-e="${k}" data-q="${q || ""}" value="${e[k] == null ? "" : esc(toDisp(e[k], q))}" placeholder="${k === "flow_lpm" && pl0.ok && pl0.edgeQ.get(e.id) ? "≈ " + toDisp(pl0.edgeQ.get(e.id), "flow") : "—"}"></div>`;
      const pl0 = plan(g);
      const iss = pl0.ok ? pl0.flow.issues.filter((i) => i.edges.includes(e.id)) : [];
      box.innerHTML = `<div class="sec-head"><h3>Tubing</h3><span class="delta">${esc(a.label)} → ${esc(b.label)}</span></div>
        <p class="delta">Leave length empty for a direct connection. Flow, when left empty, comes from what the blocks give and draw.</p>
        ${f("length_m", "Length", "len")}${f("id_mm", "Inner diameter", "dia")}${f("bends", "90° bends", "")}${f("flow_lpm", "Flow", "flow")}
        <div class="fld"><label for="dge-material">Material</label><select id="dge-material">${MATERIALS.map(([k, name]) => `<option value="${k}" ${(e.material || "") === k ? "selected" : ""}>${name}</option>`).join("")}</select></div>
        <p class="delta" id="dge-matnote">${conductive(e.material) ? "" : "Non-conductive tubing can hold static charge that removes charged particles, most of all small ones after a neutralizer or charger. STREAM does not model this yet and treats the tubing as conductive."}</p>
        ${iss.map((i) => `<p class="formmsg err">${esc(i.text)}</p>`).join("")}
        <div class="runbar"><button type="button" class="small" id="dge-rev">Reverse direction</button><button type="button" class="small" id="dge-del">Delete connection</button></div>`;
      box.querySelectorAll("[data-e]").forEach((inp) => inp.addEventListener("input", () => { e[inp.dataset.e] = inp.value === "" ? null : fromDisp(parseFloat(inp.value), inp.dataset.q || null); changed(false); }));
      $("dge-material").addEventListener("change", (ev) => { e.material = ev.target.value || null; changed(true); });
      $("dge-rev").addEventListener("click", () => { [e.from, e.to] = [e.to, e.from]; changed(true); });
      $("dge-del").addEventListener("click", () => { g.edges = g.edges.filter((x) => x.id !== e.id); st.sel = null; changed(true); });
    }
  }

  // ------------------------------------------------------------ layout
  function tidy(g) {
    const depth = new Map(g.nodes.map((n) => [n.id, 0]));
    for (let it = 0; it < g.nodes.length; it++) g.edges.forEach((e) => { if (depth.has(e.from) && depth.has(e.to) && depth.get(e.to) < depth.get(e.from) + 1 && depth.get(e.from) + 1 < g.nodes.length) depth.set(e.to, depth.get(e.from) + 1); });
    const cols = new Map(); g.nodes.forEach((n) => { const d = depth.get(n.id); if (!cols.has(d)) cols.set(d, []); cols.get(d).push(n); });
    const nc = Math.max(...cols.keys()) + 1, dx = Math.min(185, (VW - NW - 40) / Math.max(nc - 1, 1));
    cols.forEach((list, d) => list.forEach((n, i) => { n.x = 20 + NW / 2 + d * dx; n.y = VH / 2 + (i - (list.length - 1) / 2) * 90; n.y = Math.min(Math.max(n.y, NH / 2 + 6), VH - NH / 2 - 6); }));
  }
  $("dg-layout").addEventListener("click", () => { tidy(st.graph); changed(false); });
  $("dg-add").innerHTML = CATS.map((c) => `<option value="${c.key}">${c.label}</option>`).join("");
  $("dg-addbtn").addEventListener("click", () => {
    const cat = CATS.find((c) => c.key === $("dg-add").value);
    if (!cat.types.length) { setTubeMode(true); return; }
    const type = cat.types[0], n = mk(type, null, 120 + (st.graph.nodes.length * 37) % 700, 60 + (st.graph.nodes.length * 53) % 300);
    st.graph.nodes.push(n); st.sel = { kind: "node", id: n.id }; changed(true);
  });

  // ------------------------------------------------------------ apply to simulation
  const setv = (id, v) => { if (v != null && isFinite(v)) $(id).value = +(+v).toPrecision(6); };
  function applyGraph(aerosol) {
    const pl = plan(st.graph); if (!pl.ok) { $("dg-applymsg").textContent = pl.notes[0]; $("dg-applymsg").className = "formmsg err"; return false; }
    if (pl.flow.issues.length && !st.ignoreFlow && !aerosol) { $("dg-applymsg").textContent = "The flows don't match: " + pl.flow.issues[0].text; $("dg-applymsg").className = "formmsg err"; return false; }
    const v = pl.values;
    setv("lineL", v.lineL); setv("lineD", v.lineD); setv("lineB", v.lineB); setv("dil", v.dil);
    if (v.impactor) { setv("impD", v.impactor.d50); setv("impS", v.impactor.s); if (v.impactor.nz) setv("impNz", v.impactor.nz); }
    if (v.kmax) setv("kmax", v.kmax);
    if (v.dma) {
      $("col").value = v.dma.column === "nano" ? "nano" : "long";
      setv("qsh", v.dma.sheath_lpm); setv("qa", v.dma.aerosol_lpm); setv("V1", v.dma.v_start); setv("V2", v.dma.v_end); setv("tscan", v.dma.scan_s); setv("tbin", v.dma.bin_s); setv("leff", v.dma.loss_m);
      setv("c50", v.cpc.d50_nm); setv("c0", v.cpc.d0_nm); setv("tau", v.cpc.tau_s);
      if ($("cpcModel")) $("cpcModel").value = v.cpc.model && [...$("cpcModel").options].some((o) => o.value === v.cpc.model) ? v.cpc.model : "";
    }
    if ($("opsOn")) { $("opsOn").checked = !!v.ops; if (v.ops && v.ops.model && [...$("opsModel").options].some((o) => o.value === v.ops.model)) $("opsModel").value = v.ops.model; }
    UI.state.smpsOff = !v.dma;
    if (v.tpl != null) setv("tpl", v.tpl);
    setv("rhsrc", v.rhSrc);
    $("dryOn").checked = !!v.dryer; if (v.dryer) { setv("dryRH", v.dryer.rh_out_pct); setv("dryL", v.dryer.length_m); setv("dryD", v.dryer.id_mm); }
    $("apsOn").checked = !!v.aps; if (v.aps) { setv("apsQ", v.aps.flow_lpm); setv("apsT", v.aps.sample_s); setv("apsLo", v.aps.d50_lo_um); setv("apsCut", v.aps.cut_um); setv("apsRes", v.aps.res); }
    UI.state.diagram = v.branches; UI.showDiagramNote();
    UI.state.mix = mixOf(pl.sourceId ? st.graph.nodes.find((x) => x.id === pl.sourceId) : st.graph.nodes.find((x) => x.type === "source"));
    if (aerosol) aerosol.slice(0, 3).forEach((m, i) => { setv(`m${i + 1}N`, m[0]); setv(`m${i + 1}G`, m[1] * 1e9); setv(`m${i + 1}S`, m[2]); });
    // the source block's output and particle properties, where set, replace the Setup values
    const srcN = pl.sourceId ? st.graph.nodes.find((x) => x.id === pl.sourceId) : st.graph.nodes.find((x) => x.type === "source");
    if (srcN) {
      const sp = srcN.params, has = (k) => sp[k] != null && sp[k] !== "" && isFinite(+sp[k]);
      [1, 2, 3].forEach((i) => { if (has(`m${i}N`)) { setv(`m${i}N`, sp[`m${i}N`]); if (has(`m${i}G`)) setv(`m${i}G`, sp[`m${i}G`]); if (has(`m${i}S`)) setv(`m${i}S`, sp[`m${i}S`]); } });
      [["rho", "rho"], ["n_re", "nre"], ["n_im", "nim"], ["chi", "chi"], ["kappa", "kappa"]].forEach(([k, id]) => { if (has(k) && $(id)) setv(id, sp[k]); });
    }
    // the diagram says whether an impactor exists; Truth and any inversion that models impactors follow it
    ["truth", "A", "B"].forEach((c) => {
      const cur = UI.state.cfg[c].impactor;
      if (c !== "truth" && cur === "none") return;                       // an inversion that ignores impactors keeps doing so
      if (!v.impactor) { UI.state.cfg[c].impactor = "none"; return; }
      if (cur === "none" || (cur === "stk50" && !v.impactor.nz)) UI.state.cfg[c].impactor = v.impactor.nz ? "stk50" : "logistic";
    });
    UI.renderLedger(); UI.schedule();
    st.dirty = false; saveLast();
    $("dg-applymsg").textContent = "Applied. The setup fields and results below now follow this diagram."; $("dg-applymsg").className = "formmsg ok";
    return true;
  }
  $("dg-apply").addEventListener("click", () => { window.streamTrack && window.streamTrack("diagram-apply"); applyGraph(); });
  // Run simulation applies any diagram changes first (capture phase, before the page's own Run handler)
  document.addEventListener("click", (ev) => {
    if (!ev.target.closest || !ev.target.closest("#run") || !st.dirty) return;
    const pl = plan(st.graph);
    if (!pl.ok) { ev.stopImmediatePropagation(); $("status").textContent = "Fix the diagram first: " + pl.notes[0]; document.getElementById("diagram").scrollIntoView({ behavior: "smooth" }); return; }
    if (pl.flow.issues.length && !st.ignoreFlow) { ev.stopImmediatePropagation(); $("status").textContent = "Not run: the flows in the diagram don't match. " + pl.flow.issues[0].text; document.getElementById("dg-path").scrollIntoView({ behavior: "smooth", block: "center" }); return; }
    applyGraph();
  }, true);

  function setSource(t) { st.source = t; $("dg-src").textContent = t; }
  function loadGraph(g, source, aerosol, apply) {
    if (aerosol) { const s0 = g.nodes.find((x) => x.type === "source"); if (s0 && !s0.params.model) aerosol.slice(0, 3).forEach((m, i) => { if (s0.params[`m${i + 1}N`] == null) { s0.params[`m${i + 1}N`] = m[0]; s0.params[`m${i + 1}G`] = +(m[1] * 1e9).toPrecision(4); s0.params[`m${i + 1}S`] = m[2]; } }); }
    st.graph = g; st.sel = null; setSource(source); render(); inspect(); scheduleProbe();
    markTemplate(st.templateKey);
    if (apply) applyGraph(aerosol);
  }
  // templates in one dropdown (instrument systems from the catalog in their own group)
  const sysKeys = new Set(CAT ? CAT.systems.map((x) => x.key) : []);
  $("dg-tpl").innerHTML = `<option value="" disabled>Your own diagram</option>` +
    `<optgroup label="Setups">${TEMPLATES.filter((t) => !sysKeys.has(t.key)).map((t) => `<option value="${t.key}">${esc(t.name)}</option>`).join("")}</optgroup>` +
    (sysKeys.size ? `<optgroup label="Instruments">${TEMPLATES.filter((t) => sysKeys.has(t.key)).map((t) => `<option value="${t.key}">${esc(t.name)}</option>`).join("")}</optgroup>` : "");
  function markTemplate(key) {
    $("dg-tpl").value = key || "";
    const t = key && TEMPLATES.find((x) => x.key === key);
    $("dg-tpl-desc").textContent = t ? t.desc : "Edited or uploaded diagram.";
    $("dg-tpl").title = t ? t.desc : "Edited or uploaded diagram.";
  }
  function togglePop(btn, pop) { const open = pop.hidden; ["dg-upload-pop", "dg-saved-pop"].forEach((id) => { $(id).hidden = true; }); ["dg-upload-btn", "dg-saved-btn"].forEach((id) => $(id).setAttribute("aria-expanded", "false")); pop.hidden = !open; btn.setAttribute("aria-expanded", String(open)); }
  $("dg-upload-btn").addEventListener("click", () => togglePop($("dg-upload-btn"), $("dg-upload-pop")));
  $("dg-saved-btn").addEventListener("click", () => togglePop($("dg-saved-btn"), $("dg-saved-pop")));
  $("dg-tpl").addEventListener("change", () => {
    const t = TEMPLATES.find((x) => x.key === $("dg-tpl").value); if (!t) return; st.templateKey = t.key;
    window.streamTrack && window.streamTrack("template-" + t.key);
    loadGraph(t.build(), "Template · " + t.name, t.aerosol || [[3000, 40e-9, 1.6], [1500, 150e-9, 1.5], [5, 1.5e-6, 1.8]], true);
    if (t.notes) { const m = $("dg-applymsg"); m.textContent = (m.textContent ? m.textContent + " " : "") + t.notes; }
  });

  // ------------------------------------------------------------ upload + read with Claude
  let sample = null, imageBlob = null;
  const drop = $("dg-drop");
  ["dragenter", "dragover"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
  drop.addEventListener("drop", (e) => { const f = e.dataTransfer && e.dataTransfer.files[0]; if (f) takeFile(f); });
  $("dg-file").addEventListener("change", (e) => { const f = e.target.files && e.target.files[0]; if (f) takeFile(f); });
  async function takeFile(f) {
    if (!/^image\/(png|jpeg|webp|gif)$/.test(f.type)) { showRead("That file type isn't supported. Export the schematic as PNG or JPEG, then upload it.", true); $("dg-image-box").hidden = false; return; }
    imageBlob = f; st.imageName = f.name;
    window.streamTrack && window.streamTrack("schematic-upload");
    st.image = await shrink(f);
    $("dg-img").src = st.image; $("dg-image-box").hidden = false; $("dg-trace-wrap").hidden = false;
    showRead(sample ? "Check that the image is clear, then select Read with Claude." : "Reading needs Claude, which isn't available in this view. Build the diagram by hand with the schematic as a guide.", !sample);
    $("dg-read").hidden = !sample;
    setSource("Uploaded · " + f.name); st.templateKey = null; markTemplate(null);
  }
  function shrink(file) { // JPEG data URL small enough to store with a saved setup
    return new Promise((res) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {
        let w = img.naturalWidth, h = img.naturalHeight, max = 1100, q = 0.75, out = "";
        for (let tries = 0; tries < 6; tries++) {
          const s = Math.min(1, max / Math.max(w, h)), c = document.createElement("canvas");
          c.width = Math.round(w * s); c.height = Math.round(h * s);
          const cx = c.getContext("2d"); cx.fillStyle = "#fff"; cx.fillRect(0, 0, c.width, c.height); cx.drawImage(img, 0, 0, c.width, c.height);
          out = c.toDataURL("image/jpeg", q); if (out.length < 180000) break; max *= 0.8; q = Math.max(0.5, q - 0.08);
        }
        URL.revokeObjectURL(url); res(out);
      };
      img.onerror = () => { URL.revokeObjectURL(url); res(null); };
      img.src = url;
    });
  }
  const dataUrlToBlob = (u) => { const [h, b] = u.split(","); const bin = atob(b); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return new Blob([a], { type: h.match(/:(.*?);/)[1] }); };
  function showRead(t, err) { const m = $("dg-readmsg"); m.textContent = t; m.className = "formmsg " + (err ? "err" : ""); }

  const PROMPT = `You are reading a schematic of an aerosol measurement setup (the attached image). It may be a drawing, a slide figure or a photo of a sketch.
Identify every component and every flow connection between components.

Allowed component types: ${Object.keys(TYPES).join(", ")}.
Use "source" for where the aerosol comes from (atomizer, generator, chamber, ambient inlet). Use "other" for anything that does not fit.

Reply with only JSON in exactly this shape:
{"components":[{"id":"c1","type":"dma","label":"text written on the diagram, short","x":0.5,"y":0.4,"params":{}}],
 "connections":[{"from":"c1","to":"c2","length_m":null,"inner_diameter_mm":null,"bends":null,"flow_lpm":null}],
 "notes":["short notes about anything unclear"]}

Rules:
- x and y are the approximate center of the component as fractions of the image width and height (0 to 1).
- Connections point downstream, in the direction the aerosol flows.
- Fill a number only when it is written on the diagram; otherwise use null. Convert units (inches to mm, cm to m, cc/min to L/min).
- params may include, when written: for source "rh_pct"; for impactor or cyclone "d50_nm"; for dryer "rh_out_pct", "length_m"; for dma "sheath_lpm", "aerosol_lpm", "scan_s", "column" ("long" or "nano"); for cpc "d50_nm" and, if a make and model are written, "model" (for example "TSI 3776"); for aps "flow_lpm", "sample_s"; for an optical spectrometer such as a UHSAS, POPS, CMASS, LAS or PCASP use type "ops" with "model" (its name); for diluter "factor"; for neutralizer "kind".
- Do not invent components that are not drawn.`;

  $("dg-read").addEventListener("click", async () => {
    if (!sample || !st.image) return;
    const btn = $("dg-read"); btn.disabled = true; showRead("Reading the schematic… this can take up to a minute.");
    try {
      const blob = imageBlob || dataUrlToBlob(st.image);
      const res = await sample.json(PROMPT, { images: [blob] });
      const g = fromReading(res);
      if (!g.nodes.length) { showRead("Claude couldn't find components in this image. Try a clearer or larger image, or build the diagram by hand.", true); return; }
      st.templateKey = null;
      loadGraph(g, "Read from " + (st.imageName || "schematic"), null, false);
      const notes = Array.isArray(res.notes) ? res.notes.filter((x) => typeof x === "string").slice(0, 5) : [];
      showRead(`Found ${g.nodes.length} components and ${g.edges.length} connections. Check them against the drawing, fix anything wrong, then Run simulation.${notes.length ? " Notes: " + notes.join(" ") : ""}`);
      $("dg-applymsg").textContent = "Not applied yet."; $("dg-applymsg").className = "formmsg";
    } catch (e) {
      const code = e && e.code;
      showRead(code === "not_granted" ? "Reading was not allowed, so nothing was sent. You can still build the diagram by hand." :
        code === "image_rejected" ? "That image couldn't be read. Try a PNG or JPEG under 20 MB." :
        code === "rate_limited" ? "Too many requests right now. Wait a minute, then try again." :
        code === "invalid_json" ? "Claude's answer couldn't be turned into a diagram. Try again, or build it by hand." :
        "Reading failed. Try again, or build the diagram by hand.", true);
    } finally { btn.disabled = false; }
  });
  function fromReading(r) {
    const comps = Array.isArray(r && r.components) ? r.components.slice(0, 40) : [];
    const idmap = new Map(), nodes = [];
    comps.forEach((c, i) => {
      if (!c || typeof c !== "object") return;
      const type = TYPES[c.type] ? c.type : "other";
      const n = mk(type, String(c.label || TYPES[type].label).slice(0, 40), 0, 0);
      const fx = +c.x, fy = +c.y;
      n.x = isFinite(fx) ? 30 + NW / 2 + Math.min(Math.max(fx, 0), 1) * (VW - NW - 60) : 100 + i * 150;
      n.y = isFinite(fy) ? 20 + NH / 2 + Math.min(Math.max(fy, 0), 1) * (VH - NH - 40) : VH / 2;
      const prm = c.params && typeof c.params === "object" ? c.params : {};
      (TYPES[type].params).forEach((p) => { const v = prm[p.key]; if (p.kind === "num" && isFinite(+v) && v !== null && v !== "") n.params[p.key] = +v; else if (p.kind === "model" && typeof v === "string" && v) { const m = matchModel(type, v); if (m) { const mv = modelValues(type, m); if (type === "cpc" && prm.d50_nm != null && isFinite(+prm.d50_nm)) mv.d50_nm = +prm.d50_nm; Object.assign(n.params, mv, { model: m.id }); } } else if (p.kind !== "num" && typeof v === "string" && v) n.params[p.key] = p.kind === "column" ? (/nano/i.test(v) ? "nano" : "long") : v.slice(0, 40); });
      if (type === "dma" && !prm.column && /nano|3085/i.test(n.label)) { n.params.column = "nano"; n.params.loss_m = 3.6; }
      idmap.set(String(c.id), n); nodes.push(n);
    });
    // nudge overlaps apart
    for (let i = 0; i < nodes.length; i++) for (let j = 0; j < i; j++) {
      const a = nodes[i], b = nodes[j];
      if (Math.abs(a.x - b.x) < NW + 8 && Math.abs(a.y - b.y) < NH + 8) a.y = Math.min(VH - NH / 2 - 4, b.y + NH + 16);
    }
    const num = (v) => (v === null || v === "" || !isFinite(+v)) ? null : +v;
    const edges = (Array.isArray(r && r.connections) ? r.connections : []).map((c) => {
      const a = idmap.get(String(c && c.from)), b = idmap.get(String(c && c.to));
      if (!a || !b || a === b) return null;
      return { id: nid(), from: a.id, to: b.id, length_m: num(c.length_m), id_mm: num(c.inner_diameter_mm), bends: num(c.bends), flow_lpm: num(c.flow_lpm) };
    }).filter(Boolean);
    const overlapping = nodes.some((a, i) => nodes.some((b, j) => j < i && Math.abs(a.x - b.x) < NW + 40 && Math.abs(a.y - b.y) < NH + 10));
    const g = { nodes, edges }; if (overlapping) tidy(g);
    return g;
  }
  $("dg-trace").addEventListener("change", render);

  // ------------------------------------------------------------ saved setups (shared db)
  let db = null, user = null, me = null, canEdit = false, saved = [];
  async function connectDb() {
    if (!window.claude || !window.claude.use) return renderSaved();
    try { sample = await window.claude.use("sample"); if (sample) { const caps = await sample.limits().catch(() => null); if (!caps || !caps.images) sample = null; } } catch (e) { sample = null; }
    $("dg-read").hidden = !sample;
    try { user = await window.claude.use("user"); db = await window.claude.use("db"); } catch (e) { db = null; }
    if (window.STREAM_BACKEND) $("dg-share-wrap").hidden = !(window.STREAM_BACKEND.session);
    if (!db) return renderSaved();
    try { me = user ? await user.id() : null; canEdit = user ? !!(await user.canEdit()) : false; } catch (e) { /* stay read-only */ }
    db.collection("setups").onSnapshot((snap) => {
      saved = snap.docs.map((d) => Object.assign({ id: d.id }, d.data())).filter((s) => s && s.graph && Array.isArray(s.graph.nodes) && Array.isArray(s.graph.edges));
      renderSaved();
    }, () => { $("dg-saved").innerHTML = `<div class="empty">Saved setups are unavailable right now.</div>`; });
  }
  // your own setups: private until you publish them (CC BY 4.0, credited to you); you can make them private again
  const pubBtn = (s) => {
    if (!window.STREAM_BACKEND || !me || s.by !== me || !s.visibility) return "";
    return s.visibility === "public" ? `<span class="pill" title="Published${s.published ? " " + String(s.published).slice(0, 10) : ""}, CC BY 4.0">Public</span><button type="button" class="small" data-unpub="${s.id}">Make private</button>`
      : `<span class="pill">Private</span><button type="button" class="small" data-pub="${s.id}" title="Publishing makes this setup visible to every STREAM user, under a CC BY 4.0 license credited to you. You can make it private again later.">Publish…</button>`;
  };
  async function renderSaved() {
    const box = $("dg-saved");
    if (!db) { box.innerHTML = `<div class="empty">${window.STREAM_BACKEND ? "Saved setups are unavailable right now." : "Sign in to claude.ai to save setups and load ones others have shared."}</div>`; return; }
    if (!saved.length) { box.innerHTML = `<div class="empty">No saved setups yet. Build or upload one, then save it with a name.</div>`; return; }
    let names = {}; try { const ids = [...new Set(saved.map((s) => s.by).filter(Boolean))]; if (user && ids.length) names = await user.profiles(ids); } catch (e) { names = {}; }
    box.innerHTML = saved.slice().sort((a, b) => String(b.at).localeCompare(String(a.at))).map((s) => `<div class="row"><div class="nm"><b>${esc(s.name)}</b><small>${s.graph.nodes.length} blocks · ${esc((names[s.by] && names[s.by].name) || "Someone")} · ${esc(String(s.at || "").slice(0, 10))}${s.image ? " · with schematic" : ""}</small></div>
      <span class="acts" style="display:flex;gap:6px;flex-wrap:wrap"><button type="button" class="small" data-load="${s.id}">Load</button>${pubBtn(s)}${canEdit || (me && s.by === me) ? `<button type="button" class="small" data-rm="${s.id}">Remove</button>` : ""}</span></div>`).join("");
  }
  $("dg-saved").addEventListener("click", async (e) => {
    const l = e.target.closest("[data-load]"), r = e.target.closest("[data-rm]"), pb = e.target.closest("[data-pub]"), up = e.target.closest("[data-unpub]");
    if (pb && window.STREAM_BACKEND) {
      if (pb.dataset.confirm !== "1") { pb.dataset.confirm = "1"; pb.textContent = "Publish under CC BY 4.0"; return; }
      pb.disabled = true; try { await window.STREAM_BACKEND.setVisibility("setups", pb.dataset.pub, "public"); } catch (err) { pb.disabled = false; pb.textContent = "Couldn't publish"; } return;
    }
    if (up && window.STREAM_BACKEND) { up.disabled = true; try { await window.STREAM_BACKEND.setVisibility("setups", up.dataset.unpub, "private"); } catch (err) { up.disabled = false; up.textContent = "Couldn't change"; } return; }
    if (l) {
      const s = saved.find((x) => x.id === l.dataset.load); if (!s) return;
      const g = JSON.parse(JSON.stringify(s.graph));
      g.nodes.forEach((n) => { if (!TYPES[n.type]) n.type = "other"; n.params = Object.assign(defaults(n.type), n.params || {}); });
      st.image = s.image || null; imageBlob = null; st.imageName = s.name;
      $("dg-image-box").hidden = !st.image; $("dg-trace-wrap").hidden = !st.image; if (st.image) $("dg-img").src = st.image;
      st.templateKey = null; loadGraph(g, "Saved · " + s.name, null, true);
    }
    if (r && db) {
      if (r.dataset.confirm !== "1") { r.dataset.confirm = "1"; r.textContent = "Confirm remove"; return; }
      try { await db.doc("setups/" + r.dataset.rm).delete(); } catch (err) { r.textContent = "Couldn't remove"; }
    }
  });
  $("dg-saveform").addEventListener("submit", async (e) => {
    e.preventDefault();
    const m = $("dg-savemsg"), name = $("dg-name").value.trim();
    if (!db) { m.textContent = window.STREAM_BACKEND ? "Saving is unavailable right now. Try reloading the page." : "Saving needs a signed-in claude.ai view."; m.className = "formmsg err"; return; }
    if (!name) { m.textContent = "Give the setup a name."; m.className = "formmsg err"; return; }
    const graph = { nodes: st.graph.nodes.map((n) => ({ id: n.id, type: n.type, label: n.label, x: Math.round(n.x), y: Math.round(n.y), params: n.params, userTF: n.userTF || null, meas: measOf(n).length ? measOf(n) : null })), edges: st.graph.edges.map((e) => Object.assign({}, e, { userTF: e.userTF || null, meas: measOf(e).length ? measOf(e) : null, exp: undefined })) };
    try {
      const share = !!(window.STREAM_BACKEND && $("dg-share").checked);
      // a ready-to-run copy of the simulation, for the Claude connector (the diagram is what the website reopens)
      const lr = window.StreamUI && window.StreamUI.getLastRun && window.StreamUI.getLastRun();
      const job = lr && lr.job ? Object.assign(JSON.parse(JSON.stringify(lr.job)), { measured: null }) : null;
      await db.collection("setups").add({ name: name.slice(0, 80), graph, job, image: st.image || null, by: me || "", at: new Date().toISOString(), share });
      m.textContent = !window.STREAM_BACKEND ? "Saved to the shared library." : share ? "Saved and published for everyone (CC BY 4.0)." : "Saved. Only you can see it."; m.className = "formmsg ok"; $("dg-name").value = "";
      setSource("Saved · " + name);
    } catch (err) {
      m.textContent = err && err.code === "not_signed_in" ? "Sign in (top of the page, with GitHub or email) to save setups." : err && err.code === "invalid_argument" ? "Your access level doesn't allow saving. Ask the owner for Contributor access." : err && err.code === "quota_exceeded" ? "The library is full. Remove an old setup first." : "Couldn't save. Try again in a moment.";
      m.className = "formmsg err";
    }
  });

  // ------------------------------------------------------------ probe
  let probeTimer = null;
  function scheduleProbe() { clearTimeout(probeTimer); probeTimer = setTimeout(runProbe, 120); }
  function runProbe() {
    const body = $("dg-probe-body"), empty = $("dg-probe-empty");
    const g = st.graph, sel = st.sel;
    const hide = (msg) => { lastCtx = null; lastProbeR = null; renderMeas(); body.hidden = true; empty.hidden = false; empty.textContent = msg; $("dg-probe-title").textContent = "Probe"; tfHide(msg.replace(/^Select a block or a tube to see the aerosol at that point.*$/, "Select a block or a tube to see its transfer function: the fraction of particles of each size that it passes, counts or selects.")); };
    if (!sel) return hide("Select a block or a tube to see the aerosol at that point: at a block's outlet, or at the end of a tube.");
    let path, title, skipLast = false;
    if (sel.kind === "node") {
      const n = g.nodes.find((x) => x.id === sel.id); if (!n) return hide("Select a block or a tube.");
      path = n.type === "source" ? { nodes: [n], edges: [] } : findPath(g, (x) => x.id === n.id);
      title = ["cpc", "aps", "opc", "ops", "electrometer", "filter"].includes(n.type) ? `Probe at the detector of ${n.label}` : `Probe at the outlet of ${n.label}`;
    } else {
      const e = g.edges.find((x) => x.id === sel.id); if (!e) return hide("Select a block or a tube.");
      const a = g.nodes.find((x) => x.id === e.from), b = g.nodes.find((x) => x.id === e.to);
      const pa = a.type === "source" ? { nodes: [a], edges: [] } : findPath(g, (x) => x.id === a.id);
      path = pa ? { nodes: pa.nodes.concat([b]), edges: pa.edges.concat([e]) } : null;
      title = `Probe at the end of the tube ${a.label} → ${b.label}`; skipLast = true;
    }
    $("dg-probe-title").textContent = title;
    if (!path) return hide("This point isn't connected to an aerosol source yet.");
    let job;
    try { job = UI.readJob(); } catch (err) { return hide(err.message); }
    const pl = plan(g);
    const edgeQ = new Map(g.edges.map((e) => [e.id, +e.flow_lpm || (pl.ok && pl.edgeQ.get(e.id)) || null]));
    const seg = segmentsAlong(path, path.edges.length, edgeQ, skipLast);
    const passed = skipLast ? path.nodes.slice(0, -1) : path.nodes;
    const imp = passed.find((n) => n.type === "impactor" || n.type === "cyclone");
    const neu = passed.some((n) => n.type === "neutralizer");
    const dmaNode = passed.find((n) => n.type === "dma");
    const cpcAfter = passed.some((n) => n.type === "cpc");
    const params = Object.assign({}, job.params, { rh_src: (+path.nodes[0].params.rh_pct || 0) / 100, segments: null });
    if (imp) {
      const k = path.nodes.indexOf(imp), eIn = path.edges[k - 1];
      params.impactor_d50 = (+imp.params.d50_nm || 700) * 1e-9; params.impactor_slope = +imp.params.steepness || 8;
      if (+imp.params.nozzle_mm) params.impactor_W = +imp.params.nozzle_mm * 1e-3;
      params.impactor_Q = eIn && edgeQ.get(eIn.id) ? edgeQ.get(eIn.id) / 60000 : params.qa;
    }
    let V = null;
    $("dg-probe-v").hidden = !dmaNode;
    if (dmaNode) {
      const dp = dmaNode.params;
      Object.assign(params, { qsh: (+dp.sheath_lpm || 3) / 60000, qa: (+dp.aerosol_lpm || 0.3) / 60000, r2: dp.column === "nano" ? 19.05e-3 : 19.61e-3, L: dp.column === "nano" ? 0.04987 : 0.44369, dma_Leff: +dp.loss_m || 13 });
      const v1 = +dp.v_start || 10, v2 = +dp.v_end || 9500, f = +$("dg-pv").value / 1000;
      V = v1 * Math.pow(v2 / v1, f);
      $("dg-pv-out").textContent = `${V < 100 ? V.toFixed(1) : Math.round(V)} V`;
    }
    const truth = Object.assign({}, UI.state.cfg.truth);
    if (imp && truth.impactor === "none") truth.impactor = +imp.params.nozzle_mm ? "stk50" : "logistic";
    if (imp && truth.impactor === "stk50" && !+imp.params.nozzle_mm) truth.impactor = "logistic";
    let r, uf = null;
    try {
      uf = uploadFactor(path, skipLast, edgeQ, params, truth, V, job);
      r = UI.engine().probe({ params, modes: job.modes, mix: job.mix, truth, custom: job.custom,
        probe: { segments: seg.segs, rh: seg.rh, dil: seg.dil, impactor: !!imp, neutralized: neu, dmaV: V, cpc: cpcAfter, dmaLoss: true, factor: uf ? Array.from(uf.f) : null } });
    } catch (err) { return hide("The probe couldn't be computed for this point."); }
    body.hidden = false; empty.hidden = true;
    try { runTF({ sel, path, edgeQ, job, params, truth, V }); } catch (err) { tfHide("The transfer function couldn't be computed for this block."); }
    drawProbe(r, { title, uf, item: selectedItem(), V, seg, imp, neu, dmaNode, cpcAfter, lastQ: path.edges.length ? edgeQ.get(path.edges[path.edges.length - 1].id) : null });
    lastCtx = { sel, path, edgeQ, job, params, truth, V }; lastProbeR = r;
    try { renderMeas(); } catch (err) { $("dg-mout").innerHTML = `<p class="formmsg err">Couldn't compare the measured data here.</p>`; }
  }
  const MIX_COLORS = ["#8a5cc2", "#2f9e8f", "#c28a2f", "#c2416b", "#5c7ac2"];
  function drawProbe(r, ctx) {
    const LN10 = Math.LN10;
    const xs = r.x.map((v) => v * 1e9), ds = r.d.map((v) => v * 1e9);
    const src = r.src.map((v) => v * LN10), here = r.here.map((v) => v * LN10), single = r.single ? r.single.map((v) => v * LN10) : null;
    const exy = ctx.item && measDist(ctx.item) ? measDist(ctx.item).y.filter((v) => v > 0) : [];
    const ymax = Math.max(...src, ...here, ...exy) * 2 || 1, ymin = Math.max(ymax / 1e6, 1e-4);
    const decades = []; for (let e = Math.ceil(Math.log10(ymin)); e <= Math.floor(Math.log10(ymax)); e++) decades.push(Math.pow(10, e));
    const series = [
      { name: "At the source (dry)", x: ds, y: src, color: "var(--s-truth)", width: 1.25, dash: true, at: (v) => UI.interpLog(ds, src, v) },
      { name: ctx.dmaNode ? "Leaving the DMA, all charges" : "At this point", x: xs, y: here, color: "var(--s-b)", area: true, areaOpacity: 0.15, at: (v) => UI.interpLog(xs, here, v) },
    ];
    (r.mix || []).forEach((m, i) => { const y = m.here.map((v) => v * LN10); series.push({ name: `${m.name} here`, x: xs, y, color: MIX_COLORS[i % MIX_COLORS.length], width: 1, dash: true, at: (v) => UI.interpLog(xs, y, v) }); });
    if (single) series.push({ name: "Singly charged only", x: xs, y: single, color: "var(--s-a)", dash: true, at: (v) => UI.interpLog(xs, single, v) });
    const ex = ctx.item && measDist(ctx.item);
    if (ex) series.push({ name: `Measured: ${ex.name}`, x: ex.x, y: ex.y, color: "var(--s-mc)", width: 1.25, markers: ex.x.length <= 80, at: (v) => (v < ex.x[0] || v > ex.x[ex.x.length - 1]) ? NaN : UI.interpLog(ex.x, ex.y, v) });
    UI.legend($("dg-plg"), series.map((s) => ({ name: s.name, color: s.color, cls: s.dash ? "dash" : "" })));
    UI.drawChart($("dg-pc"), {
      label: "Size distribution at the probed point",
      x: { domain: [3, 20000], log: true, ticks: [3, 10, 100, 1000, 10000], title: r.dry ? "Particle diameter, dry (nm); a mixture of types" : `Diameter at this point's humidity (nm)`, fmt: (v) => v.toFixed(v < 10 ? 1 : 0) + " nm" },
      y: { domain: [ymin, ymax], log: true, ticks: decades, title: "dN/dlogDp (cm⁻³)", fmtv: (v) => v >= 10 ? Math.round(v).toLocaleString() : v.toPrecision(2) },
      series,
    });
    const penAt = (dnm) => { const i = r.d.findIndex((v) => v * 1e9 >= dnm); return i < 0 ? NaN : r.pen[i]; };
    const pct = (v) => isFinite(v) ? `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%` : "—";
    const fmtN = (v) => v >= 100 ? Math.round(v).toLocaleString() : v >= 1 ? v.toFixed(1) : v.toPrecision(2);
    const st = (label, val, sub, cls) => `<div class="st ${cls || ""}"><span>${label}</span><b>${val}</b>${sub ? `<small>${sub}</small>` : ""}</div>`;
    let h = st("Number concentration", `${fmtN(r.Nhere)} cm⁻³`, `${pct(r.Nhere / r.Nsrc)} of the source`)
      + st("Relative humidity", `${Math.round(ctx.seg.rh * 100)}%`, `growth ×${r.gf100.toFixed(2)} at 100 nm`)
      + (ctx.dmaNode ? "" : st("Transmission", `${pct(penAt(10))} · ${pct(penAt(100))} · ${pct(penAt(1000))}`, "at 10 nm · 100 nm · 1 µm"))
      + st("Tubing so far", `${ctx.seg.segs.length} segment${ctx.seg.segs.length === 1 ? "" : "s"}`, `${ctx.seg.segs.reduce((a, s) => a + s.L, 0).toFixed(2)} m${ctx.lastQ ? ` · last at ${(+ctx.lastQ).toFixed(2)} L/min` : ""}${ctx.seg.dil > 1 ? ` · diluted ×${ctx.seg.dil}` : ""}`);
    if (r.cut) h += st("Impactor cut", `${Math.round(r.cut * 1e9)} nm aero.`, `= ${Math.round(r.cutGeo * 1e9)} nm dry particle size`);
    if (r.dma) h += st("DMA selects", `${Math.round(r.dma.d1 * 1e9)} nm`, `+2: ${r.dma.d2 ? Math.round(r.dma.d2 * 1e9) + " nm" : "—"} · +3: ${r.dma.d3 ? Math.round(r.dma.d3 * 1e9) + " nm" : "—"}`)
      + st(ctx.cpcAfter ? "CPC counts" : "Leaving the DMA", `${fmtN(r.dma.N)} cm⁻³`, `${pct(r.dma.Nsingle / (r.dma.N || 1))} singly charged`);
    else if (ctx.cpcAfter) h += st("CPC counts", `${fmtN(r.Nhere)} cm⁻³`, "total, no classifier upstream");
    if (r.charges) h += `<div class="st wide"><span>Charge state after the neutralizer (positive side)</span><div class="tblwrap"><table><thead><tr><th class="num">Diameter</th><th class="num">Neutral</th><th class="num">+1</th><th class="num">+2</th><th class="num">+3</th></tr></thead><tbody>${r.charges.map((c) => `<tr><td class="num">${c.d < 1e-6 ? Math.round(c.d * 1e9) + " nm" : (c.d * 1e6).toFixed(0) + " µm"}</td><td class="num">${pct(c.f0)}</td><td class="num">${pct(c.f1)}</td><td class="num">${pct(c.f2)}</td><td class="num">${pct(c.f3)}</td></tr>`).join("")}</tbody></table></div></div>`;
    if (ex) {
      // compare over the measured size range: number concentration and size-resolved ratio (model / measured)
      const lo = ex.x[0], hi = ex.x[ex.x.length - 1];
      const trap = (X, Y) => { let t = 0; for (let i = 1; i < X.length; i++) if (X[i - 1] >= lo && X[i] <= hi) t += 0.5 * (Y[i] + Y[i - 1]) * Math.log10(X[i] / X[i - 1]); return t; };
      const Nm = trap(ex.x, ex.y), Ns = trap(xs, here);
      const lr = ex.x.map((xv, i) => { const m = UI.interpLog(xs, here, xv); return m > 0 && ex.y[i] > 0 ? Math.log(m / ex.y[i]) : null; }).filter((v) => v != null);
      const gmr = lr.length ? Math.exp(lr.reduce((a, b) => a + b, 0) / lr.length) : NaN;
      const rms = lr.length ? Math.sqrt(lr.reduce((a, b) => a + b * b, 0) / lr.length) : NaN;
      h += `<div class="st cmp"><span>Simulated ÷ measured, number</span><b>${isFinite(Ns / Nm) ? (Ns / Nm).toFixed(2) : "—"}</b><small>${fmtN(Ns)} vs ${fmtN(Nm)} cm⁻³, ${fmtD(lo)}–${fmtD(hi)}</small></div>`
        + `<div class="st cmp"><span>Size-resolved ratio</span><b>×${isFinite(gmr) ? gmr.toFixed(2) : "—"}</b><small>geometric mean over ${lr.length} points; typical spread ×${isFinite(rms) ? Math.exp(rms).toFixed(2) : "—"}</small></div>`;
    }
    if (ctx.uf) h += `<div class="st wide cmp"><span>Uploaded transfer functions in use</span><b>${esc(ctx.uf.names.join(", "))}</b><small>Replacing the model for these blocks within their uploaded size ranges.</small></div>`;
    $("dg-pstats").innerHTML = h;
    // keep for download
    const cols = [["diameter_at_local_RH_nm", xs], ["dry_diameter_nm", ds], ["source_dry_dNdlogDp_cm-3", src], ["here_dNdlogDp_cm-3", here]];
    if (single) cols.push(["here_singly_charged_dNdlogDp_cm-3", single]);
    cols.push(["penetration_so_far", Array.from(r.pen)]);
    if (ex) { cols.push(["measured_diameter_nm", ex.x], ["measured_dNdlogDp_cm-3", ex.y], ["simulated_at_measured_diameter", ex.x.map((xv) => UI.interpLog(xs, here, xv))]); }
    const meta = [`RH at this point ${Math.round(ctx.seg.rh * 100)}%; number concentration here ${+r.Nhere.toPrecision(4)} cm-3 (${pct(r.Nhere / r.Nsrc)} of source)`];
    if (r.cut) meta.push(`Impactor cut ${Math.round(r.cut * 1e9)} nm aerodynamic = ${Math.round(r.cutGeo * 1e9)} nm dry particle size`);
    if (r.dma) meta.push(`DMA at ${ctx.V < 100 ? ctx.V.toFixed(1) : Math.round(ctx.V)} V selects ${Math.round(r.dma.d1 * 1e9)} nm singly charged`);
    if (ctx.uf) meta.push(`Uploaded transfer functions in use: ${ctx.uf.names.join(", ")}`);
    if (ex) meta.push(`Measured data: ${ex.name}`);
    meta.push("Simulated columns have one row per size bin; measured columns, when present, have their own rows.");
    lastProbe = { title: ctx.title, cols, meta };
  }
  let lastProbe = null;

  // ------------------------------------------------------------ transfer function of the selected block
  function tfHide(msg) { $("dg-tf-body").hidden = true; const e = $("dg-tf-empty"); e.hidden = false; e.textContent = msg; $("dg-tf-title").textContent = "Transfer function"; }
  // Builds the engine spec for one block or tube. `path` ends at the block (for a tube: at its downstream node).
  function blockSpec(item, isEdge, path, edgeQ, baseParams, baseTruth, V) {
    const g = st.graph, params = Object.assign({}, baseParams), truth = Object.assign({}, baseTruth), extra = [];
    if (isEdge) {
      const e = item, a = g.nodes.find((x) => x.id === e.from), b = g.nodes.find((x) => x.id === e.to);
      const rhIn = segmentsAlong(path, path.edges.length - 1, edgeQ, false).rh, Q = (edgeQ.get(e.id) || +e.flow_lpm || 1) / 60000;
      if (!(+e.length_m > 0)) extra.push("This connection has no tubing length set, so it passes every size. Set a length in the panel on the right.");
      if (+e.length_m > 0 && !+e.id_mm) extra.push("Inner diameter not set; 4.6 mm assumed.");
      return { title: `Transfer function of the tube ${a.label} → ${b.label}`, params, truth, extra, replaceable: true,
        spec: { kind: "tube", L: +e.length_m || 0, D: (+e.id_mm || 4.6) * 1e-3, Q, bends: +e.bends || 0, rh: rhIn } };
    }
    const n = item, T = TYPES[n.type] || TYPES.other, np = n.params;
    const k = path.nodes.indexOf(n), eIn = k > 0 ? path.edges[k - 1] : null;
    const rhIn = segmentsAlong(path, path.edges.length, edgeQ, true).rh;
    const Qin = eIn && edgeQ.get(eIn.id) ? edgeQ.get(eIn.id) / 60000 : null;
    const out = { title: `Transfer function of ${n.label}`, params, truth, extra, replaceable: true };
    if (n.type === "source") return { msg: "The aerosol source has no transfer function. Select a block downstream of it or a tube." };
    if (T.sim === "pass") return { msg: `${n.label}: modeled as passing every size unchanged for now, so its transfer function is 1 at all sizes.`, uploadOK: true, title: out.title };
    if (T.sim === "no") return { msg: `${n.label} is not simulated yet, so STREAM has no transfer function for it. You can upload a measured one and use it when probing.`, uploadOK: true, title: out.title };
    if (n.type === "impactor" || n.type === "cyclone") {
      params.impactor_d50 = (+np.d50_nm || 700) * 1e-9; params.impactor_slope = +np.steepness || 8;
      if (n.type === "impactor" && +np.nozzle_mm) params.impactor_W = +np.nozzle_mm * 1e-3; else delete params.impactor_W;
      params.impactor_Q = Qin || params.qa;
      if (truth.impactor === "none") truth.impactor = params.impactor_W ? "stk50" : "logistic";
      if (truth.impactor === "stk50" && !params.impactor_W) truth.impactor = "logistic";
      out.spec = { kind: "impactor", rh: rhIn };
    } else if (n.type === "neutralizer") { out.spec = { kind: "neutralizer", rh: rhIn }; out.replaceable = false; }
    else if (n.type === "dma") { out.spec = { kind: "dma", V, rh: rhIn }; out.replaceable = false; }
    else if (n.type === "cpc") {
      Object.assign(params, { cpc_d50: (+np.d50_nm || 7) * 1e-9, cpc_d0: (+np.d0_nm || 3) * 1e-9, cpc_tau: +np.tau_s || 0.6 });
      if (params.cpc_d0 >= params.cpc_d50) params.cpc_d0 = params.cpc_d50 * 0.5;
      out.spec = { kind: "cpc", rh: rhIn };
    } else if (n.type === "aps") out.spec = { kind: "aps", Q: (+np.flow_lpm || 1) / 60000, t: +np.sample_s || 20, d50lo: (+np.d50_lo_um || 0.6) * 1e-6, cut: (+np.cut_um || 15) * 1e-6, res: +np.res || 1.05, rh: rhIn };
    else if (n.type === "ops") { out.spec = { kind: "ops", o: CAT ? CAT.opsJob(np, n.label) : null, rh: rhIn }; if (!out.spec.o) return { msg: "Instrument catalog missing.", uploadOK: true, title: out.title }; }
    else if (n.type === "diluter") out.spec = { kind: "diluter", factor: Math.max(1, +np.factor || 1), rh: rhIn };
    else if (n.type === "dryer") {
      out.spec = { kind: "dryer", L: +np.length_m || 0, D: (+np.id_mm || 10) * 1e-3, Q: Qin || params.qa, rhIn, rhOut: Math.min(rhIn, (+np.rh_out_pct || 0) / 100), rh: rhIn };
      if ((+np.rh_out_pct || 0) / 100 > rhIn) extra.push(`The air entering is already drier (${Math.round(rhIn * 100)}% RH) than the dryer's outlet setting, so the dryer does not change the humidity.`);
    } else return { msg: `${n.label} has no transfer function yet.`, uploadOK: true, title: out.title };
    return out;
  }
  // What the probe already applies for this block (so an uploaded curve can replace it): the main curve, except
  // where the probe does not apply the model (APS efficiency, CPC curves other than exp_d50, pass-through blocks).
  function builtinApplied(item, isEdge, bs, job) {
    if (bs.msg) return null;
    if (!isEdge && (item.type === "aps" || item.type === "ops")) return null;
    if (!isEdge && item.type === "cpc" && bs.truth.cpc_eff !== "exp_d50") return null;
    const r = UI.engine().blockResponse({ params: bs.params, truth: bs.truth, custom: job.custom, block: bs.spec });
    return (r.series.find((s) => s.main) || r.series[0]).y;
  }
  // Uploaded curve on the engine's dry-size grid (nm). Outside the uploaded range returns null.
  function onGrid(u, xs) {
    const lx = u.x.map(Math.log);
    return xs.map((v) => {
      if (v < u.x[0] || v > u.x[u.x.length - 1]) return null;
      const t = Math.log(v); let i = 1; while (i < lx.length - 1 && lx[i] < t) i++;
      const f = lx[i] === lx[i - 1] ? 0 : (t - lx[i - 1]) / (lx[i] - lx[i - 1]);
      return u.y[i - 1] + f * (u.y[i] - u.y[i - 1]);
    });
  }
  // Product over the blocks on the probed path whose uploaded curve is switched on: uploaded / model.
  function uploadFactor(path, skipLast, edgeQ, baseParams, baseTruth, V, job) {
    const users = [];
    path.edges.forEach((e, j) => { if (e.userTF && e.userTF.use) users.push({ item: e, isEdge: true, sub: { nodes: path.nodes.slice(0, j + 2), edges: path.edges.slice(0, j + 1) } }); });
    path.nodes.forEach((n, k) => { if (skipLast && k === path.nodes.length - 1) return; if (n.userTF && n.userTF.use) users.push({ item: n, isEdge: false, sub: { nodes: path.nodes.slice(0, k + 1), edges: path.edges.slice(0, k) } }); });
    if (!users.length) return null;
    const xs = gridNm();
    const f = new Float64Array(xs.length).fill(1), names = [];
    users.forEach((u) => {
      const bs = blockSpec(u.item, u.isEdge, u.sub, edgeQ, baseParams, baseTruth, V);
      if (bs.replaceable === false) return;
      const base = builtinApplied(u.item, u.isEdge, bs, job), up = onGrid(u.item.userTF, xs);
      names.push(u.isEdge ? "a tube" : u.item.label);
      for (let i = 0; i < xs.length; i++) {
        if (up[i] == null) continue;
        const m = base ? base[i] : 1;
        f[i] *= m > 1e-9 ? Math.max(0, up[i]) / m : 0;
      }
    });
    return names.length ? { f, names } : null;
  }
  let GRID = null;
  function gridNm() { if (!GRID) { const r = UI.engine().blockResponse({ params: UI.readJob().params, truth: UI.state.cfg.truth, custom: {}, block: { kind: "diluter", factor: 1 } }); GRID = r.x; } return GRID; }

  let lastTF = null;
  function selectedItem() {
    const s = st.sel; if (!s) return null;
    return s.kind === "node" ? st.graph.nodes.find((x) => x.id === s.id) : st.graph.edges.find((x) => x.id === s.id);
  }
  function runTF(c) {
    const isEdge = c.sel.kind === "edge", item = selectedItem();
    const bs = blockSpec(item, isEdge, c.path, c.edgeQ, c.params, c.truth, c.V);
    lastTF = null;
    tfControls(item, bs);
    if (bs.msg) {
      if (item.userTF) { $("dg-tf-title").textContent = bs.title; $("dg-tf-empty").hidden = false; $("dg-tf-empty").textContent = bs.msg; $("dg-tf-body").hidden = false; drawTF(null, [], null, item); return; }
      tfHide(bs.msg); if (bs.uploadOK) { $("dg-tf-title").textContent = bs.title; $("dg-tf-body").hidden = false; $("dg-tflg").innerHTML = ""; $("dg-tfc").innerHTML = ""; $("dg-tfg").hidden = true; $("dg-tfnotes").innerHTML = ""; }
      return;
    }
    const r = UI.engine().blockResponse({ params: bs.params, truth: bs.truth, custom: c.job.custom, block: bs.spec });
    $("dg-tf-title").textContent = bs.title;
    $("dg-tf-empty").hidden = true; $("dg-tf-body").hidden = false;
    drawTF(r, bs.extra, bs.spec, item);
  }
  function tfControls(item, bs) {
    const has = !!(item && item.userTF);
    $("dg-tfrm").hidden = !has;
    $("dg-tfuse-wrap").hidden = !has || bs.replaceable === false;
    $("dg-tfuse").checked = has && !!item.userTF.use;
    $("dg-tfdl").hidden = !!bs.msg && !has;
    if (!has) { $("dg-tfmsg").textContent = ""; }
    else if (bs.replaceable === false) $("dg-tfmsg").textContent = `Uploaded: ${item.userTF.name} (shown for comparison; the probe keeps the model for this block).`;
    else $("dg-tfmsg").textContent = `Uploaded: ${item.userTF.name}`;
    $("dg-tfmsg").className = "formmsg";
  }
  const TF_COLORS = ["var(--s-b)", "var(--s-a)", "var(--s-mc)", "var(--s-truth)", "var(--ink-3)"];
  const fmtD = (v) => v < 1000 ? v.toFixed(v < 10 ? 1 : 0) + " nm" : (v / 1000).toFixed(2) + " µm";
  function drawTF(r, extra, spec, item) {
    const pctf = (v) => isFinite(v) ? (v >= 0.995 && v <= 1.005 ? "100%" : v < 0.001 && v > 0 ? "<0.1%" : `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%`) : "—";
    const xs = r ? r.x : gridNm();
    const series = r ? r.series.map((s, i) => ({ name: s.name, x: xs, y: Array.from(s.y), color: TF_COLORS[i % TF_COLORS.length], dash: !s.main && i > 0, width: s.main ? 2.25 : 1.5, at: (v) => UI.interpLog(xs, Array.from(s.y), v) })) : [];
    const u = item && item.userTF;
    if (u) series.push({ name: `Uploaded: ${u.name}`, x: u.x, y: u.y, color: "var(--s-truth)", width: 1.25, markers: u.x.length <= 60, at: (v) => (v < u.x[0] || v > u.x[u.x.length - 1]) ? NaN : UI.interpLog(u.x, u.y, v) });
    UI.legend($("dg-tflg"), series.map((s) => ({ name: s.name, color: s.color, cls: s.dash ? "dash" : "" })));
    const yMax = Math.max(r ? r.yMax || 1.05 : 1.05, u ? Math.max(...u.y) * 1.05 : 0);
    const yLabel = r ? r.yLabel : "Fraction";
    UI.drawChart($("dg-tfc"), {
      label: `${yLabel} against particle size`,
      x: { domain: [1, 20000], log: true, ticks: [1, 10, 100, 1000, 10000], title: spec && (spec.kind === "aps" || spec.kind === "impactor") ? "Dry particle size (nm); dashed: aerodynamic diameter" : "Dry particle size (nm)", fmt: fmtD },
      y: { domain: [0, yMax], log: false, ticks: UI.niceTicks(0, Math.min(yMax, Math.max(1, yMax / 1.05)), 5), title: yLabel, fmtv: pctf },
      series,
    });
    let gi = null, go = null;
    if (r && r.growth) {
      $("dg-tfg").hidden = false;
      gi = Array.from(r.growth.yIn); go = Array.from(r.growth.yOut);
      const gmax = Math.max(...gi, ...go, 1.1) * 1.05;
      const gs = [{ name: `Entering, ${Math.round(r.growth.rhIn * 100)}% RH`, x: xs, y: gi, color: "var(--s-a)", dash: true, at: (v) => UI.interpLog(xs, gi, v) },
        { name: `Leaving, ${Math.round(r.growth.rhOut * 100)}% RH`, x: xs, y: go, color: "var(--s-b)", at: (v) => UI.interpLog(xs, go, v) }];
      UI.legend($("dg-tfglg"), gs.map((s) => ({ name: s.name, color: s.color, cls: s.dash ? "dash" : "" })));
      UI.drawChart($("dg-tfgc"), { label: "Hygroscopic growth factor entering and leaving the dryer",
        x: { domain: [1, 20000], log: true, ticks: [1, 10, 100, 1000, 10000], title: "Dry particle size (nm)", fmt: fmtD },
        y: { domain: [1, gmax], log: false, ticks: UI.niceTicks(1, gmax, 4), title: "Growth factor (wet / dry size)", fmtv: (v) => "×" + v.toFixed(2) }, series: gs });
    } else $("dg-tfg").hidden = true;
    const notes = r ? r.notes.concat(extra) : [];
    if (u && u.use) notes.push("The uploaded curve replaces the model for this block when you probe at or after it. Outside its size range the model is used.");
    if (r) notes.push("Curves use the Truth column of the model ledger. Change a model there to see how the block's response changes.");
    $("dg-tfnotes").innerHTML = notes.map((t) => `<li>${esc(t)}</li>`).join("");
    // keep for download
    const cols = [["dry_diameter_nm", xs]];
    if (r) r.series.forEach((s) => cols.push([s.name, Array.from(s.y)]));
    if (gi) { cols.push([`growth_factor_in_${Math.round(r.growth.rhIn * 100)}pctRH`, gi], [`growth_factor_out_${Math.round(r.growth.rhOut * 100)}pctRH`, go]); }
    if (u) { const ug = onGrid(u, xs); cols.push([`uploaded_${u.name}`, ug]); }
    lastTF = { title: $("dg-tf-title").textContent, cols, notes, yLabel };
  }

  // ------------------------------------------------------------ CSV in and out
  function csvCell(v) { if (v == null || (typeof v === "number" && !isFinite(v))) return ""; if (typeof v === "number") return +v.toPrecision(6) + ""; const s = String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }
  function toCSV(meta, cols) {
    const head = meta.map((m) => "# " + m.replace(/\n/g, " ")).join("\n");
    const n = Math.max(...cols.map((c) => c[1].length));
    const rows = [cols.map((c) => csvCell(c[0])).join(",")];
    for (let i = 0; i < n; i++) rows.push(cols.map((c) => csvCell(c[1][i])).join(","));
    return head + "\n" + rows.join("\n") + "\n";
  }
  function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "stream"; }
  function download(name, text) {
    const blob = new Blob([text], { type: "text/csv;charset=utf-8" }), url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1000);
  }
  function setupMeta() {
    const when = new Date().toISOString().replace(/\.\d+Z$/, "Z");
    const t = UI.state.cfg.truth, models = Object.entries(t).map(([k, v]) => `${k}=${v}`).join("; ");
    return [`STREAM (Simulator of Train Response for Evaluating Aerosol Measurements), unvalidated prototype`, `Exported ${when} from ${location.href.split("#")[0]}`, `Setup: ${st.source || "diagram"}`, `Truth models: ${models}`];
  }
  // Parses two numeric columns. Returns {x (nm, ascending), y, notes[]}.
  function parseTwoCol(text, kind) {
    const lines = text.split(/\r?\n/), x = [], y = [], notes = [];
    let um = false, pct = false, header = "";
    for (const raw of lines) {
      const line = raw.trim(); if (!line || line.startsWith("#")) continue;
      const parts = line.split(/[,;\t]|\s+/).map((v) => v.trim()).filter((v) => v !== "");
      const a = parseFloat(parts[0]), b = parseFloat(parts[1]);
      if (parts.length < 2 || !isFinite(a) || !isFinite(b)) { if (!x.length) header += " " + line.toLowerCase(); continue; }
      x.push(a); y.push(b);
    }
    if (x.length < 3) throw new Error("Couldn't find at least three rows with two numbers (diameter, value).");
    const hx = header.split(/[,;\t]/)[0] || header;
    if (/µm|um\b|micro/.test(hx)) { um = true; }
    if (kind === "tf" && /%|percent/.test(header)) pct = true;
    let pts = x.map((v, i) => [um ? v * 1000 : v, y[i]]).filter((p) => p[0] > 0).sort((p, q) => p[0] - q[0]);
    pts = pts.filter((p, i) => i === 0 || p[0] !== pts[i - 1][0]);
    if (!um && pts[pts.length - 1][0] < 50 && kind === "dist") notes.push("Diameters look small for nanometres; if they are micrometres, add µm to the header.");
    let ys = pts.map((p) => p[1]);
    if (kind === "tf") {
      const mx = Math.max(...ys);
      if (!pct && mx > 1.5 && mx <= 100.5) pct = true;
      if (pct) { ys = ys.map((v) => v / 100); notes.push("Values read as percent."); }
      if (Math.min(...ys) < 0) notes.push("Negative values set to zero when probing.");
    }
    if (um) notes.push("Diameters read as µm.");
    return { x: pts.map((p) => p[0]), y: ys, notes };
  }
  $("dg-tfdl").addEventListener("click", () => {
    if (!lastTF) return;
    download(`stream-tf-${slug(lastTF.title.replace(/^Transfer function of /, ""))}.csv`, toCSV(setupMeta().concat([lastTF.title, `Values: ${lastTF.yLabel}; x is dry particle size`], lastTF.notes), lastTF.cols));
    if (window.streamTrack) window.streamTrack("download-tf");
  });
  $("dg-tfup").addEventListener("change", async (ev) => {
    const f = ev.target.files[0]; ev.target.value = ""; const item = selectedItem(); if (!f || !item) return;
    try {
      const p = parseTwoCol(await f.text(), "tf");
      item.userTF = { name: f.name.replace(/\.[^.]+$/, "").slice(0, 60), x: p.x, y: p.y, use: false };
      changedData(); runProbe();
      $("dg-tfmsg").textContent = `Uploaded ${p.x.length} points from ${f.name}.${p.notes.length ? " " + p.notes.join(" ") : ""}`; $("dg-tfmsg").className = "formmsg ok";
      if (window.streamTrack) window.streamTrack("upload-tf");
    } catch (err) { $("dg-tfmsg").textContent = err.message; $("dg-tfmsg").className = "formmsg err"; }
  });
  $("dg-tfuse").addEventListener("change", () => { const item = selectedItem(); if (item && item.userTF) { item.userTF.use = $("dg-tfuse").checked; changedData(); scheduleProbe(); } });
  $("dg-tfrm").addEventListener("click", () => { const item = selectedItem(); if (item) { delete item.userTF; changedData(); scheduleProbe(); } });
  $("dg-pdl").addEventListener("click", () => {
    if (!lastProbe) return;
    download(`stream-probe-${slug(lastProbe.title.replace(/^Probe at (the )?/, ""))}.csv`, toCSV(setupMeta().concat([lastProbe.title], lastProbe.meta), lastProbe.cols));
    if (window.streamTrack) window.streamTrack("download-probe");
  });
  // Uploaded data change the diagram's content but not its structure: mark it for saving without asking to re-apply.
  function changedData() { st.dirty = true; }
  $("dg-pv").addEventListener("input", scheduleProbe);
  UI.onRun.push(scheduleProbe);

  // ------------------------------------------------------------ measured data attached to a block or tube
  // Each block or tube can carry several measurements (item.meas). Every kind is compared with what the
  // simulation gives at the same point:
  //   curve   efficiency or penetration against size, for a stated test aerosol -> the block's model for that aerosol
  //   dist    size distribution (one or many times)       -> the probe here; at an instrument also the fit panel
  //   ts      number concentration over time               -> the probe's number concentration here
  //   current electrometer current over time              -> converted to number, as ts
  //   chan    raw channel counts of an optical counter      -> the simulated counts per channel
  //   scan    raw DMA scan (CPC after a DMA)                -> inverted in Results with assumptions A and B
  const MKINDS = {
    curve: { label: "Efficiency or penetration curve against size",
      fmt: "Two columns: diameter (nm; write µm in the header if micrometres) and the fraction counted or passed (0–1, or %). Describe the test aerosol above so the model is run for the same particles. Add one file per test aerosol." },
    dist: { label: "Size distribution",
      fmt: "Either two columns, diameter and value, or a table with one row per time and one column per size bin (bin diameters in the header row). Values can be dN/dlogDp or concentration per bin; rows are averaged. Diameters in nm unless the header says µm." },
    ts: { label: "Number concentration over time",
      fmt: "Two columns: time (seconds, hh:mm:ss, or date and time) and number concentration in cm⁻³ (per litre if the header says /L)." },
    current: { label: "Electrometer current over time",
      fmt: "Two columns: time and current (fA unless the header says pA, nA or A). Converted to number concentration with the flow above, assuming one charge per particle." },
    chan: { label: "Raw channel counts",
      fmt: "One row per channel: channel number and counts, or just counts in channel order, for one sample of the length set on this block." },
    scan: { label: "Raw DMA scan (CPC counts over the scan)",
      fmt: "Two columns: time from the start of the up-scan (s) and CPC counts per record (concentrations if the header says cm-3). Inverted in Results with assumptions A and B." },
  };
  const TEST_AEROSOLS = [
    { key: "psl", name: "PSL spheres", rho: 1050, chi: 1, n: 1.59, k: 0 },
    { key: "oleic", name: "Oleic acid", rho: 895, chi: 1, n: 1.46, k: 0 },
    { key: "dehs", name: "DEHS", rho: 912, chi: 1, n: 1.45, k: 0 },
    { key: "as", name: "Ammonium sulfate", rho: 1770, chi: 1.03, n: 1.53, k: 0 },
    { key: "nacl", name: "Sodium chloride", rho: 2165, chi: 1.08, n: 1.54, k: 0 },
    { key: "custom", name: "", rho: 1000, chi: 1, n: 1.5, k: 0 },
  ];
  const M_COLORS = ["var(--s-a)", "var(--s-b)", "var(--s-mc)", "var(--s-truth)", "var(--ink-3)"];
  let lastCtx = null, lastProbeR = null, measFor = null;

  function measOf(item) {
    if (!item) return [];
    if (item.exp && !item.meas) { item.meas = [Object.assign({ id: nid(), kind: "dist", rows: 1, weight: "dN/dlogDp" }, item.exp)]; delete item.exp; }
    return item.meas || (item.meas = []);
  }
  const measDist = (item) => measOf(item).find((m) => m.kind === "dist") || null;
  function hasDmaUpstream(n) { const p = findPath(st.graph, (x) => x.id === n.id); return !!(p && p.nodes.some((x) => x.type === "dma")); }
  function kindsFor(item, isEdge) {
    if (isEdge) return ["curve", "dist", "ts"];
    if (item.type === "source") return ["dist", "ts"];
    const k = ["curve", "dist", "ts"];
    if (item.type === "cpc" && hasDmaUpstream(item)) k.push("scan");
    if (item.type === "ops") k.push("chan");
    if (item.type === "electrometer") k.push("current");
    return k;
  }

  // ---- reading files
  const NUM_RE = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;
  function numOf(c) { const s = String(c).trim().replace(/^[<>≥≤]/, "").replace(/\s*(nm|µm|um)$/i, ""); return NUM_RE.test(s) ? parseFloat(s) : NaN; }
  function timeOf(c) {
    const s = String(c).trim();
    let m = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}(?:\.\d+)?))?\s*([ap]\.?m\.?)?$/i);
    if (m) { let h = +m[1]; if (m[4]) { const pm = /p/i.test(m[4]); if (h === 12) h = pm ? 12 : 0; else if (pm) h += 12; } return h * 3600 + (+m[2]) * 60 + (+m[3] || 0); }
    if (/^\d{4}-\d{2}-\d{2}([T ]\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/.test(s)) { const t = Date.parse(s.replace(" ", "T")); return isFinite(t) ? t / 1000 : null; }
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:[ T]+(.+))?$/);
    if (m) { const y = m[3].length === 2 ? 2000 + +m[3] : +m[3]; const d = Date.UTC(y, +m[1] - 1, +m[2]) / 1000; if (!m[4]) return d; const tt = timeOf(m[4]); return tt == null ? null : d + tt; }
    return null;
  }
  const isDateOnly = (c) => /^(\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{2,4})$/.test(String(c).trim());
  function readGrid(text) {
    const all = text.split(/\r?\n/), comments = all.filter((l) => /^\s*#/.test(l)).join(" ").toLowerCase();
    const lines = all.filter((l) => l.trim() && !/^\s*#/.test(l));
    const sample = lines.slice(0, 30).join("\n");
    const delim = sample.includes("\t") ? "\t" : sample.includes(",") ? "," : sample.includes(";") ? ";" : null;
    const rows = lines.map((l) => (delim ? l.split(delim) : l.trim().split(/\s+/)).map((c) => c.trim().replace(/^"(.*)"$/, "$1")));
    return { rows, comments };
  }
  const isValue = (c) => isFinite(numOf(c)) || timeOf(c) != null;
  function dataStart(rows, minCols) { return rows.findIndex((r) => r.length >= minCols && isValue(r[0]) && r.slice(1).some((c) => isFinite(numOf(c)))); }
  function headText(rows, first, comments) { return (rows.slice(0, Math.max(first, 0)).map((r) => r.join(" ")).join(" ") + " " + comments).toLowerCase(); }

  function parseDist(text, opts, item) {
    const { rows, comments } = readGrid(text), notes = [];
    // a header row of increasing bin diameters means one row per time
    let hi = -1, cols = [];
    for (let i = 0; i < rows.length && hi < 0; i++) {
      const idx = [], vals = [];
      rows[i].forEach((c, j) => { const v = numOf(c); if (isFinite(v) && v > 0) { idx.push(j); vals.push(v); } });
      let run = [];
      for (let a = 0; a < idx.length; a++) { if (run.length && !(vals[a] > vals[a - 1] && idx[a] === idx[a - 1] + 1)) { if (run.length >= 5) break; run = []; } run.push(a); }
      const textCells = rows[i].some((c) => c && !isValue(c));
      if (run.length >= 5 && (textCells || i === 0) && rows.slice(i + 1).some((r) => r.length >= idx[run[run.length - 1]])) { hi = i; cols = run.map((a) => ({ j: idx[a], d: vals[a] })); }
    }
    let x, y, nrows = 1, header;
    if (hi >= 0) {
      header = headText(rows, hi + 1, comments);
      const data = rows.slice(hi + 1).filter((r) => cols.filter((c) => isFinite(numOf(r[c.j] || ""))).length >= cols.length / 2);
      if (!data.length) throw new Error("Found the size-bin header but no rows of values under it.");
      x = cols.map((c) => c.d);
      y = cols.map((c) => { const v = data.map((r) => numOf(r[c.j] || "")).filter(isFinite); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN; });
      nrows = data.length;
      if (nrows > 1) notes.push(`Averaged ${nrows} rows.`);
    } else {
      const first = dataStart(rows, 2);
      if (first < 0) throw new Error("Couldn't find rows of diameter and value, or a header row of bin diameters.");
      header = headText(rows, first, comments);
      const data = rows.slice(first).filter((r) => isFinite(numOf(r[0])) && isFinite(numOf(r[1])));
      const three = data.length && data.every((r) => r.length >= 3 && isFinite(numOf(r[2])) && numOf(r[1]) > numOf(r[0]));
      x = data.map((r) => three ? Math.sqrt(numOf(r[0]) * numOf(r[1])) : numOf(r[0]));
      y = data.map((r) => numOf(three ? r[2] : r[1]));
      if (three) notes.push("Read as lower edge, upper edge, value.");
    }
    if (x.length < 3) throw new Error("Need at least three size bins.");
    // units
    let um = opts.units === "um" || (opts.units !== "nm" && /µm|\bum\b|micron/.test(header));
    if (!um && opts.units !== "nm" && item && (item.type === "aps" || item.type === "ops") && Math.max(...x) < 50) { um = true; notes.push("Diameters below 50 read as µm for this instrument; choose nm above if not."); }
    else if (um) notes.push("Diameters read as µm.");
    if (um) x = x.map((v) => v * 1000);
    const ord = x.map((v, i) => i).sort((a, b) => x[a] - x[b]);
    x = ord.map((i) => x[i]); y = ord.map((i) => y[i]);
    // weighting
    if (/d\s*[svm]\s*\/\s*dlog/.test(header) && opts.weight === "auto") throw new Error("This looks like a surface, volume or mass distribution. Upload number (dN/dlogDp or counts per bin), or choose the weighting above.");
    let perBin = opts.weight === "dN" || (opts.weight === "auto" && !/dlog|d\s*log|\/\s*dlog/.test(header) && /\bdn\b|count|conc|#\/cm|cm-3|cm⁻³/.test(header));
    if (perBin) {
      const e = x.map((v, i) => (i === 0 ? v / Math.sqrt(x[1] / v) : Math.sqrt(x[i - 1] * v))); e.push(x[x.length - 1] * Math.sqrt(x[x.length - 1] / x[x.length - 2]));
      y = y.map((v, i) => v / Math.log10(e[i + 1] / e[i]));
      notes.push("Values read as concentration per bin and converted to dN/dlogDp.");
    } else if (opts.weight === "auto" && !/dlog/.test(header)) notes.push("Values read as dN/dlogDp (cm⁻³); choose per bin above if they are not.");
    return { x, y: y.map((v) => (isFinite(v) ? Math.max(v, 0) : NaN)), rows: nrows, weight: "dN/dlogDp", notes };
  }
  function parseSeries(text, kind, opts) {
    const { rows, comments } = readGrid(text), notes = [];
    const first = dataStart(rows, 2);
    if (first < 0) throw new Error("Couldn't find rows of time and value.");
    const header = headText(rows, first, comments);
    const t = [], y = [];
    let clock = false;
    rows.slice(first).forEach((r) => {
      let tt = null, j = 1;
      if (isDateOnly(r[0]) && r.length > 2 && timeOf(r[1]) != null && !isFinite(numOf(r[1]))) { tt = timeOf(r[0]) + timeOf(r[1]); j = 2; clock = true; }
      else if (isFinite(numOf(r[0]))) tt = numOf(r[0]);
      else { tt = timeOf(r[0]); clock = clock || tt != null; }
      const v = numOf(r[j] || "");
      if (tt != null && isFinite(v)) { t.push(tt); y.push(v); }
    });
    if (t.length < 2) throw new Error("Need at least two rows of time and value.");
    for (let i = 1; i < t.length; i++) if (clock && t[i] < t[i - 1] - 43200) for (let k = i; k < t.length; k++) t[k] += 86400;   // past midnight
    const t0 = t[0]; const ts = t.map((v) => v - t0);
    let scale = 1;
    if (kind === "ts") {
      const perL = opts.units === "L" || (opts.units === "auto" && /\/\s*l\b|per\s*l(it(er|re))?\b|#\/l\b/.test(header));
      if (perL) { scale = 1e-3; notes.push("Read as per litre, converted to cm⁻³."); }
    } else {
      const u = opts.units !== "auto" ? opts.units : /\bna\b|\(na\)|nanoamp/.test(header) ? "nA" : /\bpa\b|\(pa\)|picoamp/.test(header) ? "pA" : /\(a\)|\bamps?\b|\bampere/.test(header) && !/fa|pa|na/.test(header) ? "A" : "fA";
      scale = { fA: 1e-15, pA: 1e-12, nA: 1e-9, A: 1 }[u];
      if (opts.units === "auto") notes.push(`Current read in ${u}.`);
    }
    return { t: ts, y: y.map((v) => v * scale), clock, notes };
  }
  function parseChannels(text) {
    const { rows } = readGrid(text);
    const first = rows.findIndex((r) => r.length && isFinite(numOf(r[0])));
    if (first < 0) throw new Error("Couldn't find rows of channel counts.");
    const data = rows.slice(first).filter((r) => r.length && isFinite(numOf(r[0])));
    let y;
    if (data.every((r) => r.length >= 3 && numOf(r[1]) > numOf(r[0]) && isFinite(numOf(r[2])))) y = data.map((r) => numOf(r[2]));
    else if (data.every((r) => r.length >= 2 && isFinite(numOf(r[1])))) { const ord = data.slice().sort((a, b) => numOf(a[0]) - numOf(b[0])); y = ord.map((r) => numOf(r[1])); }
    else y = data.map((r) => numOf(r[0]));
    if (y.length < 2) throw new Error("Need at least two channels.");
    return { y };
  }

  // ---- aerodynamic diameter of a particle (nm) for a test aerosol: Stokes regime, slip after Kim et al. (2005)
  function daOf(dnm, rho, chi, T) {
    const lam = 67.3 * ((T || 296.15) / 296.15), cc = (d) => { const kn = 2 * lam / d; return 1 + kn * (1.165 + 0.483 * Math.exp(-0.997 / kn)); };
    let da = dnm * Math.sqrt(rho / 1000);
    for (let i = 0; i < 30; i++) da = dnm * Math.sqrt(rho * cc(dnm) / (1000 * chi * cc(da)));
    return da;
  }
  const interpLogX = (X, Y, v) => { if (!(v >= X[0] && v <= X[X.length - 1])) return NaN; let i = 1; while (i < X.length - 1 && X[i] < v) i++; const f = X[i] === X[i - 1] ? 0 : Math.log(v / X[i - 1]) / Math.log(X[i] / X[i - 1]); return Y[i - 1] + f * (Y[i] - Y[i - 1]); };
  function d50(X, Y) {
    for (let i = 1; i < X.length; i++) {
      const a = Y[i - 1] - 0.5, b = Y[i] - 0.5;
      if (isFinite(a) && isFinite(b) && a * b <= 0 && a !== b) return Math.exp(Math.log(X[i - 1]) + (a / (a - b)) * Math.log(X[i] / X[i - 1]));
    }
    return NaN;
  }
  // model curve of the selected block for a measured curve's test aerosol, against the curve's kind of diameter
  function curveModel(m, item) {
    const c = lastCtx; if (!c) return { msg: "Connect this point to an aerosol source to compare with the model." };
    const bs = blockSpec(item, c.sel.kind === "edge", c.path, c.edgeQ, c.params, c.truth, c.V);
    if (bs.msg) return { msg: bs.msg };
    const a = m.aerosol;
    const params = Object.assign({}, bs.params, { rho: a.rho, chi: a.chi, n_re: a.n, n_im: a.k, kappa: 0 });
    const truth = Object.assign({}, bs.truth, { shape: a.chi > 1 ? "chi" : "sphere" });
    const spec = Object.assign({}, bs.spec, { rh: 0 });
    if (spec.kind === "dryer") { spec.rhIn = 0; spec.rhOut = 0; }
    const r = UI.engine().blockResponse({ params, truth, custom: c.job.custom, block: spec });
    const main = r.series.find((s) => s.main) || r.series[0];
    const x = Array.from(r.x), y = Array.from(main.y);
    return { x: m.xType === "aerodynamic" ? x.map((d) => daOf(d, a.rho, a.chi, c.params.T)) : x, y, name: main.name, yLabel: r.yLabel };
  }

  // ---- adding and removing
  function optsHTML(kind, item, isEdge) {
    const f = (id, label, html) => `<label class="fl"><span>${label}</span>${html}</label>`;
    if (kind === "curve") {
      const aero = !isEdge && ["aps", "impactor", "cyclone"].includes(item.type);
      return f("dm-preset", "Test aerosol", `<select id="dm-preset">${TEST_AEROSOLS.map((t) => `<option value="${t.key}">${t.key === "custom" ? "Other" : esc(t.name)}</option>`).join("")}</select>`)
        + f("dm-aer", "Name", `<input type="text" id="dm-aer" value="PSL spheres">`)
        + f("dm-rho", "Density (kg/m³)", `<input type="number" id="dm-rho" value="1050" min="100" step="10">`)
        + f("dm-chi", "Shape factor χ", `<input type="number" id="dm-chi" value="1" min="1" step="0.01">`)
        + f("dm-n", "Refractive index", `<input type="number" id="dm-n" value="1.59" min="1" step="0.01">`)
        + f("dm-k", "Absorption (imaginary)", `<input type="number" id="dm-k" value="0" min="0" step="0.001">`)
        + f("dm-xt", "Diameter in the file", `<select id="dm-xt"><option value="particle"${aero ? "" : " selected"}>Particle (volume-equivalent) diameter</option><option value="aerodynamic"${aero ? " selected" : ""}>Aerodynamic diameter</option></select>`);
    }
    if (kind === "dist") return f("dm-u", "Diameters", `<select id="dm-u"><option value="auto">From the header</option><option value="nm">nm</option><option value="um">µm</option></select>`)
      + f("dm-w", "Values", `<select id="dm-w"><option value="auto">From the header</option><option value="dNdlog">dN/dlogDp (cm⁻³)</option><option value="dN">Concentration per bin (cm⁻³)</option></select>`);
    if (kind === "ts") return f("dm-tu", "Units", `<select id="dm-tu"><option value="auto">From the header</option><option value="cm3">cm⁻³</option><option value="L">per litre</option></select>`);
    if (kind === "current") {
      const eIn = !isEdge && st.graph.edges.find((e) => e.to === item.id), q = (eIn && +eIn.flow_lpm) || 1.5;
      return f("dm-q", "Flow through it (L/min)", `<input type="number" id="dm-q" value="${q}" min="0.01" step="0.1">`)
        + f("dm-iu", "Current", `<select id="dm-iu"><option value="auto">From the header</option><option value="fA">fA</option><option value="pA">pA</option><option value="nA">nA</option><option value="A">A</option></select>`);
    }
    return "";
  }
  function measControls(item, isEdge) {
    const key = item ? (isEdge ? "e:" : "n:") + item.id : null;
    if (key === measFor) return;
    measFor = key;
    $("dg-mmsg").textContent = "";
    if (!item) return;
    const kinds = kindsFor(item, isEdge);
    $("dg-mkind").innerHTML = kinds.map((k) => `<option value="${k}">${MKINDS[k].label}</option>`).join("");
    showOpts();
  }
  function showOpts() {
    const item = selectedItem(), isEdge = st.sel && st.sel.kind === "edge", kind = $("dg-mkind").value;
    if (!item) return;
    $("dg-mopts").innerHTML = optsHTML(kind, item, isEdge);
    $("dg-mfmt").textContent = MKINDS[kind] ? MKINDS[kind].fmt : "";
    const pre = $("dm-preset");
    if (pre) pre.addEventListener("change", () => {
      const t = TEST_AEROSOLS.find((a) => a.key === pre.value); if (!t) return;
      if (t.key !== "custom") $("dm-aer").value = t.name; else { $("dm-aer").value = ""; $("dm-aer").focus(); }
      $("dm-rho").value = t.rho; $("dm-chi").value = t.chi; $("dm-n").value = t.n; $("dm-k").value = t.k;
    });
  }
  $("dg-mkind").addEventListener("change", showOpts);
  const val = (id, d) => { const el = $(id); return el ? el.value : d; };
  $("dg-mfile").addEventListener("change", async (ev) => {
    const f = ev.target.files[0]; ev.target.value = ""; const item = selectedItem(); if (!f || !item) return;
    const kind = $("dg-mkind").value, isEdge = st.sel.kind === "edge", name = f.name.replace(/\.[^.]+$/, "").slice(0, 60);
    const say = (t, bad) => { $("dg-mmsg").textContent = t; $("dg-mmsg").className = "formmsg " + (bad ? "err" : "ok"); };
    try {
      if (f.size > 5e6) throw new Error("That file is over 5 MB. Upload a shorter period or fewer columns.");
      const text = await f.text(), list = measOf(item);
      if (list.length >= 8) throw new Error("This point already has 8 sets of measured data. Remove one first.");
      let m, extra = "";
      if (kind === "curve") {
        const p = parseTwoCol(text, "tf"), xt = val("dm-xt", "particle");
        let x = p.x;
        if (!/µm|um\b|micro/i.test(text.split(/\r?\n/).slice(0, 5).join(" ")) && Math.max(...x) < 50 && (xt === "aerodynamic" || (!isEdge && item.type === "aps"))) { x = x.map((v) => v * 1000); p.notes.push("Diameters below 50 read as µm."); }
        const rho = +val("dm-rho", 1000), chi = Math.max(1, +val("dm-chi", 1)), n = Math.max(1, +val("dm-n", 1.5)), k = Math.max(0, +val("dm-k", 0));
        if (!(rho > 0)) throw new Error("Enter the test aerosol's density.");
        const aer = (val("dm-aer", "") || "").trim().slice(0, 40) || "Test aerosol";
        m = { kind, name, x, y: p.y, xType: xt, aerosol: { name: aer, rho, chi, n, k } };
        extra = p.notes.join(" ");
      } else if (kind === "dist") {
        const p = parseDist(text, { units: val("dm-u", "auto"), weight: { dNdlog: "dNdlog", dN: "dN" }[val("dm-w", "auto")] || "auto" }, isEdge ? null : item);
        list.filter((x) => x.kind === "dist").forEach((x) => list.splice(list.indexOf(x), 1));     // one distribution per point
        m = { kind, name, x: p.x, y: p.y, rows: p.rows, weight: p.weight };
        extra = p.notes.join(" ");
        if (!isEdge && (item.type === "aps" || item.type === "ops" || (item.type === "cpc" && hasDmaUpstream(item)))) {
          const e = p.x.map((v, i) => (i === 0 ? v / Math.sqrt(p.x[1] / v) : Math.sqrt(p.x[i - 1] * v))); e.push(p.x[p.x.length - 1] * Math.sqrt(p.x[p.x.length - 1] / p.x[p.x.length - 2]));
          const to = UI.fitAttach(item.type === "cpc" ? "smps" : item.type, item.label, { lo: e.slice(0, -1).map((v) => v * 1e-9), hi: e.slice(1).map((v) => v * 1e-9), y: p.y, file: f.name, fromDiagram: m.id });
          if (to) { m.fit = true; extra += ` Also added to "Find the aerosol" as ${to}.`; }
        }
      } else if (kind === "ts" || kind === "current") {
        const p = parseSeries(text, kind, { units: kind === "ts" ? ({ cm3: "cm3", L: "L" }[val("dm-tu", "auto")] || "auto") : val("dm-iu", "auto") });
        m = { kind, name, t: p.t, y: p.y };
        if (kind === "current") { m.q_lpm = Math.max(0.001, +val("dm-q", 1.5)); }
        extra = p.notes.join(" ");
      } else if (kind === "chan") {
        m = { kind, name, y: parseChannels(text).y };
      } else if (kind === "scan") {
        const s = UI.parseScan(text, f.name);
        list.filter((x) => x.kind === "scan").forEach((x) => list.splice(list.indexOf(x), 1));
        m = { kind, name, scan: s };
        UI.setMeasured(s);
        extra = "Results now show the inversions of this scan.";
      }
      m.id = nid();
      list.push(m);
      changedData(); runProbe();
      say(`Added ${name}.${extra ? " " + extra : ""}`);
      if (window.streamTrack) window.streamTrack("upload-measured-" + kind);
    } catch (err) { say(err.message || "Couldn't read that file.", true); }
  });
  function removeMeas(item, id) {
    const list = measOf(item), m = list.find((x) => x.id === id); if (!m) return;
    list.splice(list.indexOf(m), 1);
    if (m.kind === "scan") UI.setMeasured(null);
    if (m.fit) UI.fitAttach(item.type === "cpc" ? "smps" : item.type, item.label, null);
    if (item.userTF && item.userTF.fromMeas === id) delete item.userTF;
    changedData(); runProbe();
  }
  function useCurve(item, m) {
    if (item.userTF && item.userTF.fromMeas === m.id) { delete item.userTF; changedData(); runProbe(); return; }
    let x = m.x;
    if (m.xType === "aerodynamic") {      // to particle size for the setup aerosol
      const p = lastCtx ? lastCtx.params : UI.readJob().params, chi = UI.state.cfg.truth.shape === "chi" ? Math.max(1, p.chi || 1) : 1;
      const g = gridNm(), da = g.map((d) => daOf(d, p.rho, chi, p.T));
      x = m.x.map((v) => interpLogX(da, g, v));
    }
    const pts = x.map((v, i) => [v, m.y[i]]).filter((q) => isFinite(q[0]));
    if (pts.length < 2) return;
    item.userTF = { name: `${m.name} (${m.aerosol.name})`, x: pts.map((q) => q[0]), y: pts.map((q) => q[1]), use: true, fromMeas: m.id };
    changedData(); runProbe();
  }
  $("dg-mlist").addEventListener("click", (e) => {
    const item = selectedItem(); if (!item) return;
    const rm = e.target.closest("[data-mrm]"), use = e.target.closest("[data-muse]");
    if (rm) { if (rm.dataset.confirm !== "1") { rm.dataset.confirm = "1"; rm.textContent = "Confirm remove"; return; } removeMeas(item, rm.dataset.mrm); }
    if (use) { const m = measOf(item).find((x) => x.id === use.dataset.muse); if (m) useCurve(item, m); }
  });

  // ---- showing the comparisons
  const fmtN = (v) => !isFinite(v) ? "—" : v >= 100 ? Math.round(v).toLocaleString() : v >= 1 ? v.toFixed(1) : v.toPrecision(2);
  const stat = (label, v, sub) => `<div class="st cmp"><span>${label}</span><b>${v}</b>${sub ? `<small>${sub}</small>` : ""}</div>`;
  function measSummary(m) {
    if (m.kind === "curve") return `${m.x.length} points · ${esc(m.aerosol.name)}, ${m.aerosol.rho} kg/m³${m.aerosol.chi > 1 ? `, χ ${m.aerosol.chi}` : ""}, n ${m.aerosol.n} · against ${m.xType === "aerodynamic" ? "aerodynamic" : "particle"} diameter`;
    if (m.kind === "dist") return `${m.x.length} bins, ${fmtD(m.x[0])}–${fmtD(m.x[m.x.length - 1])}${m.rows > 1 ? `, mean of ${m.rows} rows` : ""} · on the probe chart above${m.fit ? " and in Find the aerosol" : ""}`;
    if (m.kind === "ts" || m.kind === "current") return `${m.t.length} records over ${fmtDur(m.t[m.t.length - 1])}${m.kind === "current" ? ` · flow ${m.q_lpm} L/min` : ""}`;
    if (m.kind === "chan") return `${m.y.length} channels, ${Math.round(m.y.reduce((a, b) => a + (b || 0), 0)).toLocaleString()} counts`;
    if (m.kind === "scan") return `${m.scan.t.length} records · inverted in Results`;
    return "";
  }
  const fmtDur = (s) => s >= 7200 ? (s / 3600).toFixed(1) + " h" : s >= 120 ? (s / 60).toFixed(0) + " min" : s.toFixed(0) + " s";
  function renderMeas() {
    const box = $("dg-meas"), item = selectedItem(), isEdge = st.sel && st.sel.kind === "edge";
    box.hidden = !item;
    measControls(item, isEdge);
    if (!item) return;
    $("dg-meas-title").textContent = `Measured data at ${isEdge ? "this tube" : esc(item.label)}`;
    const list = measOf(item);
    $("dg-mlist").innerHTML = list.length ? list.map((m) => `<div class="mi"><div><b>${esc(m.name)}</b> <small>${MKINDS[m.kind].label}</small><br><small>${measSummary(m)}</small></div>
      <span style="display:flex;gap:6px">${m.kind === "curve" ? `<button type="button" class="small" data-muse="${m.id}">${item.userTF && item.userTF.fromMeas === m.id ? "Stop using in the probe" : "Use in place of the model"}</button>` : ""}<button type="button" class="small" data-mrm="${m.id}">Remove</button></span></div>`).join("")
      : `<p class="delta">No measured data here yet. Add a file below; STREAM compares it with the simulation at this point.</p>`;
    const out = $("dg-mout"); out.innerHTML = "";
    // efficiency and penetration curves, grouped by the kind of diameter
    ["particle", "aerodynamic"].forEach((xt) => {
      const cs = list.filter((m) => m.kind === "curve" && m.xType === xt); if (!cs.length) return;
      const wrap = document.createElement("div"); out.appendChild(wrap);
      const series = [], rows = [], notes = [];
      let yLabel = "Fraction";
      cs.forEach((m, i) => {
        const col = M_COLORS[i % M_COLORS.length], mod = curveModel(m, item);
        series.push({ name: `${m.aerosol.name}: measured`, x: m.x, y: m.y, color: col, width: 1.25, markers: m.x.length <= 60, at: (v) => interpLogX(m.x, m.y, v) });
        if (mod.msg) { notes.push(mod.msg); return; }
        yLabel = mod.yLabel || yLabel;
        const ord = mod.x.map((v, k) => k).sort((a, b) => mod.x[a] - mod.x[b]), mx = ord.map((k) => mod.x[k]), my = ord.map((k) => mod.y[k]);
        const lo = m.x[0] / 3, hi = m.x[m.x.length - 1] * 3, keep = mx.map((v, k) => v >= lo && v <= hi);
        series.push({ name: `${m.aerosol.name}: model`, x: mx.filter((v, k) => keep[k]), y: my.filter((v, k) => keep[k]), color: col, dash: true, at: (v) => interpLogX(mx, my, v) });
        const diffs = m.x.map((v, k) => interpLogX(mx, my, v) - m.y[k]).filter(isFinite);
        const mad = diffs.length ? diffs.reduce((a, b) => a + Math.abs(b), 0) / diffs.length : NaN;
        const d50m = d50(m.x, m.y), d50s = d50(mx.filter((v) => v >= m.x[0] && v <= m.x[m.x.length - 1]).length ? mx : mx, my);
        rows.push(stat(`${esc(m.aerosol.name)}: 50% point`, `${isFinite(d50m) ? fmtD(d50m) : "—"} measured`, `model ${isFinite(d50s) ? fmtD(d50s) : "—"}${isFinite(d50m) && isFinite(d50s) ? ` (${d50s > d50m ? "+" : ""}${((d50s / d50m - 1) * 100).toFixed(0)}%)` : ""}`)
          + stat(`${esc(m.aerosol.name)}: model − measured`, isFinite(mad) ? `${(mad * 100).toFixed(1)} pts` : "—", `mean absolute difference over ${diffs.length} points`));
      });
      if (!isEdge && item.type === "aps" && xt === "aerodynamic" && cs.length > 1) notes.push("STREAM's APS efficiency against aerodynamic diameter does not depend on the particles, so every test aerosol gets the same model curve. Differences between your measured curves show what the model leaves out, such as particle shape or how well the particles are detected optically.");
      if (xt === "aerodynamic") notes.push("Model curves are converted to aerodynamic diameter for each test aerosol (Stokes regime, slip correction at the setup temperature and 1 atm).");
      notes.push("Each model curve uses the test aerosol's density, shape and refractive index, dry, with this block's settings and the Truth models.");
      wrap.innerHTML = `<h4>Efficiency or penetration against ${xt === "aerodynamic" ? "aerodynamic" : "particle"} diameter</h4><div class="legend"></div><div class="chart"></div><div class="dg-pstats">${rows.join("")}</div><ul class="dg-tfnotes">${notes.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>`;
      UI.legend(wrap.querySelector(".legend"), series.map((s) => ({ name: s.name, color: s.color, cls: s.dash ? "dash" : "" })));
      const xs = cs.flatMap((m) => m.x), xmin = Math.max(1, Math.min(...xs) / 2), xmax = Math.min(40000, Math.max(...xs) * 2);
      const ticks = [1, 3, 10, 30, 100, 300, 1000, 3000, 10000, 30000].filter((t) => t >= xmin && t <= xmax);
      const ymax = Math.max(1.05, ...cs.flatMap((m) => m.y).filter(isFinite).map((v) => v * 1.05));
      UI.drawChart(wrap.querySelector(".chart"), { label: `Measured and modelled ${yLabel.toLowerCase()}`,
        x: { domain: [xmin, xmax], log: true, ticks: ticks.length >= 2 ? ticks : [xmin, xmax], title: `${xt === "aerodynamic" ? "Aerodynamic" : "Particle"} diameter (nm)`, fmt: fmtD },
        y: { domain: [0, ymax], log: false, ticks: UI.niceTicks(0, Math.min(ymax, 1), 5), title: yLabel, fmtv: (v) => `${(v * 100).toFixed(0)}%` }, series });
    });
    // concentration and electrometer series
    list.filter((m) => m.kind === "ts" || m.kind === "current").forEach((m, i) => {
      const wrap = document.createElement("div"); out.appendChild(wrap);
      const r = lastProbeR, sim = r ? (r.dma ? r.dma.N : r.Nhere) : NaN;
      const N = m.kind === "current" ? m.y.map((I) => I / (1.602176634e-19 * m.q_lpm * 1000 / 60)) : m.y;
      const ok = N.filter(isFinite), mean = ok.reduce((a, b) => a + b, 0) / (ok.length || 1);
      const sd = Math.sqrt(ok.reduce((a, b) => a + (b - mean) * (b - mean), 0) / Math.max(1, ok.length - 1));
      const mins = m.t[m.t.length - 1] > 600, tx = m.t.map((v) => mins ? v / 60 : v);
      const series = [{ name: m.kind === "current" ? `${m.name} (from current)` : m.name, x: tx, y: N, color: M_COLORS[i % M_COLORS.length], width: 1.25, at: (v) => interpLin(tx, N, v) }];
      if (isFinite(sim)) series.push({ name: "Simulated here (steady)", x: [tx[0], tx[tx.length - 1]], y: [sim, sim], color: "var(--ink-3)", dash: true, at: () => sim });
      const ymax = Math.max(...ok, isFinite(sim) ? sim : 0) * 1.1 || 1;
      const notes = [];
      if (m.kind === "current") notes.push("Converted as N = I / (e · Q), assuming every particle carries one elementary charge. That holds after a DMA; for a neutralized or uncharged aerosol most particles carry no charge and are not seen.");
      if (r && r.dma) notes.push("A DMA is upstream, so the simulated value is for the probe's DMA voltage. Move the voltage slider in the probe to match the measurement.");
      if (!isFinite(sim)) notes.push("Connect this point to an aerosol source to compare with the simulation.");
      wrap.innerHTML = `<h4>${esc(m.name)}: number concentration over time</h4><div class="legend"></div><div class="chart"></div><div class="dg-pstats">${
        stat("Measured mean", `${fmtN(mean)} cm⁻³`, `variation ${mean > 0 ? Math.round(sd / mean * 100) : 0}% (1σ) over ${fmtDur(m.t[m.t.length - 1])}`)
        + stat("Simulated ÷ measured", isFinite(sim) && mean > 0 ? (sim / mean).toFixed(2) : "—", isFinite(sim) ? `${fmtN(sim)} cm⁻³ simulated here` : "")}</div><ul class="dg-tfnotes">${notes.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>`;
      UI.legend(wrap.querySelector(".legend"), series.map((s) => ({ name: s.name, color: s.color, cls: s.dash ? "dash" : "" })));
      UI.drawChart(wrap.querySelector(".chart"), { label: "Number concentration over time",
        x: { domain: [tx[0], Math.max(tx[tx.length - 1], tx[0] + 1e-9)], log: false, ticks: UI.niceTicks(tx[0], tx[tx.length - 1], 6), title: mins ? "Time from the first record (min)" : "Time from the first record (s)", fmt: (v) => v.toFixed(v < 10 ? 1 : 0) },
        y: { domain: [0, ymax], log: false, ticks: UI.niceTicks(0, ymax, 5), title: "Number concentration (cm⁻³)", fmtv: fmtN }, series });
    });
    // raw channel counts
    list.filter((m) => m.kind === "chan").forEach((m, i) => {
      const wrap = document.createElement("div"); out.appendChild(wrap);
      const lr = UI.getLastRun(), o = lr && lr.r.ops ? lr.r.ops.find((q) => q.name === item.label) : null;
      const sim = o ? Array.from(o.mean || o.counts) : null;
      const ch = m.y.map((v, k) => k + 1), series = [{ name: `${m.name}: measured`, x: ch, y: m.y, color: M_COLORS[i % M_COLORS.length], width: 1.25, markers: m.y.length <= 120, at: (v) => m.y[Math.round(v) - 1] }];
      const notes = [];
      if (sim) series.push({ name: "Simulated, mean counts", x: sim.map((v, k) => k + 1), y: sim, color: "var(--ink-3)", dash: true, at: (v) => sim[Math.round(v) - 1] });
      else notes.push("Run the simulation with this instrument in the diagram; its simulated counts per channel then appear here.");
      if (sim && sim.length !== m.y.length) notes.push(`The file has ${m.y.length} channels and the simulated instrument ${sim.length}. Check the channel count (and merge setting) on this block.`);
      const tm = m.y.reduce((a, b) => a + (b || 0), 0), ts = sim ? sim.reduce((a, b) => a + (b || 0), 0) : NaN;
      const pos = m.y.concat(sim || []).filter((v) => v > 0), ymax = Math.max(...pos, 1) * 2, ymin = Math.max(Math.min(...pos, ymax) / 2, 0.1);
      const dec = []; for (let e = Math.ceil(Math.log10(ymin)); e <= Math.floor(Math.log10(ymax)); e++) dec.push(Math.pow(10, e));
      wrap.innerHTML = `<h4>${esc(m.name)}: counts per channel</h4><div class="legend"></div><div class="chart"></div><div class="dg-pstats">${
        stat("Total counts", `${Math.round(tm).toLocaleString()} measured`, sim ? `${Math.round(ts).toLocaleString()} simulated` : "")
        + stat("Simulated ÷ measured", sim && tm > 0 ? (ts / tm).toFixed(2) : "—", "all channels")}</div><ul class="dg-tfnotes">${notes.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>`;
      UI.legend(wrap.querySelector(".legend"), series.map((s) => ({ name: s.name, color: s.color, cls: s.dash ? "dash" : "" })));
      UI.drawChart(wrap.querySelector(".chart"), { label: "Counts per channel",
        x: { domain: [0.5, Math.max(m.y.length, sim ? sim.length : 0) + 0.5], log: false, ticks: UI.niceTicks(1, Math.max(m.y.length, 2), 6), title: "Channel", fmt: (v) => String(Math.round(v)) },
        y: { domain: [ymin, ymax], log: true, ticks: dec.length >= 2 ? dec : [ymin, ymax], title: "Counts", fmtv: fmtN }, series });
    });
  }
  function interpLin(X, Y, v) { if (!(v >= X[0] && v <= X[X.length - 1])) return NaN; let i = 1; while (i < X.length - 1 && X[i] < v) i++; const f = X[i] === X[i - 1] ? 0 : (v - X[i - 1]) / (X[i] - X[i - 1]); return Y[i - 1] + f * (Y[i] - Y[i - 1]); }

  // ------------------------------------------------------------ used by the fit panel: put a fitted aerosol on the source block
  // ------------------------------------------------------------ forward analysis and back-calculation
  // Everything here is on the engine's dry-size grid, as dN/dlnDp (cm⁻³). Each block and tube has a transfer
  // function T(d) (outlet ÷ inlet); the user picks its model per block (item.fwd), Truth's by default.
  const FWD_KEYS = { tube: ["line_diff", "line_settle", "line_bend"], dryer: ["line_diff", "line_settle"], impactor: ["impactor"], cyclone: ["impactor"],
    neutralizer: ["charging", "charges"], dma: ["dma_tf", "dma_loss"], cpc: ["cpc_eff"], aps: ["aps_eff"] };
  const DETECTORS = ["cpc", "aps", "ops", "opc", "electrometer", "sensor"];
  const fwdKind = (item, isEdge) => (isEdge ? "tube" : item.type);
  function dmaVolts(n) { const dp = n.params, v1 = +dp.v_start || 10, v2 = +dp.v_end || 9500, f = ($("dg-pv") ? +$("dg-pv").value : 500) / 1000; return v1 * Math.pow(v2 / v1, f); }
  // the model set a block uses: Truth (or `all`, for every block alike), with the block's own choices on top
  // mode "back": the transfer function used going back (item.back), falling back to the forward choice
  const pickModel = (item, k, mode) => (mode === "back" && item.back && item.back[k]) || (item.fwd && item.fwd[k]) || null;
  function fwdCfg(item, isEdge, path, all, mode) {
    const cfg = Object.assign({}, all || UI.state.cfg.truth);
    if (all) return cfg;
    (FWD_KEYS[fwdKind(item, isEdge)] || []).forEach((k) => { const v = pickModel(item, k, mode); if (v) cfg[k] = v; });
    if (!isEdge && item.type === "dma") { const neu = path && path.nodes.find((x) => x.type === "neutralizer"); if (neu) ["charging", "charges"].forEach((k) => { const v = pickModel(neu, k, mode); if (v) cfg[k] = v; }); }
    return cfg;
  }
  // transfer function of one block or tube on the dry grid, and a short note on how it was found
  function fwdT(item, isEdge, path, edgeQ, job, all, props, mode) {
    const xs = gridNm(), ones = xs.map(() => 1);
    const cfg = fwdCfg(item, isEdge, path, all, mode);
    const params = Object.assign({}, job.params, props || {}, { rh_src: (+path.nodes[0].params.rh_pct || 0) / 100, segments: null });
    let V = null;
    if (!isEdge && item.type === "dma") {
      const dp = item.params; V = dmaVolts(item);
      Object.assign(params, { qsh: (+dp.sheath_lpm || 3) / 60000, qa: (+dp.aerosol_lpm || 0.3) / 60000, r2: dp.column === "nano" ? 19.05e-3 : 19.61e-3, L: dp.column === "nano" ? 0.04987 : 0.44369, dma_Leff: +dp.loss_m || 13 });
    }
    const up = !all && item.userTF && item.userTF.use ? onGrid(item.userTF, xs) : null;
    const upNote = up ? `uploaded curve "${item.userTF.name}" in its size range` : "";
    if (!isEdge && (item.type === "impactor" || item.type === "cyclone") && cfg.impactor === "none") return { y: ones, note: "ignored (model: Ignored)" };
    const bs = blockSpec(item, isEdge, path, edgeQ, params, cfg, V);
    if (bs.msg) return up ? { y: up.map((v) => (v == null ? 1 : Math.max(0, v))), note: upNote } : { y: ones, note: TYPES[item.type] && TYPES[item.type].sim === "no" ? "not modeled yet: passes all sizes" : "passes all sizes" };
    if (!isEdge && item.type === "neutralizer") return { y: ones, note: "total number unchanged; sets the charge distribution used by the DMA" };
    if (isEdge && !(+item.length_m > 0)) return { y: ones, note: "no length set: passes all sizes" };
    // contributed curves picked for this block reach the engine the same way as those picked on the Models page
    const custom = Object.assign({}, job.custom);
    Object.values(bs.truth).forEach((v) => { if (typeof v === "string" && v.startsWith("user:") && !custom[v]) { const k = (UI.state.contribs || []).find((x) => "user:" + x.id === v); if (k) custom[v] = k.kind === "charging" ? { k1: k.k1, k2: k.k2 } : { x: k.x, y: k.y }; } });
    const r = UI.engine().blockResponse({ params: bs.params, truth: bs.truth, custom, block: bs.spec });
    let y = (!isEdge && item.type === "dma" ? r.series[1] : (r.series.find((s) => s.main) || r.series[0])).y.slice();
    let note = !isEdge && item.type === "dma" ? `at ${V < 100 ? V.toFixed(1) : Math.round(V)} V (set with the probe's voltage slider), all charges` : "";
    if (up && bs.replaceable !== false) { y = y.map((v, i) => (up[i] == null ? v : Math.max(0, up[i]))); note = upNote; }
    return { y, note };
  }
  // all transfer functions of the setup for one choice of models. all = a model set used for every block (inversion A or B)
  function fwdTransfers(all, props, mode) {
    const g = st.graph; if (!g) return null;
    let job; try { job = UI.readJob(); } catch (err) { return { err: err.message }; }
    const pl = plan(g);
    const edgeQ = new Map(g.edges.map((e) => [e.id, +e.flow_lpm || (pl.ok && pl.edgeQ && pl.edgeQ.get(e.id)) || null]));
    const byId = new Map(g.nodes.map((n) => [n.id, n]));
    const ins = new Map(), outs = new Map();
    g.edges.forEach((e) => { if (!byId.has(e.from) || !byId.has(e.to)) return; (ins.get(e.to) || ins.set(e.to, []).get(e.to)).push(e); (outs.get(e.from) || outs.set(e.from, []).get(e.from)).push(e); });
    // blocks in flow order, starting at the sources; blocks not reached from a source are left out
    const order = [], seen = new Set(), deg = new Map();
    const reach = new Set(); const stack = g.nodes.filter((n) => n.type === "source").map((n) => n.id);
    while (stack.length) { const id = stack.pop(); if (reach.has(id)) continue; reach.add(id); (outs.get(id) || []).forEach((e) => stack.push(e.to)); }
    reach.forEach((id) => deg.set(id, (ins.get(id) || []).filter((e) => reach.has(e.from)).length));
    const q = [...reach].filter((id) => deg.get(id) === 0);
    while (q.length) { const id = q.shift(); if (seen.has(id)) continue; seen.add(id); order.push(byId.get(id)); (outs.get(id) || []).forEach((e) => { if (!reach.has(e.to)) return; deg.set(e.to, deg.get(e.to) - 1); if (deg.get(e.to) === 0) q.push(e.to); }); }
    const nodeT = new Map(), tubeT = new Map(), paths = new Map();
    order.forEach((n) => {
      const path = n.type === "source" ? { nodes: [n], edges: [] } : findPath(g, (x) => x.id === n.id);
      if (!path) return; paths.set(n.id, path);
      if (n.type !== "source") nodeT.set(n.id, fwdT(n, false, path, edgeQ, job, all, props, mode));
      (outs.get(n.id) || []).forEach((e) => { if (!reach.has(e.to)) return; const pe = { nodes: path.nodes.concat([byId.get(e.to)]), edges: path.edges.concat([e]) }; tubeT.set(e.id, fwdT(e, true, pe, edgeQ, job, all, props, mode)); });
    });
    return { g, job, order, ins, outs, nodeT, tubeT, paths, edgeQ, byId, cyclic: order.length < reach.size };
  }
  // A mixture: each type through the setup with its own properties, then summed. The returned transfers are the
  // mixture's effective ones (total out ÷ total in), so back-calculation divides by what the whole aerosol sees.
  const typeProps = (t) => { const o = {}; ["rho", "n_re", "n_im", "chi", "kappa"].forEach((k) => { if (t[k] != null) o[k] = t[k]; }); return o; };
  function mixForward(all, mix, mode) {
    const xs = gridNm(), dm = xs.map((v) => v * 1e-9);
    const parts = mix.map((t) => { const tr = fwdTransfers(all, typeProps(t), mode); return { t, tr, fwd: fwdPropagate(tr, UI.engine().lognormal(dm, t.modes)) }; });
    const tr0 = parts[0].tr; if (!tr0 || tr0.err) return { tr: tr0 };
    const sum = (get) => { const arrs = parts.map(get).filter(Boolean); return arrs.length ? arrs[0].map((_, i) => arrs.reduce((a, x) => a + x[i], 0)) : null; };
    const nodes = new Map(), tubes = new Map(), nodeT = new Map(), tubeT = new Map();
    const ratio = (o, i) => (o && i ? o.map((v, k) => (i[k] > 0 ? v / i[k] : 1)) : null);
    tr0.order.forEach((n) => {
      const inl = sum((p) => p.fwd.nodes.get(n.id) && p.fwd.nodes.get(n.id).inlet), out = sum((p) => p.fwd.nodes.get(n.id) && p.fwd.nodes.get(n.id).outlet);
      nodes.set(n.id, { inlet: inl, outlet: out, notes: (parts[0].fwd.nodes.get(n.id) || {}).notes || [], types: parts.map((p) => ({ name: p.t.name, inlet: p.fwd.nodes.get(n.id) && p.fwd.nodes.get(n.id).inlet, outlet: p.fwd.nodes.get(n.id) && p.fwd.nodes.get(n.id).outlet })) });
      if (tr0.nodeT.has(n.id)) nodeT.set(n.id, { y: ratio(out, inl) || tr0.nodeT.get(n.id).y, note: [tr0.nodeT.get(n.id).note, "mixture: total out ÷ total in"].filter(Boolean).join("; ") });
      (tr0.outs.get(n.id) || []).forEach((e) => { const o = sum((p) => p.fwd.tubes.get(e.id)); if (o) { tubes.set(e.id, o); if (tr0.tubeT.has(e.id)) tubeT.set(e.id, { y: ratio(o, out) || tr0.tubeT.get(e.id).y, note: tr0.tubeT.get(e.id).note }); } });
    });
    return { tr: Object.assign({}, tr0, { nodeT, tubeT }), fwd: { nodes, tubes }, src: sum((p) => p.fwd.nodes.get(tr0.order[0].id).outlet) };
  }
  // carry a source distribution through the setup: inlet and outlet of every block, outlet of every tube
  function fwdPropagate(tr, src) {
    const res = new Map(), tube = new Map(), nd = gridNm().length;
    tr.order.forEach((n) => {
      const r = { inlet: null, outlet: null, notes: [] };
      if (n.type === "source") r.outlet = src.slice();
      else {
        const ein = (tr.ins.get(n.id) || []).filter((e) => tube.has(e.id));
        if (ein.length) {
          let ws = 0; const mix = new Float64Array(nd);
          ein.forEach((e) => { const w = tr.edgeQ.get(e.id) || 1, o = tube.get(e.id); ws += w; for (let i = 0; i < nd; i++) mix[i] += w * o[i]; });
          r.inlet = Array.from(mix, (v) => v / ws);
          if (ein.length > 1) r.notes.push("inlets mixed in proportion to their flows");
          const T = tr.nodeT.get(n.id);
          if (T) r.outlet = r.inlet.map((v, i) => v * T.y[i]);
        }
      }
      res.set(n.id, r);
      (tr.outs.get(n.id) || []).forEach((e) => { const T = tr.tubeT.get(e.id); if (T && r.outlet) tube.set(e.id, r.outlet.map((v, i) => v * T.y[i])); });
    });
    return { nodes: res, tubes: tube };
  }
  // number, surface, volume and mass, PM1 and PM2.5 (by aerodynamic size, Stokes regime) of a distribution on the grid
  function fwdTotals(n, job, mask) {
    if (!n) return null;
    const xs = gridNm(), lx = xs.map(Math.log), rho = (job.params.rho || 1000) / 1000;
    const chi = UI.state.cfg.truth.shape === "chi" ? Math.max(1, job.params.chi || 1) : 1, k = Math.sqrt(rho / chi);
    let N = 0, S = 0, Vv = 0, pm1 = 0, pm25 = 0, ok = 0;
    for (let i = 0; i < xs.length; i++) {
      const v = n[i]; if (!isFinite(v) || (mask && !mask[i])) continue; ok++;
      const dl = i === 0 ? lx[1] - lx[0] : i === xs.length - 1 ? lx[i] - lx[i - 1] : 0.5 * (lx[i + 1] - lx[i - 1]), dum = xs[i] / 1000, dN = v * dl;
      N += dN; S += dN * Math.PI * dum * dum; const vol = dN * Math.PI / 6 * dum * dum * dum; Vv += vol;
      if (dum * k <= 1) pm1 += vol; if (dum * k <= 2.5) pm25 += vol;
    }
    return ok ? { N, S, V: Vv, M: Vv * rho, PM1: pm1 * rho, PM25: pm25 * rho } : null;
  }
  // ---- back-calculation: start from what an instrument reports at its inlet and divide upstream by each transfer function
  const interpGrid = (x, y) => {   // x nm (increasing), y dN/dlnDp → grid, NaN outside the data
    const xs = gridNm(), ok = x.map((v, i) => [v, y[i]]).filter(([a, b]) => a > 0 && isFinite(b) && b > 0).sort((a, b) => a[0] - b[0]);
    if (ok.length < 2) return null;
    const X = ok.map((p) => Math.log(p[0])), Y = ok.map((p) => Math.log(p[1]));
    return xs.map((v) => { const t = Math.log(v); if (t < X[0] || t > X[X.length - 1]) return NaN; let j = 1; while (j < X.length - 1 && X[j] < t) j++; const f = X[j] === X[j - 1] ? 0 : (t - X[j - 1]) / (X[j] - X[j - 1]); return Math.exp(Y[j - 1] + f * (Y[j] - Y[j - 1])); });
  };
  // where each instrument's reading applies: the SMPS reports the aerosol entering its neutralizer (or DMA); others their own inlet
  function instrumentStarts(g) {
    const out = {};
    const sp = findPath(g, (n) => n.type === "cpc", (n) => n.type === "dma");
    if (sp) { const di = sp.nodes.findIndex((n) => n.type === "dma"), neu = sp.nodes.slice(0, di).reverse().find((n) => n.type === "neutralizer"); const st0 = neu && sp.nodes.indexOf(neu) === di - 1 ? neu : sp.nodes[di]; out.smps = st0; }
    const ap = findPath(g, (n) => n.type === "aps"); if (ap) out.aps = ap.nodes[ap.nodes.length - 1];
    out.ops = g.nodes.filter((n) => n.type === "ops").filter((n) => findPath(g, (x) => x === n));
    return out;
  }
  const BACK_TMIN = 1e-3;   // below this transfer the aerosol upstream can't be recovered
  function backWalk(tr, startId, v) {
    const path = tr.paths.get(startId); if (!path || !v) return null;
    const est = new Map(); let cur = v.slice(), reach = v.map(() => 1);
    est.set(startId, { inlet: cur, reachIn: reach });
    for (let k = path.nodes.length - 2; k >= 0; k--) {
      const e = path.edges[k], node = path.nodes[k], Te = tr.tubeT.get(e.id);
      const out = cur.map((c, i) => (Te && Te.y[i] >= BACK_TMIN ? c / Te.y[i] : NaN)), rOut = reach.map((r, i) => r * (Te ? Te.y[i] : 1));
      if (node.type === "source") { est.set(node.id, { outlet: out, reachOut: rOut }); break; }
      const Tn = tr.nodeT.get(node.id);
      const inl = out.map((c, i) => (Tn && Tn.y[i] >= BACK_TMIN ? c / Tn.y[i] : NaN)), rIn = rOut.map((r, i) => r * (Tn ? Tn.y[i] : 1));
      est.set(node.id, { inlet: inl, outlet: out, reachIn: rIn, reachOut: rOut });
      cur = inl; reach = rIn;
    }
    return est;
  }
  function backSources(tr) {
    const g = tr.g, starts = instrumentStarts(g), list = [], lr = UI.getLastRun && UI.getLastRun();
    const opsNode = (name, i) => starts.ops.find((n) => n.label === name) || starts.ops[i];
    // the run's inversions estimate the source aerosol; carried forward with the same models they give what the instrument saw
    // a run made with another diagram belongs to another setup: leave it out until the next run
    if (lr && lr.r && !runStale()) {
      const r = lr.r, invs = [];
      if (r.invA && starts.smps && !(UI.state.diagram && !UI.state.diagram.smps)) invs.push(["SMPS", starts.smps, r.invA.dj, r.invA.x, r.invB.dj, r.invB.x]);
      if (r.aps && starts.aps) invs.push(["APS", starts.aps, r.aps.A.d, r.aps.A.y, r.aps.B.d, r.aps.B.y]);
      (r.ops || []).forEach((o, i) => { const n = opsNode(o.name, i); if (n) invs.push([o.name, n, o.A.d, o.A.y, o.B.d, o.B.y]); });
      [["A", lr.job.cfgA], ["B", lr.job.cfgB]].forEach(([c, cfg], ci) => {
        // A assumes one effective particle type; B knows the mixture, so its transfers are the mixture's
        const trc = c === "B" && lr.job.mix ? mixForward(cfg, lr.job.mix).tr : fwdTransfers(cfg); if (!trc || trc.err) return;
        invs.forEach((iv) => {
          const src = interpGrid(Array.from(iv[2 + ci * 2], (v) => v * 1e9), Array.from(iv[3 + ci * 2])); if (!src) return;
          const prop = fwdPropagate(trc, src), at = prop.nodes.get(iv[1].id);
          if (at && at.inlet) list.push({ key: `${iv[0]} ${c}`, label: `${iv[0]}, inversion ${c}`, kind: "inv", inv: c, start: iv[1], v: at.inlet });
        });
      });
    }
    // measured distributions loaded in Fit to data: what the instrument reported at its inlet
    const fd = (UI.getFitData && UI.getFitData()) || {};
    Object.entries(fd).forEach(([key, d]) => {
      if (!d || !d.lo || d.simulated) return;
      const n = key === "smps" ? starts.smps : key === "aps" ? starts.aps : key.startsWith("ops:") ? starts.ops.find((x) => x.label === key.slice(4)) : null;
      if (!n) return;
      const v = interpGrid(d.lo.map((lo, i) => Math.sqrt(lo * d.hi[i]) * 1e9), d.y.map((y) => y / Math.LN10));
      if (v) list.push({ key: `Measured ${n.label}`, label: `Measured: ${key === "smps" ? "SMPS" : n.label}`, kind: "meas", start: n, v });
    });
    return list;
  }
  // what a run depends on in the diagram (not positions, nor the forward/backward model choices)
  const runSig = () => st.graph ? JSON.stringify([st.graph.nodes.map((n) => [n.id, n.type, n.params]), st.graph.edges.map((e) => [e.from, e.to, e.length_m, e.id_mm, e.bends, e.flow_lpm, e.material])]) : "";
  let lastRunSig = null;
  const runStale = () => st.dirty || lastRunSig !== runSig();
  // everything the two tabs and the block dialog show, recomputed when the setup, the models or a run change
  let fwdCache = null;
  function network(force) {
    if (!st.graph) return null;
    const lr = UI.getLastRun && UI.getLastRun();
    const sig = JSON.stringify([runStale(), { nodes: st.graph.nodes.map((n) => Object.assign({}, n, { x: 0, y: 0 })), edges: st.graph.edges }, UI.state.mix, UI.state.cfg, $("dg-pv") && $("dg-pv").value, lr ? lr.r && lr.r.info : null, Object.keys((UI.getFitData && UI.getFitData()) || {}), (() => { try { return UI.readJob().params; } catch (e) { return null; } })(), (() => { try { return UI.readJob().modes; } catch (e) { return null; } })()]);
    if (!force && fwdCache && fwdCache.sig === sig) return fwdCache;
    let job0 = null; try { job0 = UI.readJob(); } catch (e) { job0 = null; }
    let tr, src, fwd;
    const xs = gridNm();
    if (job0 && job0.mix) { const m = mixForward(null, job0.mix); tr = m.tr; if (tr && !tr.err) { fwd = m.fwd; src = m.src; } }
    else { tr = fwdTransfers(null); if (tr && !tr.err) { src = UI.engine().lognormal(xs.map((v) => v * 1e-9), tr.job.modes); fwd = fwdPropagate(tr, src); } }
    if (!tr || tr.err) { fwdCache = { sig, err: tr ? tr.err : "No setup yet." }; return fwdCache; }
    let sources = [];
    try { sources = backSources(tr); } catch (err) { sources = []; }
    // going back, blocks use their backward choice where one is set (otherwise the forward one)
    const anyBack = st.graph.nodes.concat(st.graph.edges).some((x) => x.back && Object.keys(x.back).length);
    let trB = tr;
    if (anyBack) { const b = job0 && job0.mix ? mixForward(null, job0.mix, "back").tr : fwdTransfers(null, null, "back"); if (b && !b.err) trB = b; }
    const back = sources.map((s) => Object.assign({}, s, { est: backWalk(trB, s.start.id, s.v) })).filter((s) => s.est);
    // combined best estimate: geometric mean of the estimates, each weighted by how much of the aerosol reaches its instrument
    const comb = new Map();
    tr.order.forEach((n) => {
      const c = {};
      [["inlet", "reachIn"], ["outlet", "reachOut"]].forEach(([side, rk]) => {
        const have = back.map((b) => b.est.get(n.id)).filter((e) => e && e[side]);
        if (!have.length) return;
        c[side] = xs.map((_, i) => { let ws = 0, s = 0; have.forEach((e) => { const v = e[side][i], w = e[rk][i]; if (isFinite(v) && v > 0 && w > 0) { ws += w; s += w * Math.log(v); } }); return ws > 0 ? Math.exp(s / ws) : NaN; });
      });
      if (c.inlet || c.outlet) comb.set(n.id, c);
    });
    fwdCache = { sig, tr, xs, src, fwd, back, comb };
    return fwdCache;
  }

  // ---- the Forward and Back-calculate tabs, and the section in the block dialog
  const netSel = { fwd: null, back: null };
  const fmtC = (v) => (v == null || !isFinite(v) ? "—" : v === 0 ? "0" : v >= 1e4 || v < 0.01 ? v.toExponential(2).replace("e+", "e") : v >= 100 ? Math.round(v).toLocaleString() : v.toPrecision(3));
  const pctS = (v) => (isFinite(v) ? (v >= 0.9995 ? "100%" : v < 0.001 ? "<0.1%" : `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%`) : "—");
  const LNT = Math.LN10;
  const optList = (key) => {
    const comp = (UI.components || []).find((c) => c.key === key); if (!comp) return [];
    return comp.opts.filter((o) => !o[3]).map((o) => [o[0], o[1]]).concat(comp.custom && UI.userOpts ? UI.userOpts(comp.custom).map((o) => [o[0], "Contributed: " + o[1]]) : []);
  };
  const compLabel = (key) => { const c = (UI.components || []).find((x) => x.key === key); return c ? c.label : key; };
  function modelMenus(item, isEdge, kind, mode, labels) {
    const keys = FWD_KEYS[kind] || [], truth = UI.state.cfg.truth, ref = isEdge ? `e:${item.id}` : `n:${item.id}`, back = mode === "back";
    let h = keys.map((k) => { const cur = back ? (item.back && item.back[k]) || "" : (item.fwd && item.fwd[k]) || truth[k];
      const opts = (back ? [["", "Same as forward"]] : []).concat(optList(k));
      const sel = `<select data-${back ? "back" : "fwd"}="${ref}" data-k="${k}" aria-label="${esc(compLabel(k))}${back ? ", going back" : ""}" title="${esc(compLabel(k))}">${opts.map(([v, l]) => `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${esc(l)}${v && v === truth[k] ? " (Truth)" : ""}</option>`).join("")}</select>`;
      return labels ? `<label class="iofld"><span>${esc(compLabel(k))}</span>${sel}</label>` : sel; }).join("");
    if (item.userTF && !back) h += `<label class="chk"><input type="checkbox" data-fwdtf="${ref}" ${item.userTF.use ? "checked" : ""}> Uploaded: ${esc(item.userTF.name)}</label>`;
    return h || `<small>no model choice</small>`;
  }
  // the model column of rows that aren't selected: "Truth" or what differs from it
  function modelSummary(item, isEdge, kind) {
    const keys = FWD_KEYS[kind] || [], truth = UI.state.cfg.truth;
    if (!keys.length && !item.userTF) return `<small>no model choice</small>`;
    const diff = keys.filter((k) => item.fwd && item.fwd[k] && item.fwd[k] !== truth[k]).map((k) => { const o = optList(k).find((x) => x[0] === item.fwd[k]); return `${compLabel(k)}: ${o ? o[1] : item.fwd[k]}`; });
    if (item.userTF && item.userTF.use) diff.push(`uploaded: ${item.userTF.name}`);
    return `<span class="mdl ${diff.length ? "chg" : ""}">${diff.length ? esc(diff.join("; ")) : keys.length ? "Truth" : ""}</span><small>click to change</small>`;
  }
  // user-contributed curves chosen per block must reach the engine like those chosen on the Models page
  function itemByRef(ref) { const [t, id] = ref.split(":"); return t === "e" ? st.graph.edges.find((e) => e.id === id) : st.graph.nodes.find((n) => n.id === id); }
  function netChanged() { fwdCache = null; saveLast(); renderIO(); const k = document.querySelector('#rtabs [aria-selected="true"]'); if (k && (k.dataset.rtab === "fwd" || k.dataset.rtab === "back")) renderNet(k.dataset.rtab); }
  document.addEventListener("change", (ev) => {
    const s = ev.target;
    if (s.dataset && s.dataset.back) { const it = itemByRef(s.dataset.back); if (!it) return; it.back = Object.assign({}, it.back || {}); if (!s.value) delete it.back[s.dataset.k]; else it.back[s.dataset.k] = s.value; if (!Object.keys(it.back).length) delete it.back; netChanged(); return; }
    if (s.dataset && s.dataset.backfrom != null) { st.backFrom = s.value; renderIO(); return; }
    if (s.dataset && s.dataset.fwd) { const it = itemByRef(s.dataset.fwd); if (!it) return; it.fwd = Object.assign({}, it.fwd || {}); if (s.value === UI.state.cfg.truth[s.dataset.k]) delete it.fwd[s.dataset.k]; else it.fwd[s.dataset.k] = s.value; if (!Object.keys(it.fwd).length) delete it.fwd; netChanged(); }
    else if (s.dataset && s.dataset.fwdtf) { const it = itemByRef(s.dataset.fwdtf); if (it && it.userTF) { it.userTF.use = s.checked; netChanged(); scheduleProbe(); } }
  });
  function netRows(N) {
    const rows = [];
    N.tr.order.forEach((n) => {
      rows.push({ id: n.id, item: n, isEdge: false, label: n.label, r: N.fwd.nodes.get(n.id), T: N.tr.nodeT.get(n.id) });
      (N.tr.outs.get(n.id) || []).forEach((e) => { if (!N.tr.tubeT.has(e.id) || !(+e.length_m > 0)) return; const b = N.tr.byId.get(e.to);
        const inl = N.fwd.nodes.get(n.id).outlet, out = N.fwd.tubes.get(e.id);
        rows.push({ id: e.id, item: e, isEdge: true, label: `tube → ${b.label}`, r: { inlet: inl, outlet: out, notes: [] }, T: N.tr.tubeT.get(e.id) }); });
    });
    return rows;
  }
  function netChart(host, lg, series, pen) {
    const ys = series.flatMap((s) => s.y.filter((v) => isFinite(v) && v > 0));
    if (!ys.length) { host.innerHTML = `<p class="delta">Nothing to plot here.</p>`; lg.innerHTML = ""; return; }
    let spec;
    if (pen) spec = { domain: [0, 1.05], log: false, ticks: [0, 0.2, 0.4, 0.6, 0.8, 1], title: "Out ÷ in", fmtv: (v) => pctS(v) };
    else { const ymax = Math.max(...ys) * 2, ymin = Math.max(ymax / 1e7, 1e-4), dec = []; for (let e = Math.ceil(Math.log10(ymin)); e <= Math.floor(Math.log10(ymax)); e++) dec.push(Math.pow(10, e)); spec = { domain: [ymin, ymax], log: true, ticks: dec, title: "dN/dlogDp (cm⁻³)", fmtv: (v) => fmtC(v) }; }
    const xs = gridNm();
    UI.legend(lg, series.map((s) => ({ name: s.name, color: s.color, cls: s.dash ? "dash" : "", keys: [s.name] })), host.id);
    UI.drawChart(host, { label: "Size distributions", x: { domain: [3, 20000], log: true, ticks: [3, 10, 100, 1000, 10000], title: "Particle diameter, dry (nm)", fmt: (v) => v.toFixed(v < 10 ? 1 : 0) + " nm" }, y: spec,
      series: series.map((s) => { const k = s.y.map((v, i) => (isFinite(v) && (pen || v > 0) ? i : -1)).filter((i) => i >= 0), X = k.map((i) => xs[i]), Y = k.map((i) => s.y[i]);
        return { name: s.name, x: X, y: Y, color: s.color, dash: s.dash, width: s.width || 1.6, area: s.area, at: (v) => (v < X[0] || v > X[X.length - 1] ? NaN : UI.interpLog(X, Y, v)) }; }) });
  }
  const BACK_COLORS = ["var(--s-a)", "var(--s-b)", "var(--s-mc)", "#8a5cc2", "#2f9e8f", "#c28a2f", "#c2416b", "#5c7ac2"];
  function renderFwd(N) {
    const rows = netRows(N), job = N.tr.job;
    $("fwdStatus").textContent = N.tr.cyclic ? "Part of the setup loops back on itself and was left out." : "";
    if (!netSel.fwd || !rows.some((r) => r.id === netSel.fwd)) netSel.fwd = (rows.find((r) => DETECTORS.includes(r.item.type)) || rows[1] || rows[0] || {}).id;
    $("fwdTable").innerHTML = `<thead><tr><th>Block</th><th>Model</th><th class="num">N in → out<small>cm⁻³</small></th><th class="num">Passes<small>by number</small></th><th class="num">Mass in → out<small>µg/m³</small></th><th class="num">PM2.5 out<small>µg/m³</small></th></tr></thead><tbody>` +
      rows.map((row) => { const a = fwdTotals(row.r.inlet, job), b = fwdTotals(row.r.outlet, job), kind = fwdKind(row.item, row.isEdge), det = !row.isEdge && DETECTORS.includes(row.item.type);
        const note = [row.T && row.T.note, ...(row.r.notes || [])].filter(Boolean).join("; ");
        return `<tr data-net="${row.id}" class="${row.isEdge ? "tube" : ""} ${row.id === netSel.fwd ? "sel" : ""}"><td>${esc(row.label)}${det ? "<small>out = counted</small>" : ""}${note ? `<small>${esc(note)}</small>` : ""}</td><td>${row.item.type === "source" ? "<small>setup aerosol</small>" : row.id === netSel.fwd ? modelMenus(row.item, row.isEdge, kind) : modelSummary(row.item, row.isEdge, kind)}</td>
          <td class="num">${a ? fmtC(a.N) + " → " : ""}${b ? fmtC(b.N) : "—"}</td><td class="num">${a && b ? pctS(b.N / a.N) : "—"}</td><td class="num">${a ? fmtC(a.M) + " → " : ""}${b ? fmtC(b.M) : "—"}</td><td class="num">${b ? fmtC(b.PM25) : "—"}</td></tr>`; }).join("") + "</tbody>";
    const row = rows.find((r) => r.id === netSel.fwd);
    if (!row) return;
    $("fwdSel").textContent = row.label;
    const pen = $("fwdShow").value === "pen";
    const ser = [];
    if (pen) { if (row.T) ser.push({ name: `${row.label}: out ÷ in`, y: row.T.y, color: "var(--s-b)", width: 2 }); }
    else {
      if (row.r.inlet) ser.push({ name: "In", y: row.r.inlet.map((v) => v * LNT), color: "var(--s-truth)", dash: true });
      if (row.r.outlet) ser.push({ name: !row.isEdge && DETECTORS.includes(row.item.type) ? "Counted" : row.item.type === "source" ? "Source" : "Out", y: row.r.outlet.map((v) => v * LNT), color: "var(--s-b)", area: true, width: 2 });
      (row.r.types || []).forEach((t, i) => { if (t.outlet) ser.push({ name: `${t.name}, out`, y: t.outlet.map((v) => v * LNT), color: MIX_COLORS[i % MIX_COLORS.length], dash: true, width: 1.1 }); });
    }
    netChart($("fwdChart"), $("fwdLg"), ser, pen);
  }
  function backNodes(N) { return N.tr.order.filter((n) => N.back.some((b) => b.est.has(n.id))); }
  function renderBack(N) {
    const side = $("backSide").value, job = N.tr.job, nodes = backNodes(N);
    if (!N.back.length) { $("backTable").innerHTML = ""; $("backStatus").textContent = runStale() ? "The diagram changed since the last run. Run the simulation to back-calculate." : "Run the simulation, or add measured data under Fit to data, to back-calculate."; $("backChart").innerHTML = ""; $("backLg").innerHTML = ""; $("backSel").textContent = ""; return; }
    $("backStatus").textContent = `${N.back.length} starting point${N.back.length === 1 ? "" : "s"}`;
    if (!netSel.back || !nodes.some((n) => n.id === netSel.back)) netSel.back = (nodes.find((n) => n.type === "source") || nodes[0]).id;
    const cell = (v, ref) => { if (!v) return `<td class="num">—</td>`; const ok = v.map((x) => isFinite(x)), t = fwdTotals(v, job, ok), f = ref ? fwdTotals(ref, job, ok) : null; return `<td class="num">${t ? fmtC(t.N) : "—"}${t && f && f.N > 0 ? `<small>×${(t.N / f.N).toFixed(2)} of forward</small>` : ""}</td>`; };
    $("backTable").innerHTML = `<thead><tr><th>Block (${side})</th><th class="num">Forward<small>N, cm⁻³</small></th>${N.back.map((b) => `<th class="num">${esc(b.label)}<small>N in its range</small></th>`).join("")}<th class="num">Combined</th></tr></thead><tbody>` +
      nodes.map((n) => { const fw = N.fwd.nodes.get(n.id), ref = fw && (n.type === "source" ? fw.outlet : fw[side]); const sd = n.type === "source" ? "outlet" : side;
        return `<tr data-net="${n.id}" class="${n.id === netSel.back ? "sel" : ""}"><td>${esc(n.label)}</td><td class="num">${ref ? fmtC(fwdTotals(ref, job).N) : "—"}</td>${N.back.map((b) => { const e = b.est.get(n.id); return cell(e && e[sd], ref); }).join("")}${cell(N.comb.get(n.id) && N.comb.get(n.id)[sd], ref)}</tr>`; }).join("") + "</tbody>";
    const n = N.tr.byId.get(netSel.back); if (!n) return;
    const sd = n.type === "source" ? "outlet" : side;
    $("backSel").textContent = `${n.label}, ${n.type === "source" ? "the source aerosol" : sd}`;
    const fw = N.fwd.nodes.get(n.id), ser = [];
    if (fw && fw[sd]) ser.push({ name: "Forward (setup aerosol)", y: fw[sd].map((v) => v * LNT), color: "var(--s-truth)", area: true, width: 1.4 });
    N.back.forEach((b, i) => { const e = b.est.get(n.id); if (e && e[sd]) ser.push({ name: b.label, y: e[sd].map((v) => v * LNT), color: BACK_COLORS[i % BACK_COLORS.length], dash: b.inv === "A", width: 1.3 }); });
    const c = N.comb.get(n.id); if (c && c[sd]) ser.push({ name: "Combined", y: c[sd].map((v) => v * LNT), color: "var(--ink)", width: 2.4 });
    netChart($("backChart"), $("backLg"), ser, false);
  }
  function renderNet(k) {
    const N = network(); if (!N) return;
    const tab = k === "back" ? "back" : "fwd";
    if (N.err) { $(tab + "Table").innerHTML = ""; $(tab + "Status").textContent = N.err; return; }
    if (tab === "fwd") renderFwd(N); else renderBack(N);
  }
  ["fwdTable", "backTable"].forEach((id) => $(id).addEventListener("click", (ev) => {
    if (ev.target.closest("select, input, label")) return;
    const tr = ev.target.closest("tr[data-net]"); if (!tr) return;
    const k = id === "fwdTable" ? "fwd" : "back"; netSel[k] = tr.dataset.net; renderNet(k);
  }));
  $("fwdShow").addEventListener("change", () => renderNet("fwd"));
  $("backSide").addEventListener("change", () => renderNet("back"));
  const csvDownload = (name, cols) => {
    const n = Math.max(...cols.map((c) => c[1].length)), q = (s) => `"${String(s).replace(/"/g, '""')}"`;
    const txt = cols.map((c) => q(c[0])).join(",") + "\n" + Array.from({ length: n }, (_, i) => cols.map((c) => (c[1][i] == null || !isFinite(c[1][i]) ? "" : +(+c[1][i]).toPrecision(6))).join(",")).join("\n") + "\n";
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([txt], { type: "text/csv" })); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  };
  $("fwdCsv").addEventListener("click", () => {
    const N = network(); if (!N || N.err) return;
    const cols = [["dry_diameter_nm", gridNm()]];
    netRows(N).forEach((r) => { const L = r.label.replace(/,/g, " "); if (r.r.inlet) cols.push([`${L} in dN/dlogDp`, r.r.inlet.map((v) => v * LNT)]); if (r.r.outlet) cols.push([`${L} out dN/dlogDp`, r.r.outlet.map((v) => v * LNT)]); if (r.T) cols.push([`${L} out/in`, r.T.y]); });
    csvDownload("stream-forward.csv", cols);
  });
  $("backCsv").addEventListener("click", () => {
    const N = network(); if (!N || N.err || !N.back.length) return;
    const cols = [["dry_diameter_nm", gridNm()]];
    backNodes(N).forEach((n) => ["inlet", "outlet"].forEach((sd) => {
      const fw = N.fwd.nodes.get(n.id); if (fw && fw[sd]) cols.push([`${n.label} ${sd} forward`, fw[sd].map((v) => v * LNT)]);
      N.back.forEach((b) => { const e = b.est.get(n.id); if (e && e[sd]) cols.push([`${n.label} ${sd} from ${b.label}`, e[sd].map((v) => v * LNT)]); });
      const c = N.comb.get(n.id); if (c && c[sd]) cols.push([`${n.label} ${sd} combined`, c[sd].map((v) => v * LNT)]);
    }));
    csvDownload("stream-back-calculated.csv", cols);
  });
  // block dialog: forward in/out and the back-calculated estimates at this block
  function renderNetDlg() {
    const box = $("dg-net"); if (!box) return;
    const it = st.sel && st.sel.kind === "node" ? st.graph.nodes.find((x) => x.id === st.sel.id) : null;
    if (!it) { box.hidden = true; return; }
    const N = network(); if (!N || N.err || !N.fwd.nodes.has(it.id)) { box.hidden = true; return; }
    box.hidden = false;
    const fw = N.fwd.nodes.get(it.id), T = N.tr.nodeT.get(it.id), ser = [];
    if (fw.inlet) ser.push({ name: "In (forward)", y: fw.inlet.map((v) => v * LNT), color: "var(--s-truth)", dash: true });
    if (fw.outlet) ser.push({ name: it.type === "source" ? "Source" : DETECTORS.includes(it.type) ? "Counted (forward)" : "Out (forward)", y: fw.outlet.map((v) => v * LNT), color: "var(--s-b)", area: true, width: 2 });
    const sd = it.type === "source" ? "outlet" : "inlet";
    N.back.forEach((b, i) => { const e = b.est.get(it.id); if (e && e[sd]) ser.push({ name: `${b.label} (back, ${sd})`, y: e[sd].map((v) => v * LNT), color: BACK_COLORS[i % BACK_COLORS.length], dash: b.inv === "A", width: 1.2 }); });
    const c = N.comb.get(it.id); if (c && c[sd]) ser.push({ name: `Combined (back, ${sd})`, y: c[sd].map((v) => v * LNT), color: "var(--ink)", width: 2.2 });
    const a = fwdTotals(fw.inlet, N.tr.job), b = fwdTotals(fw.outlet, N.tr.job);
    const model = (FWD_KEYS[it.type] || []).map((k) => { const v = (it.fwd && it.fwd[k]) || UI.state.cfg.truth[k], o = optList(k).find((x) => x[0] === v); return `${compLabel(k)}: ${o ? o[1] : v}`; }).join("; ");
    $("dg-net-note").textContent = [a && b ? `Number ${fmtC(a.N)} → ${fmtC(b.N)} cm⁻³ (${pctS(b.N / a.N)} passes).` : "", model ? `Forward model: ${model}.` : "", T && T.note ? T.note + "." : "", N.back.length ? "" : "Run the simulation to add back-calculated estimates."].filter(Boolean).join(" ");
    netChart($("dg-netc"), $("dg-netlg"), ser, false);
  }
  // ---- side panel: in and out of the selected block or tube
  function ioCurves(N, item, isEdge) {
    if (!isEdge) {
      const f = N.fwd.nodes.get(item.id); if (!f) return null;
      return { fin: f.inlet, fout: f.outlet, types: f.types, T: N.tr.nodeT.get(item.id),
        est: (b, side) => { const e = b.est.get(item.id); return e && e[side]; }, comb: (side) => N.comb.get(item.id) && N.comb.get(item.id)[side] };
    }
    const up = N.fwd.nodes.get(item.from), out = N.fwd.tubes.get(item.id); if (!up || !out) return null;
    // a tube's inlet is the outlet of the block before it; its outlet the inlet of the block after it
    const at = (side) => (side === "inlet" ? [item.from, "outlet"] : [item.to, "inlet"]);
    return { fin: up.outlet, fout: out, T: N.tr.tubeT.get(item.id),
      est: (b, side) => { const [id, k] = at(side), e = b.est.get(id); return e && e[k]; }, comb: (side) => { const [id, k] = at(side), c = N.comb.get(id); return c && c[k]; } };
  }
  function renderIO() {
    const body = $("dgi-iobody"), io = $("dgi-io"); if (!body || !st.sel || (io && !io.open)) return;
    const isEdge = st.sel.kind === "edge", item = isEdge ? st.graph.edges.find((e) => e.id === st.sel.id) : st.graph.nodes.find((n) => n.id === st.sel.id);
    if (!item) return;
    let N; try { N = network(); } catch (err) { N = { err: err.message }; }
    if (!N || N.err) { body.innerHTML = `<p class="delta">${esc(N ? N.err : "")}</p>`; return; }
    const c = ioCurves(N, item, isEdge);
    if (!c) { body.innerHTML = `<p class="delta">Nothing reaches this ${isEdge ? "tube" : "block"}: it isn't connected downstream of an aerosol source.</p>`; return; }
    const kind = fwdKind(item, isEdge), src = !isEdge && item.type === "source", det = !isEdge && DETECTORS.includes(item.type);
    const srcs = N.back, from = srcs.some((b) => b.key === st.backFrom) ? st.backFrom : "combined", pick = srcs.find((b) => b.key === from) || null;
    const bIn = src ? null : pick ? c.est(pick, "inlet") : c.comb("inlet"), bOut = det ? null : pick ? c.est(pick, "outlet") : c.comb("outlet");
    const a = fwdTotals(c.fin, N.tr.job), b = fwdTotals(c.fout, N.tr.job);
    const line = [a && b ? `Number ${fmtC(a.N)} → ${fmtC(b.N)} cm⁻³ (${pctS(b.N / a.N)} passes)` : b ? `Number ${fmtC(b.N)} cm⁻³` : "", c.T && c.T.note].filter(Boolean).join(". ");
    const fromOpts = [["combined", "Combined estimate"]].concat(srcs.map((x) => [x.key, x.label]));
    const hasModels = (FWD_KEYS[kind] || []).length || item.userTF;
    body.innerHTML = `<div class="legend" id="dgi-iolg"></div><div class="chart" id="dgi-ioc"></div>${line ? `<p class="delta">${esc(line)}.</p>` : ""}
      ${src ? "" : `<div class="iogrp"><h4>Forward model</h4>${hasModels ? modelMenus(item, isEdge, kind, "fwd", true) : `<p class="delta">No model choice for this ${isEdge ? "tube" : "block"}.</p>`}</div>`}
      <div class="iogrp"><h4>Back-calculation</h4>${srcs.length ? `<label class="iofld"><span>Start from</span><select data-backfrom="1" aria-label="Back-calculate from">${fromOpts.map(([v, l]) => `<option value="${esc(v)}" ${v === from ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>
        ${src || !(FWD_KEYS[kind] || []).length ? "" : `<p class="delta">Transfer function used going back:</p>${modelMenus(item, isEdge, kind, "back", true)}`}`
        : `<p class="delta">${runStale() ? "The diagram changed since the last run. Run the simulation to back-calculate here." : "Run the simulation, or add measured data under Fit to data, to back-calculate here."}</p>`}</div>`;
    const ser = [];
    if (c.fin && !src) ser.push({ name: "In, forward", y: c.fin.map((v) => v * LNT), color: "var(--s-truth)", dash: true });
    if (c.fout) ser.push({ name: src ? "Source, forward" : det ? "Counted, forward" : "Out, forward", y: c.fout.map((v) => v * LNT), color: "var(--s-b)", area: true, width: 2 });
    (c.types || []).forEach((t, i) => { if (t.outlet) ser.push({ name: `${t.name}, out`, y: t.outlet.map((v) => v * LNT), color: MIX_COLORS[i % MIX_COLORS.length], dash: true, width: 1 }); });
    if (bIn) ser.push({ name: "In, back-calculated", y: bIn.map((v) => v * LNT), color: "var(--s-a)", dash: true, width: 1.7 });
    if (bOut) ser.push({ name: src ? "Source, back-calculated" : "Out, back-calculated", y: bOut.map((v) => v * LNT), color: "var(--ink)", width: 1.8 });
    netChart($("dgi-ioc"), $("dgi-iolg"), ser, false);
  }
  $("dg-net-open").addEventListener("click", () => { const it = st.sel && st.sel.id; netSel.fwd = it; netSel.back = it; $("blockDlg").close(); if (UI.setRtab) UI.setRtab("fwd"); });
  const _openBlock = openBlock;
  openBlock = function () { _openBlock(); setTimeout(() => { try { renderNetDlg(); } catch (e) { console.error(e); } }, 30); };
  if (UI.onRun) UI.onRun.push(() => { lastRunSig = runSig(); fwdCache = null; renderIO(); const k = document.querySelector('#rtabs [aria-selected="true"]'); if (k && (k.dataset.rtab === "fwd" || k.dataset.rtab === "back")) renderNet(k.dataset.rtab); if ($("blockDlg").open) renderNetDlg(); });

  window.StreamDiagram = {
    renderNet, network: () => network(true),
    getGraph() { return st.graph ? JSON.parse(JSON.stringify(st.graph)) : null; },
    setSourceAerosol(a) {
      const s0 = st.graph && st.graph.nodes.find((x) => x.type === "source"); if (!s0) return;
      const P4 = (v) => (v == null || !isFinite(v) ? null : +(+v).toPrecision(4));
      ["n_re", "n_im", "rho", "chi", "kappa"].forEach((k) => { if (a[k] != null) s0.params[k] = P4(a[k]); });
      [0, 1, 2].forEach((i) => { const m = (a.modes || [])[i]; s0.params[`m${i + 1}N`] = m ? P4(m[0]) : 0; s0.params[`m${i + 1}G`] = m ? P4(m[1] * 1e9) : null; s0.params[`m${i + 1}S`] = m ? P4(m[2]) : null; });
      s0.params.model = ""; render(); if (st.sel && st.sel.id === s0.id) inspect();
    },
  };

  // ------------------------------------------------------------ start a new setup
  let undoGraph = null, newTimer = null;
  $("dg-new").addEventListener("click", () => {
    const b = $("dg-new"), reset = () => { b.dataset.confirm = ""; b.dataset.mode = ""; b.textContent = "Start a new, empty setup"; };
    clearTimeout(newTimer);
    if (b.dataset.mode === "undo" && undoGraph) {
      const u = undoGraph; undoGraph = null; reset();
      st.templateKey = u.templateKey; st.image = u.image; $("dg-image-box").hidden = !st.image; $("dg-trace-wrap").hidden = !st.image;
      loadGraph(u.graph, u.source, null, false);
      $("dg-applymsg").textContent = u.applied ? "Previous diagram restored." : "Previous diagram restored. Run simulation to update the results."; $("dg-applymsg").className = "formmsg";
      st.dirty = !u.applied;
      return;
    }
    if (b.dataset.confirm !== "1") { b.dataset.confirm = "1"; b.textContent = "Confirm: clear the diagram"; newTimer = setTimeout(reset, 6000); return; }
    undoGraph = { graph: st.graph, source: st.source, templateKey: st.templateKey, image: st.image, applied: !st.dirty };
    st.templateKey = null; st.image = null; imageBlob = null; $("dg-image-box").hidden = true; $("dg-trace-wrap").hidden = true;
    loadGraph({ nodes: [mk("source", null, 110, 210)], edges: [] }, "New setup", null, false);
    st.dirty = true;
    $("dg-applymsg").textContent = "New setup: add components with Add, connect them by dragging from a block's dot, then Run simulation."; $("dg-applymsg").className = "formmsg";
    b.dataset.confirm = ""; b.dataset.mode = "undo"; b.textContent = "Undo: bring back the previous diagram";
    newTimer = setTimeout(() => { if (b.dataset.mode === "undo") { undoGraph = null; reset(); } }, 20000);
  });

  // ------------------------------------------------------------ remember the last setup in this browser
  const LAST_KEY = "stream.lastSetup.v1";
  let saveTimer = null, restoring = false;
  function saveLast() {
    if (restoring || !st.graph) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      const sim = { temp: $("temp") ? $("temp").value : null, noise: $("noise") ? $("noise").checked : null, seed: $("seed") ? $("seed").value : null };
      const base = { v: 1, savedAt: new Date().toISOString(), source: st.source, templateKey: st.templateKey, applied: !st.dirty, ignoreFlow: !!st.ignoreFlow, sim };
      const tries = [
        Object.assign({}, base, { graph: st.graph, image: st.image && st.image.length < 1.5e6 ? st.image : null }),
        Object.assign({}, base, { graph: st.graph, image: null }),
        Object.assign({}, base, { graph: { nodes: st.graph.nodes.map((n) => Object.assign({}, n, { meas: null })), edges: st.graph.edges.map((e) => Object.assign({}, e, { meas: null })) }, image: null, droppedMeasured: true }),
      ];
      for (const t of tries) { try { localStorage.setItem(LAST_KEY, JSON.stringify(t)); return; } catch (e) { /* too large for this browser: try a smaller copy */ } }
    }, 400);
  }
  ["temp", "noise", "seed"].forEach((id) => { if ($(id)) $(id).addEventListener("change", saveLast); });
  function loadLast() {
    try { const o = JSON.parse(localStorage.getItem(LAST_KEY) || "null"); return o && o.v === 1 && o.graph && Array.isArray(o.graph.nodes) && o.graph.nodes.length ? o : null; } catch (e) { return null; }
  }

  // ------------------------------------------------------------ start
  const last = loadLast();
  if (last) {
    restoring = true;
    if (last.sim) { if (last.sim.temp != null && $("temp")) $("temp").value = last.sim.temp; if (last.sim.noise != null && $("noise")) $("noise").checked = last.sim.noise; if (last.sim.seed != null && $("seed")) $("seed").value = last.sim.seed; }
    st.templateKey = last.templateKey || null; st.image = last.image || null;
    $("dg-image-box").hidden = !st.image; $("dg-trace-wrap").hidden = !st.image; if (st.image) $("dg-img").src = st.image;
    loadGraph(last.graph, last.source || "Your last setup", null, false);
    st.ignoreFlow = !!last.ignoreFlow;
    // a raw DMA scan attached to a CPC goes back into Results
    last.graph.nodes.forEach((n) => (n.meas || []).forEach((m) => { if (m.kind === "scan" && m.scan) UI.setMeasured(m.scan); }));
    restoring = false;
    const applied = applyGraph() !== false;          // results follow the restored diagram when it can run
    st.dirty = !applied; render();
    $("dg-applymsg").textContent = `Restored your last setup (saved ${new Date(last.savedAt).toLocaleString()}).` + (applied ? " The results below use it." : " Run simulation to use it.") + (last.droppedMeasured ? " Its measured data were too large to keep in this browser." : "");
    $("dg-applymsg").className = "formmsg";
  } else {
    st.templateKey = "smps";
    loadGraph(TEMPLATES[0].build(), "Template · SMPS, long DMA", null, false);
    markTemplate("smps");
    $("dg-applymsg").textContent = "This diagram matches the current setup.";
  }
  connectDb();
})();
