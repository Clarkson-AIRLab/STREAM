// Quick engine checks. Run: node tests/engine_check.js
const S = require("../src/engine.js");
const modes = [[3000, 40e-9, 1.6], [1500, 150e-9, 1.5]];
const r = S.run({ params: {}, modes, truth: S.CURRENT, cfgA: S.LEGACY, cfgB: S.CURRENT, noise: false });
const dj = r.invB.dj, tr = S.lognormal(dj, modes);
let a = 0, b = 0;
for (let i = 0; i < dj.length - 1; i++) { const w = Math.log(dj[i + 1] / dj[i]); a += 0.5 * (r.invB.x[i] + r.invB.x[i + 1]) * w; b += 0.5 * (tr[i] + tr[i + 1]) * w; }
const err = Math.abs(a / b - 1);
console.log(`Current-model inversion recovers total number within ${(err * 100).toFixed(1)}%`);
const gf = S.growthFactor(100e-9, 0.3, 0.3, 296.15);
console.log(`Growth factor, 100 nm, kappa 0.3, RH 30%: ${gf.toFixed(3)}`);
if (err > 0.05) { console.error("FAIL: inversion error above 5%"); process.exit(1); }
console.log("OK");

// Catalog: unique ids, usable values, a source for every entry
const C = require("../src/instruments.js");
const ids = new Set();
C.cpc.forEach((m) => {
  if (ids.has(m.id)) { console.error("FAIL: duplicate catalog id " + m.id); process.exit(1); }
  ids.add(m.id);
  const v = C.cpcParams(m);
  if (!(v.d50_nm > 0 && v.d0_nm >= 0 && v.d0_nm < v.d50_nm && v.tau_s > 0)) { console.error("FAIL: bad CPC values for " + m.id); process.exit(1); }
  if (!(m.sources && m.sources.length)) { console.error("FAIL: no source for " + m.id); process.exit(1); }
});
console.log(`Catalog: ${C.cpc.length} CPC models, ${C.systems.length} system templates`);

// Measured data: the same counts, written as 1 s concentration records, invert to the same total
const q = 0.3 / 60000 * 1e6, tb = 0.5, t = [], y = [];
for (let k = 0; k + 1 < r.counts.length; k += 2) { t.push((k + 1) * tb); y.push((r.counts[k] + r.counts[k + 1]) / q); }
const r2 = S.run({ params: {}, modes, truth: S.CURRENT, cfgA: S.LEGACY, cfgB: S.CURRENT, noise: false, measured: { t, y, conc: true, name: "check" } });
const tot = (inv) => { let s = 0; for (let i = 0; i < inv.dj.length - 1; i++) s += 0.5 * (inv.x[i] + inv.x[i + 1]) * Math.log(inv.dj[i + 1] / inv.dj[i]); return s; };
const merr = Math.abs(tot(r2.invB) / tot(r.invB) - 1);
console.log(`Measured-scan path reproduces the simulated inversion within ${(merr * 100).toFixed(2)}%`);
if (merr > 0.01) { console.error("FAIL: measured-scan inversion differs"); process.exit(1); }
console.log("OK");

