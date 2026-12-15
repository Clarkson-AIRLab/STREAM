#!/usr/bin/env node
// Looks across shared datasets (data/submissions/*.json) for instrument models that disagree with the
// rest of the instruments in the same way, again and again, and writes community-corrected responses
// to data/community-responses.json.
//
// For each dataset and each instrument with a catalog model id, the aerosol is fitted to the OTHER
// instruments in that dataset (leave one out, when at least one other instrument has data), and the
// instrument's measured ÷ predicted ratio is recorded against the size it reports. A model gets a
// correction only where:
//   - at least MIN_DATASETS datasets from at least MIN_GROUPS different affiliations cover the size,
//   - the median ratio is off by more than MIN_EFFECT (10 %),
//   - that offset is larger than 2.5 standard errors (from the median absolute deviation),
//   - at least 75 % of datasets agree on its sign,
//   - and this holds over at least 3 neighbouring points of the size grid (12 per decade).
// The correction is the median ratio there (smoothed), 1 elsewhere. Users choose to apply it.
//
// Usage: node tools/analyze_submissions.js [submissions folder] [output file]
"use strict";
const fs = require("fs"), path = require("path");
const S = require("../src/engine.js");

const MIN_DATASETS = 3, MIN_GROUPS = 2, MIN_EFFECT = Math.log(1.10), PER_DECADE = 12, MIN_RUN = 3;
const dir = process.argv[2] || path.join(__dirname, "..", "data", "submissions");
const outFile = process.argv[3] || path.join(__dirname, "..", "data", "community-responses.json");

const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort() : [];
const subs = [], problems = [];
for (const f of files) {
  let sub;
  try { sub = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); } catch (e) { problems.push(`${f}: not valid JSON`); continue; }
  if (sub.format !== "stream-submission/1" || !Array.isArray(sub.instruments)) { problems.push(`${f}: unknown format`); continue; }
  const meas = sub.instruments.map((ins) => ({ kind: ins.kind, name: ins.name, model: ins.model, rh: ins.rh || 0, segments: ins.segments || null,
    ops: ins.ops || undefined, aps: ins.aps || undefined, lo: ins.lo_m, hi: ins.hi_m, y: ins.dNdlogDp_cm3 }))
    .filter((m) => Array.isArray(m.lo) && m.lo.length >= 3 && m.y && m.y.length === m.lo.length && (m.kind !== "ops" || m.ops) && (m.kind !== "aps" || m.aps));
  const group = ((sub.contributor && (sub.contributor.affiliation || sub.contributor.name)) || f).trim().toLowerCase();
  subs.push({ f, sub, meas, group, fitSel: Object.fromEntries(((sub.fit && sub.fit.fitted) || ["n_re"]).map((k) => [k, true])) });
}
const median = (a) => { const b = a.slice().sort((p, q) => p - q), n = b.length; return n % 2 ? b[(n - 1) / 2] : 0.5 * (b[n / 2 - 1] + b[n / 2]); };

