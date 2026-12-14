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