// Mie: scattering efficiency against Bohren & Huffman's test case (m = 1.55, x = 5.213 → Qsca 3.1054)
{
  const n = 2001, th = [], mu = [];
  for (let j = 0; j < n; j++) { th.push(Math.PI * j / (n - 1)); mu.push(Math.cos(th[j])); }
  const I = S.mieIntensity(1.55, 0, 5.213, mu); let s2 = 0; const h = Math.PI / (n - 1);
  for (let j = 0; j < n; j++) s2 += (j === 0 || j === n - 1 ? 1 : j % 2 ? 4 : 2) * I[j] * Math.sin(th[j]);
  const q = 2 * s2 * h / 3 / (5.213 * 5.213);
  console.log(`Mie Qsca, m = 1.55, x = 5.213: ${q.toFixed(4)} (Bohren & Huffman 3.1054)`);
  if (Math.abs(q - 3.1054) > 0.002) { console.error("FAIL: Mie scattering efficiency"); process.exit(1); }
}
// Optical spectrometers: with the aerosol's own refractive index, inversion recovers the number in range
for (const e of C.ops) {
  const o = Object.assign(C.opsJob(C.opsParams(e), e.model), { rh: 0 });
  const modes3 = [[3000, 40e-9, 1.6], [1500, 150e-9, 1.5], [5, 1.5e-6, 1.8]];
  const rr = S.run({ params: { rh_src: 0, rh_inst: 0, n_re: 1.45 }, modes: modes3, truth: S.CURRENT, cfgA: S.LEGACY, cfgB: S.CURRENT, noise: false, ops: [o] }).ops[0];
  // inside the range every inversion covers (edge channels move with the assumed index), at most 5 µm
  const lo = Math.max(e.dmin_nm * 1.5, 250) * 1e-9, hi = Math.min(e.dmax_nm / 1.5, 5000, Math.max(700, e.dmin_nm * 4)) * 1e-9;
  const truthN = (a, b) => { let t = 0; for (let k = 0; k < 2000; k++) { const dd = a * Math.pow(b / a, (k + 0.5) / 2000); for (const [N, gm, sg] of modes3) { const ls = Math.log(sg); t += N / (Math.sqrt(2 * Math.PI) * ls) * Math.exp(-Math.pow(Math.log(dd / gm), 2) / (2 * ls * ls)) * Math.log(b / a) / 2000; } } return t; };
  // whole reported bins inside the range, against the true number over exactly those bins
  const err = (v) => { let s3 = 0, a = Infinity, b = 0; for (let i = 0; i < v.d.length; i++) if (v.lo[i] >= lo && v.hi[i] <= hi) { s3 += v.y[i] * Math.log(v.hi[i] / v.lo[i]); a = Math.min(a, v.lo[i]); b = Math.max(b, v.hi[i]); } return s3 / truthN(a, b) - 1; };
  const eB = err(rr.B), eA = err(rr.A);
  console.log(`${e.model}, n = 1.45: number in ${Math.round(lo * 1e9)}–${Math.round(hi * 1e9)} nm off by ${(eB * 100).toFixed(1)}% with the aerosol's index, ${(eA * 100).toFixed(0)}% with calibration sizes`);
  if (Math.abs(eB) > 0.05) { console.error("FAIL: optical inversion with the true index"); process.exit(1); }
}
console.log("OK");

// UHSAS optics against Ernie Lewis's Mie routines (Ernie's_Mie_Routines.ipf v1.01, UHSAS panel):
// partial scattering cross section into 33–75.2° and 104.8–147° at 1054 nm
{
  const inst = { key: "uhsas-check", wl: [[1054e-9, 1]], ranges: [[33, 75.2], [104.8, 147]] };
  const ref = [[200, 1.40, 3.54682e-16], [600, 1.52, 2.30215e-13], [850, 1.60, 9.45064e-13], [1300, 1.52, 1.42798e-12]];
  let worst = 0;
  ref.forEach(([D, m, v]) => { worst = Math.max(worst, Math.abs(S.opticalSignal(inst, D * 1e-9, m, 0) / v - 1)); });
  console.log(`UHSAS partial cross sections vs Ernie Lewis's code: largest difference ${(worst * 100).toFixed(3)}%`);
  if (worst > 1e-4) { console.error("FAIL: UHSAS cross sections"); process.exit(1); }
}
console.log("OK");