// One pass: residuals of every modelled instrument against a fit to the others, leaving out size ranges
// already flagged for other models (so one biased instrument does not make its neighbours look biased).
function pass(flagged) {
  const byModel = {}; const errs = [];
  for (const { f, sub, meas, group, fitSel } of subs) {
    meas.forEach((m, j) => {
      if (!m.model) return;
      const train = meas.filter((_, q) => q !== j).map((o) => {
        const rg = o.model && flagged[o.model]; if (!rg) return o;
        const keep = o.y.map((_, k) => { const dc = Math.sqrt(o.lo[k] * o.hi[k]) * 1e9; return !rg.some(([a, b]) => dc >= a && dc <= b); });
        return Object.assign({}, o, { y: o.y.map((v, k) => (keep[k] ? v : NaN)) });
      }).filter((o) => o.y.some(Number.isFinite));
      const use = train.length ? train : meas;
      try {
        const r = S.retrieve({ params: (sub.setup && sub.setup.params) || {}, meas: use, fit: fitSel, maxModes: 3, maxEvals: 300 });
        const pred = S.retrieve({ params: Object.assign({}, (sub.setup && sub.setup.params) || {}, r.theta), meas: [m], predictOnly: true, modes: r.modes }).instruments[0].pred;
        const x = m.lo.map((l, k) => Math.sqrt(l * m.hi[k])), lr = m.y.map((y, k) => (y > 0 && pred[k] > 0 ? Math.log(y / pred[k]) : NaN));
        (byModel[m.model] = byModel[m.model] || []).push({ dataset: f, group, x, lr });
      } catch (e) { errs.push(`${f} / ${m.name}: ${e.message}`); }
    });
  }
  const responses = {}, report = [];
  for (const [model, sets] of Object.entries(byModel)) {
    const xmin = Math.min(...sets.map((s) => s.x[0])), xmax = Math.max(...sets.map((s) => s.x[s.x.length - 1]));
    const nodes = []; for (let k = Math.floor(Math.log10(xmin) * PER_DECADE); k <= Math.ceil(Math.log10(xmax) * PER_DECADE); k++) nodes.push(Math.pow(10, k / PER_DECADE));
    const stats = nodes.map((xn) => {
      const vals = [], groups = new Set();
      sets.forEach((s) => {
        const lx = s.x.map(Math.log), t = Math.log(xn);
        if (t < lx[0] || t > lx[lx.length - 1]) return;
        let i = 0; while (i < lx.length - 2 && lx[i + 1] < t) i++;
        const a = s.lr[i], b = s.lr[i + 1]; if (!Number.isFinite(a) || !Number.isFinite(b)) return;
        vals.push(a + (b - a) * (t - lx[i]) / (lx[i + 1] - lx[i] || 1)); groups.add(s.group);
      });
      if (vals.length < MIN_DATASETS || groups.size < MIN_GROUPS) return { xn, ok: false, m: 0 };
      const m = median(vals), mad = median(vals.map((v) => Math.abs(v - m))), se = 1.4826 * mad / Math.sqrt(vals.length);
      const agree = vals.filter((v) => Math.sign(v) === Math.sign(m)).length / vals.length;
      return { xn, m, ok: Math.abs(m) > MIN_EFFECT && Math.abs(m) > 2.5 * se && agree >= 0.75 };
    });
    const flag = stats.map(() => false);
    for (let i = 0; i < stats.length;) { if (!stats[i].ok) { i++; continue; } let j = i; while (j < stats.length && stats[j].ok) j++; if (j - i >= MIN_RUN) for (let q = i; q < j; q++) flag[q] = true; i = j; }
    const nGroups = new Set(sets.map((s) => s.group)).size;
    if (!flag.some(Boolean)) { report.push(`${model}: ${sets.length} datasets from ${nGroups} groups, no consistent disagreement`); continue; }
    const lm = stats.map((st, i) => (flag[i] ? st.m : 0));
    const sm = lm.map((v, i) => (flag[i] ? median([lm[Math.max(0, i - 1)], v, lm[Math.min(lm.length - 1, i + 1)]]) : 0));
    const ranges = []; for (let i = 0; i < flag.length; i++) if (flag[i] && (i === 0 || !flag[i - 1])) { let j = i; while (j + 1 < flag.length && flag[j + 1]) j++; ranges.push([Math.round(nodes[i] * 1e9), Math.round(nodes[j] * 1e9)]); }
    responses[model] = { x_nm: nodes.map((v) => +(v * 1e9).toPrecision(4)), factor: sm.map((v) => +Math.exp(v).toFixed(3)), datasets: sets.length, contributors: nGroups,
      ranges_nm: ranges, datasets_used: sets.map((s) => s.dataset) };
    report.push(`${model}: consistent disagreement over ${ranges.map((r) => r.join("–") + " nm").join(", ")} (${sets.length} datasets, ${nGroups} groups)`);
  }
  return { responses, report, errs };
}

// Iterate: each pass leaves out the ranges flagged in the previous one, until the flags stop changing.
let flagged = {}, res = null;
for (let it = 0; it < 4; it++) {
  res = pass(flagged);
  const next = Object.fromEntries(Object.entries(res.responses).map(([k, v]) => [k, v.ranges_nm]));
  if (JSON.stringify(next) === JSON.stringify(flagged)) break;
  flagged = next;
}
const { responses, report } = res; res.errs.forEach((e) => problems.push(e));

const prev = fs.existsSync(outFile) ? JSON.parse(fs.readFileSync(outFile, "utf8")) : { responses: {} };
const changed = JSON.stringify(prev.responses) !== JSON.stringify(responses);
const out = { version: 1, updated: changed ? new Date().toISOString().slice(0, 10) : prev.updated || null,
  note: "Written by tools/analyze_submissions.js from datasets in data/submissions. Factors are measured ÷ predicted by reported (calibration) size; users choose whether to apply them.",
  responses };
if (changed) fs.writeFileSync(outFile, JSON.stringify(out, null, 1) + "\n");
console.log(`${files.length} datasets read.`);
report.forEach((l) => console.log("  " + l));
problems.forEach((l) => console.log("  skipped: " + l));
console.log(changed ? `Updated ${path.relative(process.cwd(), outFile)}.` : "No change to the community responses.");