// Digital UHSAS of Lewis, Gasparik & Uin (2026, AS&T 60, 784): geometric diameters with partial
// scattering cross section 1.05e6 nm² (optical diameter 900 nm, PSL index 1.574), their Fig. 5 and 7
{
  const inst = { key: "uhsas-lewis", wl: [[1054e-9, 1]], ranges: [[33, 75.2], [104.8, 147]] };
  const sig = (D, m) => S.opticalSignal(inst, D * 1e-9, m, 0) * 1e18;
  const Dfor = (s, m) => { let lo = 700, hi = 1400; for (let k = 0; k < 60; k++) { const md = 0.5 * (lo + hi); if (sig(md, m) < s) lo = md; else hi = md; } return 0.5 * (lo + hi); };
  const ref = [[1.40, 1264], [1.45, 1111], [1.50, 988]];
  let worst = 0; ref.forEach(([m, D]) => { worst = Math.max(worst, Math.abs(Dfor(1.05e6, m) - D)); });
  console.log(`Lewis et al. (2026) digital UHSAS, geometric diameters at 1.05e6 nm²: largest difference ${worst.toFixed(1)} nm`);
  if (worst > 3) { console.error("FAIL: digital UHSAS diameters"); process.exit(1); }
}
console.log("OK");

// Digital Grimm 11-D of Lewis et al. (2026): geometric diameters at optical diameter 900 nm
{
  const inst = { key: "grimm-lewis", wl: [[683e-9, 1]], ranges: [[30, 150]] };
  const sig = (D, m) => S.opticalSignal(inst, D * 1e-9, m, 0);
  const Dg = (m) => { const t = sig(900, 1.585); let lo = 900, hi = 1600; for (let k = 0; k < 60; k++) { const md = 0.5 * (lo + hi); if (sig(md, m) < t) lo = md; else hi = md; } return 0.5 * (lo + hi); };
  const ref = [[1.40, 1120], [1.45, 1053], [1.50, 1000]];
  let worst = 0; ref.forEach(([m, D]) => { worst = Math.max(worst, Math.abs(Dg(m) / D - 1)); });
  console.log(`Lewis et al. (2026) digital Grimm, geometric diameters at optical 900 nm: largest difference ${(worst * 100).toFixed(1)}%`);
  if (worst > 0.01) { console.error("FAIL: digital Grimm diameters"); process.exit(1); }
}
console.log("OK");

// Retrieval: SMPS + UHSAS data simulated for a known aerosol (n = 1.47), with 5 % scatter, give back that index
{
  const logE = (a, b, n) => Array.from({ length: n + 1 }, (_, k) => a * Math.pow(b / a, k / n));
  const U = C.ops.find((x) => x.id === "dmt-uhsas");
  const mk = (kind, name, E, x) => Object.assign({ kind, name, lo: E.slice(0, -1), hi: E.slice(1), rh: 0.1 }, x);
  const meas = [mk("smps", "SMPS", logE(10e-9, 600e-9, 113), {}), mk("ops", "UHSAS", logE(60e-9, 1000e-9, 99), { ops: C.opsJob(C.opsParams(U), "UHSAS") })];
  const modesT = [[3000, 40e-9, 1.6], [1200, 170e-9, 1.5]];
  const pr = S.retrieve({ params: { n_re: 1.47 }, meas, predictOnly: true, modes: modesT }).instruments;
  let seed = 5; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  meas.forEach((m, k) => { m.y = pr[k].pred.map((v) => v * (1 + 0.05 * (2 * rnd() - 1))); });
  const r = S.retrieve({ params: {}, meas, fit: { n_re: true }, maxModes: 2 });
  const g = r.ranges.n_re;
  console.log(`Retrieval, SMPS + UHSAS: n = ${r.theta.n_re.toFixed(3)} (range ${g.lo.toFixed(3)}–${g.hi.toFixed(3)}; truth 1.470), modes at ${r.modes.map((m) => Math.round(m[1] * 1e9)).join(" and ")} nm`);
  if (Math.abs(r.theta.n_re - 1.47) > 0.01) { console.error("FAIL: retrieved refractive index"); process.exit(1); }
}
console.log("OK");
