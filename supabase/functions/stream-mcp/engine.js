// engine.js — STREAM physics engine (JavaScript port of stream.py, with selectable models).
// Every component takes a model id; contributed models arrive as data (tables or parameters), never code.
(function (root) {
  "use strict";
  const KB = 1.380649e-23, E = 1.602176634e-19, EPS0 = 8.8541878128e-12, GRAV = 9.81;

  function erf(x) { // Abramowitz & Stegun 7.1.26
    const s = x < 0 ? -1 : 1; x = Math.abs(x);
    const t = 1 / (1 + 0.3275911 * x);
    return s * (1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x));
  }
  const epsF = (x) => x * erf(x) + Math.exp(-x * x) / Math.sqrt(Math.PI);
  const clamp = (v, a, b) => Math.min(Math.max(v, a), b);

  function gas(T, P) {
    return {
      T, P,
      mu: 1.83245e-5 * Math.pow(T / 296.15, 1.5) * (296.15 + 110.4) / (T + 110.4),
      lam: 67.3e-9 * (T / 296.15) * (101325 / P) * (1 + 110.4 / 296.15) / (1 + 110.4 / T),
    };
  }
  const SLIP = {
    kim2005: (kn) => 1 + kn * (1.165 + 0.483 * Math.exp(-0.997 / kn)),
    davies1945: (kn) => 1 + kn * (1.257 + 0.400 * Math.exp(-1.10 / kn)),
  };
  function physics(g, slipModel, chi) {
    chi = chi || 1;
    const sf = SLIP[slipModel] || SLIP.kim2005;
    const slip = (d) => sf(2 * g.lam / d);
    // d is the volume-equivalent diameter; chi is the dynamic shape factor (1 for spheres)
    const mobility = (d, k) => k * E * slip(d) / (3 * Math.PI * g.mu * chi * d);
    const diffusivity = (d) => KB * g.T * slip(d) / (3 * Math.PI * g.mu * chi * d);
    const dFromMobility = (Z, k) => {
      let lo = Math.log(0.3e-9), hi = Math.log(50e-6);
      for (let i = 0; i < 80; i++) { const mid = 0.5 * (lo + hi); if (mobility(Math.exp(mid), k) > Z) lo = mid; else hi = mid; }
      return Math.exp(0.5 * (lo + hi));
    };
    return { slip, mobility, diffusivity, dFromMobility, chi };
  }

  // ---- humidity: kappa-Köhler growth (Petters & Kreidenweis 2007) ----
  function growthFactor(dDry, kappa, rh, T) {
    if (!(kappa > 0) || !(rh > 0)) return 1;
    rh = Math.min(rh, 0.99);
    const A = 4 * 0.072 * 0.018015 / (8.314 * T * 997);
    const f = (x) => (x * x * x - 1) / (x * x * x - 1 + kappa) * Math.exp(A / (dDry * x)) - rh;
    let lo = 1, hi = 15;
    for (let i = 0; i < 60; i++) { const m = 0.5 * (lo + hi); if (f(m) < 0) lo = m; else hi = m; }
    return 0.5 * (lo + hi);
  }
  // particle at a given RH: wet diameter and density (volume-additive mixing with water)
  function wetState(cfg, p, dDry, rh, T) {
    const gf = cfg.growth === "kappa" ? growthFactor(dDry, p.kappa, rh, T) : 1;
    const g3 = gf * gf * gf;
    return { d: dDry * gf, rho: (p.rho + (g3 - 1) * 997) / g3, gf };
  }

  // ---- transport ----
  function diffPen(D, L, Q) {
    const m = Math.PI * D * L / Q;
    return m < 0.009 ? 1 - 2.56 * Math.pow(m, 2 / 3) + 1.2 * m + 0.177 * Math.pow(m, 4 / 3)
      : 0.819 * Math.exp(-3.657 * m) + 0.097 * Math.exp(-22.3 * m) + 0.032 * Math.exp(-57 * m);
  }
  function settlePen(vts, L, Dt, U) {
    const eps = clamp(3 * L * vts / (4 * Dt * U), 0, 1);
    const e13 = Math.cbrt(eps), s = Math.sqrt(Math.max(1 - Math.pow(eps, 2 / 3), 0));
    return clamp(1 - (2 / Math.PI) * (2 * eps * s - e13 * s + Math.asin(e13)), 0, 1);
  }
  function bendPen(model, stk, phiRad) {
    if (model === "crane1977") return clamp(1 - stk * phiRad, 0, 1);
    if (model === "pui1987") { const r = stk / 0.171; return Math.pow(1 + Math.pow(r, 0.452 * r + 2.242), -2 * phiRad / Math.PI); }
    return 1;
  }
  function tableInterp(tab, dnm) { // tab.x ascending diameters in nm, tab.y values; log-d interpolation, clamped ends
    const x = tab.x, y = tab.y, n = x.length; if (!n) return 1;
    if (dnm <= x[0]) return y[0]; if (dnm >= x[n - 1]) return y[n - 1];
    let i = 0; while (i < n - 2 && dnm > x[i + 1]) i++;
    const f = (Math.log(dnm) - Math.log(x[i])) / (Math.log(x[i + 1]) - Math.log(x[i]));
    return y[i] + f * (y[i + 1] - y[i]);
  }

  // ---- charging ----
  const W88 = {
    0: [-0.0003, -0.1014, 0.3073, -0.3372, 0.1023, -0.0105],
    1: [-2.3484, 0.6044, 0.4800, 0.0013, -0.1553, 0.0320],
    2: [-44.4756, 79.3772, -62.8900, 26.4492, -5.7480, 0.5049],
  };
  const poly10 = (coef, d) => { const x = Math.log10(d * 1e9); let s = 0; coef.forEach((a, i) => { s += a * Math.pow(x, i); }); return Math.pow(10, s); };
  function gunn(d, k, T, zr = 0.875) {
    const a = 2 * Math.PI * EPS0 * d * KB * T / (E * E);
    return E / Math.sqrt(4 * Math.PI * Math.PI * EPS0 * d * KB * T) * Math.exp(-Math.pow(k - a * Math.log(zr), 2) / (2 * a));
  }
  function chargeFraction(model, d, k, T, custom) {
    if (model === "gunn1956") return gunn(d, k, T);
    let c1 = W88[1], c2 = W88[2], min2 = 20e-9;
    if (model && model.startsWith("user:")) { const cm = custom[model]; if (cm) { c1 = cm.k1; c2 = cm.k2; min2 = (cm.min2 || 20) * 1e-9; } }
    if (k === 0) return d > 1e-6 ? gunn(d, 0, T) : poly10(W88[0], d);
    if (k === 1) return poly10(c1, d);
    if (k === 2) return d < min2 ? 0 : poly10(c2, d);
    return gunn(d, k, T);
  }

  const DEFAULT = {
    T: 296.15, P: 101325,
    line_L: 2.0, line_Dt: 4.6e-3, line_bends: 2, rho: 1000,
    impactor_d50: 700e-9, impactor_slope: 8, impactor_W: 0.508e-3, impactor_Q: null,
    r1: 9.37e-3, r2: 1.961e-2, L: 0.44369, dma_Leff: 13.0,
    qa: 0.3 / 60000, qsh: 3.0 / 60000,
    V1: 10, V2: 9500, t_scan: 60, t_bin: 0.5,
    t_plumb: 1.0, cpc_tau: 0.6, cpc_d50: 7e-9, cpc_d0: 3e-9,
    max_charge: 6,
    kappa: 0.3, rh_src: 0.3, rh_inst: 0.3, chi: 1.0, dil: 1, segments: null,
    n_re: 1.53, n_im: 0,   // dry-particle refractive index (visible; ammonium sulfate ≈ 1.53)
  };
  // model ids per component
  const CURRENT = { slip: "kim2005", line_diff: "gk1949", line_settle: "thomas", line_bend: "pui1987", impactor: "stk50",
    charging: "w88", charges: "multiple", dma_tf: "stolzenburg1988", dma_loss: "gk_leff", scanning: "trajectory",
    cpc_eff: "exp_d50", cpc_response: "mixing", growth: "kappa", aps_conv: "stokes", aps_eff: "curve", shape: "chi", ops_ri: "aerosol" };
  const LEGACY = { slip: "davies1945", line_diff: "none", line_settle: "none", line_bend: "none", impactor: "none",
    charging: "w88", charges: "single", dma_tf: "triangle", dma_loss: "none", scanning: "steady",
    cpc_eff: "none", cpc_response: "fixed_delay", growth: "none", aps_conv: "none", aps_eff: "none", shape: "sphere", ops_ri: "calibration" };

  // linear interpolation in ascending xs, clamped at the ends
  function interpLin(xs, ys, x) {
    const n = xs.length; if (x <= xs[0]) return ys[0]; if (x >= xs[n - 1]) return ys[n - 1];
    let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (xs[m] <= x) lo = m; else hi = m; }
    const t = (x - xs[lo]) / (xs[hi] - xs[lo] || 1); return ys[lo] + t * (ys[hi] - ys[lo]);
  }
  // first index with xs[i] > x (xs ascending)
  function upperIdx(xs, x) { let lo = 0, hi = xs.length; while (lo < hi) { const m = (lo + hi) >> 1; if (xs[m] <= x) lo = m + 1; else hi = m; } return lo; }
  // ---- Mie scattering (Bohren & Huffman 1983, BHMIE) ----
  // Mean of |S1|² and |S2|² (unpolarized light) at each cosine in mus, for a sphere with complex
  // refractive index mr + i·mi and size parameter x = πd/λ.
  function mieIntensity(mr, mi, x, mus) {
    const nang = mus.length, nstop = Math.floor(x + 4.05 * Math.cbrt(x) + 2);
    const yr = mr * x, yi = mi * x, ymod = Math.hypot(yr, yi), nmx = Math.max(nstop, Math.round(ymod)) + 15;
    // logarithmic derivative D_n(mx), downward recurrence: D_{n-1} = n/y − 1/(D_n + n/y)
    const Dr = new Float64Array(nmx + 1), Di = new Float64Array(nmx + 1);
    const y2 = yr * yr + yi * yi;
    for (let n = nmx; n >= 1; n--) {
      const nyr = n * yr / y2, nyi = -n * yi / y2;              // n / y
      const ar = Dr[n] + nyr, ai = Di[n] + nyi, a2 = ar * ar + ai * ai;
      Dr[n - 1] = nyr - ar / a2; Di[n - 1] = nyi + ai / a2;    // n/y − 1/(D + n/y)
    }
    const m2 = mr * mr + mi * mi;
    let psi0 = Math.cos(x), psi1 = Math.sin(x), chi0 = -Math.sin(x), chi1 = Math.cos(x);
    const pi0 = new Float64Array(nang), pi1 = new Float64Array(nang).fill(1);
    const s1r = new Float64Array(nang), s1i = new Float64Array(nang), s2r = new Float64Array(nang), s2i = new Float64Array(nang);
    for (let n = 1; n <= nstop; n++) {
      const fn = (2 * n + 1) / (n * (n + 1));
      const psi = (2 * n - 1) / x * psi1 - psi0, chi = (2 * n - 1) / x * chi1 - chi0;
      // xi = psi − i·chi, xi1 = psi1 − i·chi1
      // a_n: (D/m + n/x)
      const dmr = (Dr[n] * mr + Di[n] * mi) / m2 + n / x, dmi = (Di[n] * mr - Dr[n] * mi) / m2;
      let nr = dmr * psi - psi1, ni = dmi * psi;
      let dr = dmr * psi + dmi * chi - psi1, di = dmi * psi - dmr * chi + chi1;
      let q = dr * dr + di * di;
      const anr = (nr * dr + ni * di) / q, ani = (ni * dr - nr * di) / q;
      // b_n: (m·D + n/x)
      const mdr = mr * Dr[n] - mi * Di[n] + n / x, mdi = mr * Di[n] + mi * Dr[n];
      nr = mdr * psi - psi1; ni = mdi * psi;
      dr = mdr * psi + mdi * chi - psi1; di = mdi * psi - mdr * chi + chi1;
      q = dr * dr + di * di;
      const bnr = (nr * dr + ni * di) / q, bni = (ni * dr - nr * di) / q;
      for (let j = 0; j < nang; j++) {
        const mu = mus[j], pj = pi1[j], tau = n * mu * pj - (n + 1) * pi0[j];
        s1r[j] += fn * (anr * pj + bnr * tau); s1i[j] += fn * (ani * pj + bni * tau);
        s2r[j] += fn * (anr * tau + bnr * pj); s2i[j] += fn * (ani * tau + bni * pj);
        const pn = ((2 * n + 1) * mu * pj - (n + 1) * pi0[j]) / n;
        pi0[j] = pj; pi1[j] = pn;
      }
      psi0 = psi1; psi1 = psi; chi0 = chi1; chi1 = chi;
    }
    const out = new Float64Array(nang);
    for (let j = 0; j < nang; j++) out[j] = 0.5 * (s1r[j] * s1r[j] + s1i[j] * s1i[j] + s2r[j] * s2r[j] + s2i[j] * s2i[j]);
    return out;
  }
  // Light scattered into the collection optics (m², up to a constant): ∫ over each angle range of
  // I(θ)/k² · 2π sinθ dθ, averaged over the source spectrum. inst.wl: [[λ m, weight], ...],
  // inst.ranges: [[θ1°, θ2°], ...]. Full azimuth and unpolarized light are assumed.
  const MIE_CACHE = new Map();
  function opticalSignal(inst, d, mr, mi) {
    const key = inst.key + "|" + d.toPrecision(5) + "|" + mr.toFixed(4) + "|" + mi.toFixed(4);
    const hit = MIE_CACHE.get(key); if (hit !== undefined) return hit;
    let tot = 0;
    for (const [lam, w] of inst.wl) {
      const x = Math.PI * d / lam, k = 2 * Math.PI / lam;
      for (const [a1, a2] of inst.ranges) {
        const span = a2 - a1, n = Math.min(600, Math.max(24, Math.ceil(span * Math.max(x, 1) / 15))) | 1; // odd count for Simpson
        const th = Array.from({ length: n }, (_, j) => (a1 + span * j / (n - 1)) * Math.PI / 180);
        const I = mieIntensity(mr, mi, x, th.map(Math.cos));
        const h = span * Math.PI / 180 / (n - 1);
        let s = 0;
        for (let j = 0; j < n; j++) s += (j === 0 || j === n - 1 ? 1 : j % 2 ? 4 : 2) * I[j] * Math.sin(th[j]);
        tot += w * 2 * Math.PI * s * h / 3 / (k * k);
      }
    }
    if (MIE_CACHE.size > 200000) MIE_CACHE.clear();
    MIE_CACHE.set(key, tot);
    return tot;
  }

  function logspace(a, b, n) { const out = new Float64Array(n); for (let i = 0; i < n; i++) out[i] = Math.pow(10, a + (b - a) * i / (n - 1)); return out; }

  function Setup(params, custom) {
    const p = Object.assign({}, DEFAULT, params || {});
    custom = custom || {};
    const g = gas(p.T, p.P);
    const nd = 480, d = logspace(Math.log10(1e-9), Math.log10(20e-6), nd);
    const lnd = Array.from(d, Math.log), dlnd = new Float64Array(nd);
    for (let i = 0; i < nd; i++) dlnd[i] = i === 0 ? lnd[1] - lnd[0] : i === nd - 1 ? lnd[nd - 1] - lnd[nd - 2] : 0.5 * (lnd[i + 1] - lnd[i - 1]);
    const beta = p.qa / p.qsh;
    const tres = Math.PI * (p.r2 * p.r2 - p.r1 * p.r1) * p.L / (p.qsh + p.qa);
    const tauS = p.t_scan / Math.log(p.V2 / p.V1);
    const dt = 0.05;
    const tShift = p.t_delay != null ? p.t_delay : p.t_plumb + p.cpc_tau + 0.5 * tres;   // the delay a user would calibrate
    const nbins = Math.round((p.t_scan + tShift) / p.t_bin);
    const t0 = -(tres + p.t_plumb + 8 * p.cpc_tau + 2), tEnd = nbins * p.t_bin;
    const tEx = []; for (let t = t0; t <= tEnd + 1e-9; t += dt) tEx.push(t);
    const S = { p, g, d, lnd, dlnd, nd, beta, tres, tauS, dt, tShift, nbins, tEx };

    S.V = (t) => p.V1 * Math.exp(clamp(t, 0, p.t_scan) / tauS);
    S.Zstar = (V) => p.qsh * Math.log(p.r2 / p.r1) / (2 * Math.PI * p.L * V);
    S.Vbar = (t) => { let s = 0; for (let i = 0; i <= 40; i++) s += S.V(t - tres * i / 40); return s / 41; };

    S.timeMap = (delay, tau) => {
      let w;
      if (tau > 0) { const nl = Math.ceil(8 * tau / dt) + 1; w = []; for (let m = 0; m < nl; m++) w.push(Math.exp(-m * dt / tau) - Math.exp(-(m + 1) * dt / tau)); }
      else w = [1];
      const qcc = p.qa * 1e6;
      const M = Array.from({ length: nbins }, () => new Float64Array(tEx.length));
      tEx.forEach((te, j) => {
        for (let m = 0; m < w.length; m++) {
          const tc = te + delay + m * dt, idx = Math.floor(tc / p.t_bin);
          if (tc >= 0 && idx < nbins) M[idx][j] += w[m] * qcc * dt;
        }
      });
      return M;
    };

    const chiOf = (cfg) => (cfg.shape === "chi" ? Math.max(1, p.chi || 1) : 1);
    // impactor: penetration on aerodynamic diameter; d50 either rated (aerodynamic) or from the jet Stokes number
    S.impactorCut = (cfg) => {
      if (cfg.impactor === "stk50") {
        const W = p.impactor_W, Q = p.impactor_Q || p.qa, U = 4 * Q / (Math.PI * W * W);
        const target = 9 * g.mu * W * 0.24 / (1000 * U);         // Stk50 = 0.24 for a round jet
        const sl = physics(g, cfg.slip).slip;
        let lo = Math.log(1e-8), hi = Math.log(1e-4);
        for (let i = 0; i < 60; i++) { const m = 0.5 * (lo + hi), x = Math.exp(m); if (x * x * sl(x) < target) lo = m; else hi = m; }
        return Math.exp(0.5 * (lo + hi));
      }
      return p.impactor_d50;
    };
    // tubing as a list of segments, each with its own length, diameter, flow, bends and RH
    S.segmentsFor = (Qdefault) => (Array.isArray(p.segments) && p.segments.length ? p.segments
      : [{ L: p.line_L, D: p.line_Dt, Q: Qdefault, bends: p.line_bends, rh: p.rh_src }]);
    S.linePen = (cfg, ph, dDry, segs) => {
      let v = 1;
      for (const sg of segs) {
        if (!(sg.L > 0)) continue;
        const w = wetState(cfg, p, dDry, sg.rh == null ? p.rh_src : sg.rh, g.T), dw = w.d, cc = ph.slip(dw);
        const Q = sg.Q, D = sg.D || 4.6e-3, U = Q / (Math.PI * D * D / 4);
        if (cfg.line_diff === "gk1949") v *= clamp(diffPen(ph.diffusivity(dw), sg.L, Q), 0, 1);
        if (cfg.line_settle === "thomas") v *= settlePen(w.rho * dw * dw * GRAV * cc / (18 * g.mu * ph.chi), sg.L, D, U);
        if (cfg.line_bend !== "none" && sg.bends > 0) v *= bendPen(cfg.line_bend, w.rho * dw * dw * cc * U / (9 * g.mu * D * ph.chi), sg.bends * Math.PI / 2);
      }
      if (cfg.line_diff && cfg.line_diff.startsWith("user:") && custom[cfg.line_diff]) v *= clamp(tableInterp(custom[cfg.line_diff], dDry * 1e9), 0, 1);
      return v;
    };
    S.penetration = (cfg) => {
      const ph = physics(g, cfg.slip, chiOf(cfg));
      const pen = new Float64Array(nd), dw = new Float64Array(nd), segs = S.segmentsFor(p.qa), impCut = S.impactorCut(cfg);
      for (let i = 0; i < nd; i++) {
        const di = d[i], w = wetState(cfg, p, di, p.rh_inst, g.T), dd = w.d, dnm = dd * 1e9;
        let v = S.linePen(cfg, ph, di, segs);
        if (cfg.impactor === "logistic" || cfg.impactor === "stk50") v *= 1 / (1 + Math.pow(aeroFromWet(ph, dd, w.rho, ph.chi) / impCut, p.impactor_slope));
        else if (cfg.impactor === "geometric") v *= 1 / (1 + Math.pow(dd / p.impactor_d50, p.impactor_slope));
        else if (cfg.impactor && cfg.impactor.startsWith("user:") && custom[cfg.impactor]) v *= clamp(tableInterp(custom[cfg.impactor], dnm), 0, 1);
        if (cfg.dma_loss === "gk_leff") v *= clamp(diffPen(ph.diffusivity(dd), p.dma_Leff, p.qa), 0, 1);
        if (cfg.cpc_eff === "exp_d50") v *= 1 - Math.exp(-Math.LN2 * Math.max((dd - p.cpc_d0) / (p.cpc_d50 - p.cpc_d0), 0));
        else if (cfg.cpc_eff && cfg.cpc_eff.startsWith("user:") && custom[cfg.cpc_eff]) v *= clamp(tableInterp(custom[cfg.cpc_eff], dnm), 0, 1);
        pen[i] = v; dw[i] = dd;
      }
      return { pen, ph, dw };
    };

    // Scanning DMA transfer function from particle trajectories in laminar annular (Poiseuille) flow during an
    // exponential voltage ramp, referenced to the voltage at the time particles leave the column. Non-diffusing
    // trajectories (after Collins et al., 2004; Dubey & Dhaniyala, 2008); diffusion is added by Gaussian broadening.
    let TRAJ = null;
    S.trajTF = () => {
      if (TRAJ) return TRAJ;
      const r1 = p.r1, r2 = p.r2, L = p.L, Q = p.qa + p.qsh, lnr = Math.log(r2 / r1), tau = tauS, T = tres / tau;
      const f = (r) => (r2 * r2 - r * r) - (r2 * r2 - r1 * r1) * Math.log(r2 / r) / lnr;
      const NR = 4000, rr = new Float64Array(NR + 1), cum = new Float64Array(NR + 1);
      for (let i = 0; i <= NR; i++) rr[i] = r1 + (r2 - r1) * i / NR;
      for (let i = 1; i <= NR; i++) cum[i] = cum[i - 1] + 0.5 * (f(rr[i]) * rr[i] + f(rr[i - 1]) * rr[i - 1]) * (rr[i] - rr[i - 1]);
      const tot = cum[NR], Cu = Q / (2 * Math.PI * tot);
      const rOfPsi = (x) => { const tgt = x * tot; let lo = 0, hi = NR; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] < tgt) lo = m; else hi = m; } const fr = (tgt - cum[lo]) / (cum[hi] - cum[lo] || 1); return rr[lo] + fr * (rr[hi] - rr[lo]); };
      const uz = (r) => Cu * f(Math.min(r2, Math.max(r1, r)));
      const rOut = rOfPsi(p.qa / Q), Zs1 = S.Zstar(1), npsi = 32, nZ = 360;
      const lo = Math.log(0.55) - 1.25 * T, hi = Math.log(1.5), dlnZ = (hi - lo) / (nZ - 1);
      const x0 = Math.log(0.6), x1 = Math.log(1.45) + 1.15 * T, nb = 320, hb = (x1 - x0) / nb, hist = new Float64Array(nb);
      const dtI = Math.min(0.02, tres / 300), maxSteps = Math.ceil(10 * tres / dtI);
      for (let a = 0; a < nZ; a++) {
        const lnZ = lo + a * dlnZ, Z = Zs1 * Math.exp(lnZ);
        for (let b = 0; b < npsi; b++) {
          let r = rOfPsi(1 - (b + 0.5) / npsi * (p.qa / Q)), z = 0, t = 0;
          const fr = (rv, tv) => -Z * Math.exp(tv / tau) / (rv * lnr);
          for (let it = 0; it < maxSteps; it++) {
            const k1r = fr(r, t), k1z = uz(r);
            const k2r = fr(r + 0.5 * dtI * k1r, t + 0.5 * dtI), k2z = uz(r + 0.5 * dtI * k1r);
            const k3r = fr(r + 0.5 * dtI * k2r, t + 0.5 * dtI), k3z = uz(r + 0.5 * dtI * k2r);
            const k4r = fr(r + dtI * k3r, t + dtI), k4z = uz(r + dtI * k3r);
            const rn = r + dtI / 6 * (k1r + 2 * k2r + 2 * k3r + k4r), zn = z + dtI / 6 * (k1z + 2 * k2z + 2 * k3z + k4z);
            if (rn <= r1) break;
            if (zn >= L) {
              const q = (L - z) / (zn - z), rex = r + q * (rn - r), tex = t + q * dtI;
              if (rex <= rOut) { const xz = lnZ + tex / tau, k = Math.floor((xz - x0) / hb); if (k >= 0 && k < nb) hist[k] += dlnZ / npsi; }
              break;
            }
            r = rn; z = zn; t += dtI;
          }
        }
      }
      const om = new Float64Array(nb);
      for (let k = 0; k < nb; k++) om[k] = hist[k] / hb;
      const sm = new Float64Array(nb), kw = [1, 2, 3, 2, 1];
      for (let k = 0; k < nb; k++) { let s = 0, w = 0; for (let m = -2; m <= 2; m++) { const j = k + m; if (j >= 0 && j < nb) { s += kw[m + 2] * om[j]; w += kw[m + 2]; } } sm[k] = s / w; }
      const sig = [0]; for (let i = 0; i < 24; i++) sig.push(1e-3 * Math.pow(300, i / 23));
      const tabs = sig.map((sg) => {
        if (sg < hb / 3) return sm;
        const out = new Float64Array(nb), sl = sg, reachK = Math.ceil(4 * sl / hb);
        for (let k = 0; k < nb; k++) { let s = 0, w = 0; for (let m = -reachK; m <= reachK; m++) { const j = k + m, g = Math.exp(-0.5 * Math.pow(m * hb / sl, 2)); w += g; if (j >= 0 && j < nb) s += g * sm[j]; } out[k] = s / w; }
        return out;
      });
      TRAJ = { x0, hb, nb, sig, tabs, zmin: Math.exp(x0), zmax: Math.exp(x1) };
      return TRAJ;
    };
    S.trajTransfer = (Zt, sigma) => {
      const tr = S.trajTF(), xs = (Math.log(Zt) - tr.x0) / tr.hb - 0.5;
      if (!(xs >= 0) || xs > tr.nb - 1) return 0;
      const k = Math.floor(xs), fx = xs - k, s = sigma || 0, sg = tr.sig;
      let m = 0; while (m < sg.length - 2 && sg[m + 1] < s) m++;
      const fs = s <= sg[0] ? 0 : s >= sg[sg.length - 1] ? 1 : (s - sg[m]) / (sg[m + 1] - sg[m]);
      const at = (tab) => tab[k] + fx * ((tab[k + 1] || 0) - tab[k]);
      return Math.max(0, at(tr.tabs[m]) * (1 - fs) + at(tr.tabs[Math.min(m + 1, sg.length - 1)]) * fs);
    };

    // F: nbins x nd matrix, counts per unit dN/dlnd (#/cm3); optional per-charge pieces
    S.operator = (cfg, perCharge) => {
      const { pen, ph, dw } = S.penetration(cfg);
      const traj = cfg.scanning === "trajectory";
      const Zs = tEx.map((t) => S.Zstar(cfg.scanning === "residence" ? S.Vbar(t) : S.V(t)));
      const TR = traj ? S.trajTF() : null;
      const kmax = cfg.charges === "multiple" ? p.max_charge : 1;
      const gam = Math.pow(p.r1 / p.r2, 2), I = 0.5 * (1 + gam), kap = p.L * p.r2 / (p.r2 * p.r2 - p.r1 * p.r1);
      const Gf = 4 * Math.pow(1 + beta, 2) / (1 - gam) * (I + Math.pow(2 * (1 + beta) * kap, -2));
      const M = cfg.cpc_response === "mixing" ? S.timeMap(p.t_plumb, p.cpc_tau) : S.timeMap(tShift, 0);
      const parts = [];
      for (let k = 1; k <= kmax; k++) {
        const R = Array.from({ length: tEx.length }, () => new Float64Array(nd));
        for (let i = 0; i < nd; i++) {
          const fk = chargeFraction(cfg.charging, dw[i], k, g.T, custom) * pen[i] * dlnd[i];
          if (!(fk > 1e-14)) continue;
          const Zk = ph.mobility(dw[i], k);
          const sig = cfg.dma_tf === "stolzenburg1988" ? Math.sqrt(Gf * 2 * Math.PI * p.L * ph.diffusivity(dw[i]) / p.qsh) : null;
          const reach = beta + (sig ? 6 * sig : 0);
          for (let j = 0; j < tEx.length; j++) {
            const Zt = Zk / Zs[j];
            if (traj) { if (Zt > TR.zmin * 0.9 && Zt < TR.zmax * 1.1) R[j][i] = S.trajTransfer(Zt, sig) * fk; }
            else if (Math.abs(Zt - 1) < reach) R[j][i] = transfer(Zt, beta, sig) * fk;
          }
        }
        parts.push(matmul(M, R));
      }
      const F = parts.reduce((a, b) => addM(a, b));
      return perCharge ? { F, parts } : { F };
    };

    S.inversionGrid = (m = 64, cfg) => {
      const ph = physics(g, "kim2005", cfg ? chiOf(cfg) : 1);
      let zf = 1;
      if (cfg && cfg.scanning === "trajectory") { const tr = S.trajTF(); let b = 0; for (let k = 0; k < tr.nb; k++) if (tr.tabs[0][k] > tr.tabs[0][b]) b = k; zf = Math.exp(tr.x0 + (b + 0.5) * tr.hb); }
      let dlo = ph.dFromMobility(S.Zstar(p.V1) * zf, 1), dhi = ph.dFromMobility(S.Zstar(p.V2) * zf, 1);
      if (cfg && cfg.growth === "kappa") { dlo /= growthFactor(dlo, p.kappa, p.rh_inst, g.T); dhi /= growthFactor(dhi, p.kappa, p.rh_inst, g.T); }
      return logspace(Math.log10(dlo), Math.log10(dhi), m);
    };
    S.hat = (dj) => {
      const m = dj.length, xj = Array.from(dj, Math.log);
      const H = Array.from({ length: nd }, () => new Float64Array(m));
      for (let i = 0; i < nd; i++) {
        const x = lnd[i]; if (x < xj[0] || x > xj[m - 1]) continue;
        let j = 0; while (j < m - 2 && x > xj[j + 1]) j++;
        const f = (x - xj[j]) / (xj[j + 1] - xj[j]); H[i][j] = 1 - f; H[i][j + 1] = f;
      }
      return H;
    };
    // Fover: a forward operator to use instead of this setup's own (an external mixture's, for inversion B)
    S.invert = (counts, cfg, m = 64, Fover) => {
      const dj = S.inversionGrid(m, cfg);
      const A = matmul(Fover || S.operator(cfg).F, S.hat(dj));
      const r = smoothNNLS(A, counts, m);
      return { dj: Array.from(dj), x: r.x, fit: r.fit };
    };
    // Invert counts from any linear instrument (rows: channels × fine grid) onto m sizes spanning where it responds.
    // Used for APS and optical counters when the inversion knows the aerosol is an external mixture.
    S.invertRows = (counts, rows, m = 40) => {
      const col = new Float64Array(nd); rows.forEach((r) => { for (let i = 0; i < nd; i++) col[i] += r[i]; });
      const mx = Math.max(...col); let i0 = 0, i1 = nd - 1;
      while (i0 < nd - 1 && col[i0] < 1e-3 * mx) i0++; while (i1 > 0 && col[i1] < 1e-3 * mx) i1--;
      if (i1 <= i0 + 2) return { d: [], y: [] };
      const dj = logspace(Math.log10(d[i0]), Math.log10(d[i1]), m);
      const A = matmul(rows, S.hat(dj)), r = smoothNNLS(A, counts, m);
      const D = Array.from(dj), e = D.map((v, i) => (i === 0 ? v / Math.sqrt(D[1] / v) : Math.sqrt(D[i - 1] * v))); e.push(D[m - 1] * Math.sqrt(D[m - 1] / D[m - 2]));
      return { d: D, y: r.x, lo: e.slice(0, -1), hi: e.slice(1), edges: e, fit: r.fit, mixture: true };
    };

    // ---- measured scan data → counts per STREAM time bin ----
    // m = { t: [s from scan start, centre of each record], y: [values], conc: true if y is a concentration
    // in cm⁻³ (converted with the DMA aerosol flow and each record's duration), dt: optional record duration }.
    // Records are spread over the bins they overlap. Bins no record covers come back as NaN.
    S.binMeasured = (m) => {
      const n = m.t.length, out = new Float64Array(nbins), cover = new Float64Array(nbins), qcc = p.qa * 1e6;
      for (let i = 0; i < n; i++) {
        const dt = m.dt || (n > 1 ? (i === 0 ? m.t[1] - m.t[0] : i === n - 1 ? m.t[n - 1] - m.t[n - 2] : 0.5 * (m.t[i + 1] - m.t[i - 1])) : p.t_bin);
        if (!(dt > 0) || !Number.isFinite(m.y[i])) continue;
        const a = m.t[i] - dt / 2, b = m.t[i] + dt / 2, c = m.conc ? m.y[i] * qcc * dt : m.y[i];
        for (let k = Math.max(0, Math.floor(a / p.t_bin)); k < nbins && k * p.t_bin < b; k++) {
          const ov = Math.min(b, (k + 1) * p.t_bin) - Math.max(a, k * p.t_bin);
          if (ov > 0) { out[k] += c * ov / dt; cover[k] += ov; }
        }
      }
      return Array.from(out, (v, k) => (cover[k] >= 0.5 * p.t_bin ? v * p.t_bin / cover[k] : NaN));
    };

    // ---- APS (time-of-flight aerodynamic sizing; Stokes-regime conversion) ----
    const RHO0 = 1000;
    const apsEdges = Array.from({ length: 52 }, (_, k) => 0.523e-6 * Math.pow(10, k / 32));
    const aeroFromWet = (ph, dw, rho, chi) => { // solve da^2 Cc(da) = rho/(rho0 chi) dw^2 Cc(dw)
      const T = rho / (RHO0 * chi) * dw * dw * ph.slip(dw);
      let lo = Math.log(dw) - 3, hi = Math.log(dw) + 3;
      for (let i = 0; i < 60; i++) { const m = 0.5 * (lo + hi), x = Math.exp(m); if (x * x * ph.slip(x) < T) lo = m; else hi = m; }
      return Math.exp(0.5 * (lo + hi));
    };
    const apsEff = (a, da) => 1 / (1 + Math.pow(a.d50lo / da, 6)) / (1 + Math.pow(da / a.cut, 6));
    S.apsForward = (cfg, a) => {
      const ph = physics(g, cfg.slip, chiOf(cfg)), segs = a.segments && a.segments.length ? a.segments : S.segmentsFor(a.Q);
      const E2 = a.edges || apsEdges, nc = E2.length - 1, lne = E2.map(Math.log), sig = Math.log(Math.max(a.res, 1.001));
      const rows = Array.from({ length: nc }, () => new Float64Array(nd));
      const qcc = a.Q * 1e6;
      for (let i = 0; i < nd; i++) {
        if (d[i] < 0.15e-6) continue;
        const w = wetState(cfg, p, d[i], a.rh, g.T);
        const da = aeroFromWet(ph, w.d, w.rho, ph.chi);
        const wgt = S.linePen(cfg, ph, d[i], segs) * apsEff(a, da) * dlnd[i] * qcc * a.t;
        if (!(wgt > 1e-14)) continue;
        const x = Math.log(da);
        for (let c = 0; c < nc; c++) {
          const pr = 0.5 * (erf((lne[c + 1] - x) / (Math.SQRT2 * sig)) - erf((lne[c] - x) / (Math.SQRT2 * sig)));
          if (pr > 1e-9) rows[c][i] = pr * wgt;
        }
      }
      return rows;
    };
    S.apsInvert = (counts, cfg, a) => {
      const ph = physics(g, cfg.slip, chiOf(cfg)), segs = a.segments && a.segments.length ? a.segments : S.segmentsFor(a.Q);
      const toDry = (da) => {
        if (cfg.aps_conv !== "stokes") return da;           // report aerodynamic size as if it were the particle size
        let dDry = da / Math.sqrt(p.rho / RHO0);
        for (let it = 0; it < 30; it++) {                      // fixed point on dry diameter
          const w = wetState(cfg, p, dDry, a.rh, g.T);
          const daGuess = aeroFromWet(ph, w.d, w.rho, ph.chi);
          dDry *= da / daGuess;
        }
        return dDry;
      };
      const out = { d: [], y: [], da: [] };
      for (let c = 0; c < counts.length; c++) {
        const lo = apsEdges[c], hi = apsEdges[c + 1], dac = Math.sqrt(lo * hi);
        const eff = cfg.aps_eff === "curve" ? apsEff(a, dac) : 1;
        const dl = toDry(lo), dh = toDry(hi), dc = Math.sqrt(dl * dh);
        const pen = S.linePen(cfg, ph, dc, segs);
        if (eff < 0.05 || pen < 0.05) continue;
        out.d.push(dc); out.da.push(dac);
        out.y.push(counts[c] / (a.Q * 1e6 * a.t * eff * pen * Math.log(dh / dl)));
      }
      return out;
    };
    S.apsEdges = apsEdges;

    // ---- kernels for retrieval: reported dN/dlog10D in the user's bins from dN/dlnD on the size grid ----
    // SMPS as reported by its own software: mobility diameter at the DMA humidity, line losses not corrected.
    S.smpsReportedRows = (cfg, m) => {
      const ph = physics(g, cfg.slip, chiOf(cfg)), ph1 = physics(g, cfg.slip, 1), segs = m.segments && m.segments.length ? m.segments : S.segmentsFor(m.Q || p.qa);
      const lnDm = Array.from(d, (di) => { const w = wetState(cfg, p, di, m.rh, g.T); return Math.log(ph1.dFromMobility(ph.mobility(w.d, 1), 1)); });
      const lo = m.lo.map(Math.log), hi = m.hi.map(Math.log), nc = lo.length, NSUB = 8;
      const rows = Array.from({ length: nc }, () => new Float64Array(nd));
      for (let i = 0; i < nd; i++) {
        const a = i > 0 ? 0.5 * (lnDm[i - 1] + lnDm[i]) : lnDm[i], b = i < nd - 1 ? 0.5 * (lnDm[i] + lnDm[i + 1]) : lnDm[i];
        if (b < lo[0] || a > hi[nc - 1]) continue;
        const pen = S.linePen(cfg, ph, d[i], segs);
        for (let k = 0; k < NSUB; k++) {
          const x = a + (b - a) * (k + 0.5) / NSUB, c = upperIdx(lo, x) - 1;
          if (c >= 0 && x < hi[c]) rows[c][i] += pen * dlnd[i] / NSUB / Math.log10(m.hi[c] / m.lo[c]);
        }
      }
      return rows;
    };

    // ---- optical particle spectrometers (UHSAS, POPS, CMASS, ...) ----
    // o = { name, wl: [[λ m, w]], ranges: [[θ1°, θ2°]], cal: [n, k] of the calibration material, dmin, dmax (m),
    //       channels, sig (ln spread of the pulse height), Q (m³/s), t (s), segments, rh, dil }
    // The instrument sets channel thresholds at the light scattered by calibration particles of the
    // channel-edge sizes. A particle lands in a channel by the light it scatters, so its reported size
    // depends on its refractive index. Inversion turns thresholds back into sizes with an assumed index.
    const WATER_N = 1.333;
    const opsInst = (o) => ({ key: [o.wl.map((v) => v.join(":")).join(","), o.ranges.map((v) => v.join(":")).join(",")].join("/"), wl: o.wl, ranges: o.ranges });
    // fine size grid for the optical response: finer than the instrument channels, so the
    // optical-to-geometric size mapping is resolved (coarser sampling smears or aliases it)
    const opsGrid = (o) => { const a = o.dmin * 0.35, b = Math.min(o.dmax * 1.6, 40e-6), nch = o.edgesCal ? o.edgesCal.length - 1 : o.channels; return logspace(Math.log10(a), Math.log10(b), Math.min(o.gridMax || 1600, Math.max(o.gridMin || 400, Math.ceil(Math.log(b / a) / Math.log(1 + 0.25 * (Math.pow(o.dmax / o.dmin, 1 / nch) - 1)))))); };
    const monotone = (arr) => { const m = Float64Array.from(arr); for (let i = 1; i < m.length; i++) m[i] = Math.max(m[i], m[i - 1]); return m; };
    // refractive index of a particle grown at rh (volume mixing with water)
    const wetIndex = (cfgG, dDry, rh) => {
      const gf = cfgG === "kappa" ? growthFactor(dDry, p.kappa, rh, g.T) : 1, f = 1 / (gf * gf * gf);
      return { d: dDry * gf, n: f * p.n_re + (1 - f) * WATER_N, k: f * p.n_im };
    };
    const opsEdges = (o) => o.edgesCal || Array.from({ length: o.channels + 1 }, (_, k) => o.dmin * Math.pow(o.dmax / o.dmin, k / o.channels));
    S.opsThresholds = (o) => {
      const inst = opsInst(o), G = opsGrid(o);
      const R = monotone(Array.from(G, (dd) => opticalSignal(inst, dd, o.cal[0], o.cal[1])));
      return opsEdges(o).map((e) => Math.exp(interpLin(Array.from(G, Math.log), Array.from(R, Math.log), Math.log(e))));
    };
    S.opsForward = (cfg, o) => {
      const ph = physics(g, cfg.slip, chiOf(cfg)), segs = o.segments && o.segments.length ? o.segments : S.segmentsFor(o.Q);
      const inst = opsInst(o), T = S.opsThresholds(o).map(Math.log), nc = T.length - 1, sig = Math.max(o.sig, 0.005);
      const rows = Array.from({ length: nc }, () => new Float64Array(nd)), qcc = o.Q * 1e6;
      // light scattered by this aerosol on the fine grid (dry size; wet size and index at the instrument)
      const G = opsGrid(o), lnG = Array.from(G, Math.log);
      const lnSG = Array.from(G, (dd) => { const w = wetIndex(cfg.growth, dd, o.rh); return Math.log(opticalSignal(inst, w.d, w.n, w.k)); });
      const NSUB = 16;
      for (let i = 0; i < nd; i++) {
        const l = lnd[i], h = 0.5 * dlnd[i];
        if (l + h < lnG[0] || l - h > lnG[lnG.length - 1]) continue;
        const wgt = S.linePen(cfg, ph, d[i], segs) * dlnd[i] * qcc * o.t;
        if (!(wgt > 1e-14)) continue;
        // average over the engine size cell, so channels narrower than the cell are filled correctly
        const acc = new Float64Array(nc);
        for (let k = 0; k < NSUB; k++) {
          const ls = l - h + (2 * h) * (k + 0.5) / NSUB;
          if (ls < lnG[0] || ls > lnG[lnG.length - 1]) continue;
          const x = interpLin(lnG, lnSG, ls);
          const c0 = Math.max(0, upperIdx(T, x - 6 * sig) - 1), c1 = Math.min(nc, upperIdx(T, x + 6 * sig) + 1);
          for (let c = c0; c < c1; c++) acc[c] += 0.5 * (erf((T[c + 1] - x) / (Math.SQRT2 * sig)) - erf((T[c] - x) / (Math.SQRT2 * sig)));
        }
        for (let c = 0; c < nc; c++) { const pr = acc[c] / NSUB; if (pr > 1e-9) rows[c][i] = pr * wgt; }
      }
      // community-corrected response: measured ÷ predicted, by channel (calibration) size
      if (o.factor && o.factor.x && o.factor.x.length > 1) {
        const ed = opsEdges(o), lx = o.factor.x.map(Math.log);
        rows.forEach((r, c) => { const f = interpLin(lx, o.factor.y, Math.log(Math.sqrt(ed[c] * ed[c + 1]))); for (let i = 0; i < r.length; i++) r[i] *= f; });
      }
      return rows;
    };
    S.opsInvert = (counts, cfg, o) => {
      const ph = physics(g, cfg.slip, chiOf(cfg)), segs = o.segments && o.segments.length ? o.segments : S.segmentsFor(o.Q);
      let edges;
      if (cfg.ops_ri === "aerosol") {
        // the same thresholds read as sizes of particles with the aerosol's own index (wet if growth is modeled)
        const inst = opsInst(o), G = opsGrid(o), lnG = Array.from(G, Math.log);
        const R = monotone(Array.from(G, (dd) => { const w = wetIndex(cfg.growth, dd, o.rh); return opticalSignal(inst, w.d, w.n, w.k); }));
        const lnR = Array.from(R, Math.log);
        edges = S.opsThresholds(o).map((t) => Math.exp(interpLin(lnR, lnG, Math.log(t))));   // dry sizes
      } else {
        edges = opsEdges(o);     // calibration-equivalent sizes, as the instrument reports them
        if (cfg.growth === "kappa" && o.rh > 0) edges = edges.map((e) => { let dd = e; for (let it = 0; it < 20; it++) dd = e / growthFactor(dd, p.kappa, o.rh, g.T); return dd; });
      }
      // optionally combine every n channels into one (coarser reported bins)
      const n = Math.max(1, o.merge || 1);
      if (n > 1) {
        const cc = [], ee = [edges[0]];
        for (let c = 0; c < counts.length; c += n) { let s2 = 0; for (let k = c; k < Math.min(c + n, counts.length); k++) s2 += counts[k]; cc.push(s2); ee.push(edges[Math.min(c + n, counts.length)]); }
        counts = cc; edges = ee;
      }
      const out = { d: [], y: [], lo: [], hi: [], edges };
      for (let c = 0; c < counts.length; c++) {
        const lo = edges[c], hi = edges[c + 1];
        if (!(hi > lo * 1.0005)) continue;
        const dc = Math.sqrt(lo * hi), pen = S.linePen(cfg, ph, dc, segs);
        if (pen < 0.05) continue;
        out.d.push(dc); out.lo.push(lo); out.hi.push(hi); out.y.push(counts[c] / (o.Q * 1e6 * o.t * pen * Math.log(hi / lo)));
      }
      return out;
    };

    // ---- probe: the aerosol at any point of the setup ----
    // pr = { segments, rh, dil, impactor, neutralized, dmaV (volts or null), cpc, dmaLoss }
    S.probe = (cfg, n, pr) => {
      const ph = physics(g, cfg.slip, chiOf(cfg)), segs = pr.segments || [];
      const cut = pr.impactor && cfg.impactor !== "none" ? S.impactorCut(cfg) : null;
      const kmax = cfg.charges === "multiple" ? p.max_charge : 1;
      const gam = Math.pow(p.r1 / p.r2, 2), I = 0.5 * (1 + gam), kap = p.L * p.r2 / (p.r2 * p.r2 - p.r1 * p.r1);
      const Gf = 4 * Math.pow(1 + beta, 2) / (1 - gam) * (I + Math.pow(2 * (1 + beta) * kap, -2));
      const Zs = pr.dmaV ? S.Zstar(pr.dmaV) : null;
      const dil = Math.max(1, pr.dil || 1);
      const x = new Float64Array(nd), pen = new Float64Array(nd), here = new Float64Array(nd), single = new Float64Array(nd);
      for (let i = 0; i < nd; i++) {
        const w = wetState(cfg, p, d[i], pr.rh, g.T); x[i] = w.d;
        let v = S.linePen(cfg, ph, d[i], segs);
        if (cut) v *= cfg.impactor === "geometric" ? 1 / (1 + Math.pow(w.d / p.impactor_d50, p.impactor_slope)) : 1 / (1 + Math.pow(aeroFromWet(ph, w.d, w.rho, ph.chi) / cut, p.impactor_slope));
        if (pr.factor) v *= pr.factor[i];
        if (Zs) {
          if (pr.dmaLoss && cfg.dma_loss === "gk_leff") v *= clamp(diffPen(ph.diffusivity(w.d), p.dma_Leff, p.qa), 0, 1);
          const sig = cfg.dma_tf === "stolzenburg1988" ? Math.sqrt(Gf * 2 * Math.PI * p.L * ph.diffusivity(w.d) / p.qsh) : null;
          let tot = 0, one = 0;
          for (let k = 1; k <= kmax; k++) {
            const Zt = ph.mobility(w.d, k) / Zs;
            const om = Math.abs(Zt - 1) < beta + (sig ? 6 * sig : 0) ? transfer(Zt, beta, sig) : 0;
            const c = chargeFraction(cfg.charging, w.d, k, g.T, custom) * om;
            tot += c; if (k === 1) one = c;
          }
          single[i] = v * one; v *= tot;
        }
        if (pr.cpc && cfg.cpc_eff === "exp_d50") { const e = 1 - Math.exp(-Math.LN2 * Math.max((w.d - p.cpc_d0) / (p.cpc_d50 - p.cpc_d0), 0)); v *= e; single[i] *= e; }
        pen[i] = v; here[i] = n[i] * v / dil; single[i] = n[i] * single[i] / dil;
      }
      // re-express per log interval of the size at this point's humidity
      const jac = (i) => { const a = Math.max(0, i - 1), b = Math.min(nd - 1, i + 1); const r = Math.log(x[b] / x[a]) / Math.log(d[b] / d[a]); return r > 0 ? r : 1; };
      const integ = (arr, lo, hi) => { let t = 0; for (let i = 0; i < nd; i++) if (x[i] >= lo && x[i] <= hi) t += arr[i] * dlnd[i]; return t; };
      const out = {
        x: Array.from(pr.dry ? d : x), d: Array.from(d), pen: Array.from(pen),
        here: Array.from(here, (v, i) => (pr.dry ? v : v / jac(i))), single: Zs ? Array.from(single, (v, i) => (pr.dry ? v : v / jac(i))) : null,
        src: Array.from(n),
        Nsrc: integ(n, 0, 1), Nhere: integ(here, 0, 1), cut, cutGeo: cut ? S.geometricCut(cfg) : null,
        gf100: growthFactor(100e-9, cfg.growth === "kappa" ? p.kappa : 0, pr.rh, g.T),
      };
      if (Zs) {
        const k1 = ph.dFromMobility(Zs, 1), k2 = kmax >= 2 ? ph.dFromMobility(Zs, 2) : null, k3 = kmax >= 3 ? ph.dFromMobility(Zs, 3) : null;
        out.dma = { V: pr.dmaV, d1: k1, d2: k2, d3: k3, N: out.Nhere, Nsingle: integ(single, 0, 1) };
      }
      if (pr.neutralized) {
        out.charges = [20e-9, 50e-9, 100e-9, 300e-9, 1000e-9].map((dd) => {
          const f = [1, 2, 3].map((k) => chargeFraction(cfg.charging, dd, k, g.T, custom));
          return { d: dd, f0: chargeFraction("w88", dd, 0, g.T, custom), f1: f[0], f2: f[1], f3: f[2] };
        });
      }
      return out;
    };
    // geometric (dry, volume-equivalent) size at which the truth impactor removes half the particles
    S.geometricCut = (cfg) => {
      const ph = physics(g, cfg.slip, chiOf(cfg)), cut = S.impactorCut(cfg);
      if (cfg.impactor === "geometric") return cut;
      let lo = Math.log(1e-8), hi = Math.log(1e-4);
      for (let i = 0; i < 60; i++) { const m = 0.5 * (lo + hi), w = wetState(cfg, p, Math.exp(m), p.rh_inst, g.T); if (aeroFromWet(ph, w.d, w.rho, ph.chi) < cut) lo = m; else hi = m; }
      return Math.exp(0.5 * (lo + hi));
    };
    // ---- transfer function of a single block, as a function of dry particle diameter ----
    // spec.kind: tube | impactor | dryer | neutralizer | dma | cpc | aps | diluter
    S.blockCurves = (cfg, spec) => {
      const ph = physics(g, cfg.slip, chiOf(cfg)), x = Array.from(d, (v) => v * 1e9);
      const out = { x, series: [], yLabel: "Transmission (fraction)", yMax: 1.05, notes: [] };
      const each = (f) => Array.from(d, f);
      const rh = spec.rh == null ? p.rh_inst : spec.rh;
      const wet = (di, r) => wetState(cfg, p, di, r == null ? rh : r, g.T);
      if (spec.kind === "tube" || spec.kind === "dryer") {
        const L = spec.kind === "dryer" ? spec.L : spec.L, D = spec.D || 4.6e-3, Q = spec.Q || p.qa, U = Q / (Math.PI * D * D / 4);
        const rhT = spec.kind === "dryer" ? spec.rhOut : rh;
        const dif = each((di) => { const w = wet(di, rhT); return cfg.line_diff === "gk1949" ? clamp(diffPen(ph.diffusivity(w.d), L, Q), 0, 1) : 1; });
        const set = each((di) => { const w = wet(di, rhT); return cfg.line_settle === "thomas" ? settlePen(w.rho * w.d * w.d * GRAV * ph.slip(w.d) / (18 * g.mu * ph.chi), L, D, U) : 1; });
        const bnd = each((di) => { const w = wet(di, rhT); return cfg.line_bend !== "none" && spec.bends > 0 ? bendPen(cfg.line_bend, w.rho * w.d * w.d * ph.slip(w.d) * U / (9 * g.mu * D * ph.chi), spec.bends * Math.PI / 2) : 1; });
        out.series.push({ name: "Total", y: dif.map((v, i) => v * set[i] * bnd[i]), main: true },
          { name: "Diffusion", y: dif }, { name: "Settling", y: set });
        if (spec.bends > 0) out.series.push({ name: "Bends", y: bnd });
        out.notes.push(`L = ${(+L).toFixed(2)} m, inner diameter ${(D * 1e3).toFixed(2)} mm, flow ${(Q * 60000).toFixed(2)} L/min${spec.bends ? `, ${spec.bends} × 90° bends` : ""}, RH ${Math.round(rhT * 100)}%.`);
        if (spec.kind === "dryer") {
          out.growth = { name: "Growth factor", yIn: each((di) => wet(di, spec.rhIn).gf), yOut: each((di) => wet(di, spec.rhOut).gf), rhIn: spec.rhIn, rhOut: spec.rhOut };
          out.notes.push(`Particles enter at ${Math.round(spec.rhIn * 100)}% RH and leave at ${Math.round(spec.rhOut * 100)}% RH (κ = ${p.kappa}).`);
        }
      } else if (spec.kind === "impactor") {
        const cut = cfg.impactor === "none" ? null : S.impactorCut(cfg);
        if (!cut) { out.notes.push("The selected Truth model ignores the impactor."); out.series.push({ name: "Penetration", y: each(() => 1), main: true }); }
        else {
          out.series.push({ name: "Penetration", main: true, y: each((di) => { const w = wet(di); const dd = cfg.impactor === "geometric" ? w.d : aeroFromWet(ph, w.d, w.rho, ph.chi); return 1 / (1 + Math.pow(dd / cut, p.impactor_slope)); }) });
          out.series.push({ name: "Against aerodynamic diameter", y: each((di) => 1 / (1 + Math.pow(di / cut, p.impactor_slope))) });
          out.notes.push(`Cut ${Math.round(cut * 1e9)} nm aerodynamic = ${Math.round(S.geometricCut(cfg) * 1e9)} nm particle size at density ${p.rho} kg/m³, χ ${chiOf(cfg)}, RH ${Math.round(rh * 100)}%. The dashed curve uses aerodynamic diameter on the x axis.`);
        }
      } else if (spec.kind === "neutralizer") {
        out.yLabel = "Fraction of particles";
        const ks = [0, 1, 2, 3];
        ks.forEach((k) => out.series.push({ name: k === 0 ? "Neutral" : `+${k}`, main: k === 1, y: each((di) => { const w = wet(di); return k === 2 && cfg.charges === "single" ? 0 : chargeFraction(k === 0 ? "w88" : cfg.charging, w.d, k, g.T, custom); }) }));
        out.notes.push("Positive charge states; the negative side is similar. Multiple charges are only counted when the Multiple charging model is on.");
      } else if (spec.kind === "dma") {
        const V = spec.V, Zs = S.Zstar(V), kmax = cfg.charges === "multiple" ? p.max_charge : 1;
        const gam = Math.pow(p.r1 / p.r2, 2), I = 0.5 * (1 + gam), kap = p.L * p.r2 / (p.r2 * p.r2 - p.r1 * p.r1);
        const Gf = 4 * Math.pow(1 + beta, 2) / (1 - gam) * (I + Math.pow(2 * (1 + beta) * kap, -2));
        const om = (w, k) => { const sig = cfg.dma_tf === "stolzenburg1988" ? Math.sqrt(Gf * 2 * Math.PI * p.L * ph.diffusivity(w.d) / p.qsh) : null; const Zt = ph.mobility(w.d, k) / Zs; return Math.abs(Zt - 1) < beta + (sig ? 6 * sig : 0) ? transfer(Zt, beta, sig) : 0; };
        const loss = (w) => cfg.dma_loss === "gk_leff" ? clamp(diffPen(ph.diffusivity(w.d), p.dma_Leff, p.qa), 0, 1) : 1;
        out.yLabel = "Fraction transmitted";
        out.series.push({ name: "Transfer function Ω (+1)", main: true, y: each((di) => om(wet(di), 1)) });
        out.series.push({ name: "With charging and losses, all charges", y: each((di) => { const w = wet(di); let t = 0; for (let k = 1; k <= kmax; k++) t += chargeFraction(cfg.charging, w.d, k, g.T, custom) * om(w, k); return t * loss(w); }) });
        const d1 = ph.dFromMobility(Zs, 1);
        out.notes.push(`At ${V < 100 ? V.toFixed(1) : Math.round(V)} V the DMA selects ${Math.round(d1 * 1e9)} nm singly charged particles (β = ${beta.toFixed(2)}, ${cfg.dma_tf === "stolzenburg1988" ? "diffusing" : "triangular"} transfer function). Peaks at larger sizes in the second curve are multiply charged particles.`);
      } else if (spec.kind === "cpc") {
        out.yLabel = "Counting efficiency";
        out.series.push({ name: "Counting efficiency", main: true, y: each((di) => { const w = wet(di); return cfg.cpc_eff === "exp_d50" ? 1 - Math.exp(-Math.LN2 * Math.max((w.d - p.cpc_d0) / (p.cpc_d50 - p.cpc_d0), 0)) : cfg.cpc_eff && cfg.cpc_eff.startsWith("user:") && custom[cfg.cpc_eff] ? clamp(tableInterp(custom[cfg.cpc_eff], w.d * 1e9), 0, 1) : 1; }) });
        out.notes.push(`d50 ${(p.cpc_d50 * 1e9).toFixed(1)} nm, no counts below ${(p.cpc_d0 * 1e9).toFixed(1)} nm. Mixing time ${p.cpc_tau} s smears the signal in time; that is not shown here.`);
      } else if (spec.kind === "ops") {
        const o = spec.o, inst = opsInst(o), T = S.opsThresholds(o), sg = Math.max(o.sig, 0.005);
        const l0 = Math.log(T[0]), l1 = Math.log(T[T.length - 1]), dlo = o.dmin * 0.3;
        out.yLabel = "Counting efficiency";
        const curve = (fn) => each((di) => { if (di < dlo || di > 40e-6) return 0; const w = fn(di); const x = Math.log(opticalSignal(inst, w.d, w.n, w.k)); return 0.5 * (erf((l1 - x) / (Math.SQRT2 * sg)) - erf((l0 - x) / (Math.SQRT2 * sg))); });
        out.series.push({ name: `This aerosol (n = ${p.n_re}${p.n_im ? " + " + p.n_im + "i" : ""})`, main: true, y: curve((di) => wetIndex(cfg.growth, di, spec.rh)) });
        out.series.push({ name: `Calibration particles (n = ${o.cal[0]})`, y: curve((di) => ({ d: di, n: o.cal[0], k: o.cal[1] })) });
        out.notes.push(`Channels span ${(o.dmin * 1e9).toFixed(0)}–${(o.dmax * 1e9).toFixed(0)} nm in calibration-particle size. Particles of another refractive index scatter a different amount of light, so they are counted and sized as if they were a different size.`);
      } else if (spec.kind === "aps") {
        const a = spec;
        out.yLabel = "Counting efficiency";
        out.series.push({ name: "Against particle size", main: true, y: each((di) => { const w = wet(di, a.rh); return di < 0.15e-6 ? 0 : apsEff(a, aeroFromWet(ph, w.d, w.rho, ph.chi)); }) });
        out.series.push({ name: "Against aerodynamic diameter", y: each((di) => apsEff(a, di)) });
        const dpOfDa = (da) => { let lo = Math.log(1e-8), hi = Math.log(1e-4); for (let i = 0; i < 60; i++) { const m = 0.5 * (lo + hi), w = wet(Math.exp(m), a.rh); if (aeroFromWet(ph, w.d, w.rho, ph.chi) < da) lo = m; else hi = m; } return Math.exp(0.5 * (lo + hi)); };
        out.notes.push(`1 µm aerodynamic corresponds to ${(dpOfDa(1e-6) * 1e6).toFixed(2)} µm dry particles at density ${p.rho} kg/m³, χ ${chiOf(cfg)}. Lower detection d50 ${(a.d50lo * 1e6).toFixed(2)} µm, inlet cut ${(a.cut * 1e6).toFixed(0)} µm.`);
      } else if (spec.kind === "diluter") {
        out.yLabel = "Concentration ratio";
        out.yMax = 1.05;
        out.series.push({ name: "Output / input", main: true, y: each(() => 1 / Math.max(1, spec.factor || 1)) });
        out.notes.push(`Dilution by ${spec.factor}× lowers all sizes equally in this model; diluter losses are not yet modeled.`);
      }
      return out;
    };

    return S;
  }

  function transfer(Zt, beta, sigma) {
    if (sigma == null) return clamp(1 - Math.abs(Zt - 1) / beta, 0, 1);
    const s2 = Math.SQRT2 * sigma;
    return sigma / (Math.SQRT2 * beta) * (epsF((Zt - (1 + beta)) / s2) + epsF((Zt - (1 - beta)) / s2) - 2 * epsF((Zt - 1) / s2));
  }
  function matmul(A, B) {
    const n = A.length, k = B.length, m = B[0].length;
    const C = Array.from({ length: n }, () => new Float64Array(m));
    for (let i = 0; i < n; i++) { const Ai = A[i], Ci = C[i];
      for (let t = 0; t < k; t++) { const a = Ai[t]; if (a === 0) continue; const Bt = B[t]; for (let j = 0; j < m; j++) Ci[j] += a * Bt[j]; } }
    return C;
  }
  const addM = (A, B) => A.map((r, i) => r.map((v, j) => v + B[i][j]));
  const matvec = (A, x) => A.map((r) => { let s = 0; for (let j = 0; j < r.length; j++) s += r[j] * x[j]; return s; });
  function specNorm(A) {
    const m = A[0].length; let v = new Float64Array(m).fill(1 / Math.sqrt(m)), s = 0;
    for (let it = 0; it < 60; it++) {
      const u = matvec(A, v), w = new Float64Array(m);
      for (let i = 0; i < A.length; i++) for (let j = 0; j < m; j++) w[j] += A[i][j] * u[i];
      let nw = 0; for (let j = 0; j < m; j++) nw += w[j] * w[j]; nw = Math.sqrt(nw);
      if (!nw) return 0; s = Math.sqrt(nw); v = w.map((x) => x / nw);
    }
    return s;
  }
  function cholSolve(M, b) {
    const n = b.length, L = Array.from({ length: n }, () => new Float64Array(n));
    for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
      let s = M[i][j]; for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      if (i === j) L[i][i] = Math.sqrt(Math.max(s, 1e-300)); else L[i][j] = s / L[j][j];
    }
    const y = new Float64Array(n);
    for (let i = 0; i < n; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= L[i][k] * y[k]; y[i] = s / L[i][i]; }
    const x = new Float64Array(n);
    for (let i = n - 1; i >= 0; i--) { let s = y[i]; for (let k = i + 1; k < n; k++) s -= L[k][i] * x[k]; x[i] = s / L[i][i]; }
    return x;
  }
  // Weighted, smoothed NNLS: min |W(Ax − counts)|² + λ²|D²x|², x ≥ 0
  function smoothNNLS(A, counts, m) {
    const n = A.length;
    // Weighted, smoothed NNLS. Weights start from the counts and are then recomputed from the
    // fitted counts (Pearson weighting), which avoids the low bias of weighting by noisy counts.
    // Bins without data (NaN, e.g. a measured scan that does not cover them) get zero weight.
    const has = Array.from(counts, (c) => Number.isFinite(c));
    let wsrc = Array.from(counts, (c) => (Number.isFinite(c) ? c : 0)), x = null, lam = null;
    for (let pass = 0; pass < 3; pass++) {
      const w = wsrc.map((c, i) => (has[i] ? 1 / Math.sqrt(Math.max(c, 1)) : 0));
      const Aw = A.map((row, i) => row.map((v) => v * w[i]));
      const yw = Array.from(counts, (c, i) => (has[i] ? c * w[i] : 0));
      if (lam == null) lam = 3e-2 * specNorm(Aw);
      const AtA = Array.from({ length: m }, () => new Float64Array(m)), Atb = new Float64Array(m);
      for (let i = 0; i < n; i++) for (let a = 0; a < m; a++) {
        const va = Aw[i][a]; if (va === 0) continue;
        Atb[a] += va * yw[i];
        for (let b = 0; b < m; b++) AtA[a][b] += va * Aw[i][b];
      }
      for (let r = 0; r < m - 2; r++) { const idx = [r, r + 1, r + 2], c = [1, -2, 1];
        for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) AtA[idx[a]][idx[b]] += lam * lam * c[a] * c[b]; }
      x = nnlsNormal(AtA, Atb);
      wsrc = matvec(A, x);
    }
    return { x: Array.from(x), fit: wsrc };
  }
  // Lawson–Hanson active-set NNLS on the normal equations: min ½x'Qx − c'x, x ≥ 0
  function nnlsNormal(Q, c) {
    const n = c.length; let cmax = 0; for (const v of c) cmax = Math.max(cmax, Math.abs(v));
    const tol = 1e-10 * Math.max(cmax, 1);
    const x = new Float64Array(n), P = new Array(n).fill(false);
    const solveP = () => {
      const idx = []; for (let i = 0; i < n; i++) if (P[i]) idx.push(i);
      const zs = cholSolve(idx.map((i) => idx.map((j) => Q[i][j])), idx.map((i) => c[i]));
      const z = new Float64Array(n); idx.forEach((i, k) => { z[i] = zs[k]; }); return { z, idx };
    };
    for (let outer = 0; outer < 3 * n; outer++) {
      let t = -1, best = tol;
      for (let i = 0; i < n; i++) { if (P[i]) continue; let wv = c[i]; for (let j = 0; j < n; j++) wv -= Q[i][j] * x[j]; if (wv > best) { best = wv; t = i; } }
      if (t < 0) break;
      P[t] = true;
      for (let inner = 0; inner < 3 * n; inner++) {
        const { z, idx } = solveP();
        if (idx.every((i) => z[i] > 0)) { for (let i = 0; i < n; i++) x[i] = P[i] ? z[i] : 0; break; }
        let alpha = Infinity;
        idx.forEach((i) => { if (z[i] <= 0) alpha = Math.min(alpha, x[i] / (x[i] - z[i])); });
        for (let i = 0; i < n; i++) { x[i] += alpha * ((P[i] ? z[i] : 0) - x[i]); if (P[i] && x[i] <= 1e-12) { P[i] = false; x[i] = 0; } }
      }
    }
    return x;
  }

  function lognormal(d, modes) {
    return Array.from(d, (di) => modes.reduce((s, [N, gmd, gsd]) =>
      s + N / (Math.sqrt(2 * Math.PI) * Math.log(gsd)) * Math.exp(-Math.pow(Math.log(di / gmd), 2) / (2 * Math.pow(Math.log(gsd), 2))), 0));
  }
  function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function poisson(lam, rnd) {
    if (lam < 30) { const L = Math.exp(-lam); let k = 0, q = 1; do { k++; q *= rnd(); } while (q > L); return k - 1; }
    const z = Math.sqrt(-2 * Math.log(rnd() || 1e-12)) * Math.cos(2 * Math.PI * rnd());
    return Math.max(0, Math.round(lam + Math.sqrt(lam) * z));
  }

  // Full experiment: simulate counts with the truth configuration, invert with two chosen configurations.
  // job.part (optional): "smps", "aps" or "ops:<k>" runs one instrument only, so a server with a per-request
  // CPU limit can spread one simulation over several requests. Without it everything runs, as in the page.
  // External mixture: job.mix = [{ name, modes, rho, n_re, n_im, chi, kappa }]. Each particle type gets its own
  // setup on the same size grid; instruments see the sum of what each type alone would give. job.params keeps
  // the single "effective" properties that inversion A (like instrument software) assumes.
  const MIX_KEYS = ["rho", "n_re", "n_im", "chi", "kappa"];
  function mixTypes(job) {
    if (!job.mix || !job.mix.length) return null;
    return job.mix.map((t) => {
      const pp = Object.assign({}, job.params);
      MIX_KEYS.forEach((k) => { if (t[k] != null && t[k] !== "" && isFinite(+t[k])) pp[k] = +t[k]; });
      const S = Setup(pp, job.custom);
      return { name: t.name || "type", S, n: lognormal(S.d, t.modes || []) };
    });
  }
  const sumN = (types) => types[0].n.map((_, i) => types.reduce((a, t) => a + t.n[i], 0));
  // one operator for the whole mixture: each type's columns weighted by its share of the particles at that size
  function mixMat(types, mats) {
    const tot = sumN(types), nd = tot.length, k = types.length;
    const fr = types.map((t) => t.n.map((v, i) => (tot[i] > 0 ? v / tot[i] : 1 / k)));
    const M = mats[0].map((r) => new Float64Array(r.length));
    mats.forEach((R, c) => R.forEach((r, i) => { const Mi = M[i], f = fr[c]; for (let j = 0; j < nd; j++) Mi[j] += r[j] * f[j]; }));
    return M;
  }
  const sameCfg = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  // Full experiment: simulate counts with the truth configuration, invert with two chosen configurations.
  // job.part (optional): "smps", "aps" or "ops:<k>" runs one instrument only, so a server with a per-request
  // CPU limit can spread one simulation over several requests. Without it everything runs, as in the page.
  function run(job) {
    const S = Setup(job.params, job.custom);
    const types = mixTypes(job), same = sameCfg(job.truth, job.cfgB);
    const nTrue = types ? sumN(types) : lognormal(S.d, job.modes);
    const dil = Math.max(1, job.params.dil || 1);
    const part = job.part || null;
    const mixOut = types ? types.map((t) => ({ name: t.name, n: t.n })) : null;
    // APS and optical counters: truth counts from the mixture; B inverts knowing it, A with the effective properties
    const apsRun = (rnd) => {
      const a = job.aps, adil = Math.max(1, a.dil || 1);
      const rows = types ? mixMat(types, types.map((t) => t.S.apsForward(job.truth, a))) : S.apsForward(job.truth, a);
      const amean = matvec(rows, nTrue).map((v) => v / adil);
      const acounts = job.noise ? amean.map((m) => poisson(m, rnd)) : amean.slice();
      const sc = (o) => { o.y = o.y.map((v) => v * adil); return o; };
      const B = types ? S.invertRows(acounts, same ? rows : mixMat(types, types.map((t) => t.S.apsForward(job.cfgB, a)))) : S.apsInvert(acounts, job.cfgB, a);
      return { edges: S.apsEdges, counts: acounts, mean: amean, A: sc(S.apsInvert(acounts, job.cfgA, a)), B: sc(B) };
    };
    const opsRun = (o, rnd) => {
      const odil = Math.max(1, o.dil || 1);
      const rows = types ? mixMat(types, types.map((t) => t.S.opsForward(job.truth, o))) : S.opsForward(job.truth, o);
      const omean = matvec(rows, nTrue).map((v) => v / odil);
      const ocounts = job.noise ? omean.map((m) => poisson(m, rnd)) : omean.slice();
      const sc = (v) => { v.y = v.y.map((y) => y * odil); return v; };
      const B = types ? S.invertRows(ocounts, same ? rows : mixMat(types, types.map((t) => t.S.opsForward(job.cfgB, o)))) : S.opsInvert(ocounts, job.cfgB, o);
      return { name: o.name, counts: ocounts, mean: omean, A: sc(S.opsInvert(ocounts, job.cfgA, o)), B: sc(B), range: [o.dmin, o.dmax] };
    };
    if (part === "aps" || /^ops:/.test(part || "")) {
      const rnd = mulberry32((job.seed || 1) + 7919 * (part === "aps" ? 1 : 2 + (+part.split(":")[1] || 0)));
      let aps = null, ops = [];
      if (part === "aps" && job.aps) aps = apsRun(rnd);
      if (/^ops:\d+$/.test(part)) { const o = (job.ops || [])[+part.split(":")[1]]; if (o) ops = [opsRun(o, rnd)]; }
      return { d: Array.from(S.d), nTrue, aps, ops, part, mix: mixOut };
    }
    const smpsB = () => (types ? (same ? smpsTruthOp().F : mixMat(types, types.map((t) => t.S.operator(job.cfgB).F))) : undefined);
    let truthOp = null;
    const smpsTruthOp = () => {
      if (truthOp) return truthOp;
      if (!types) { const o = S.operator(job.truth, true); truthOp = { F: o.F, P0: o.parts[0] }; }
      else { const os = types.map((t) => t.S.operator(job.truth, true)); truthOp = { F: mixMat(types, os.map((o) => o.F)), P0: mixMat(types, os.map((o) => o.parts[0])) }; }
      return truthOp;
    };
    if (part === "smps-inv") {   // invert given SMPS counts with one model set (job.which "A" or "B")
      const inv = job.which === "A" ? S.invert(job.counts, job.cfgA) : S.invert(job.counts, job.cfgB, 64, smpsB());
      inv.x = inv.x.map((v) => v * dil); inv.fit = inv.fit.map((v) => v / dil);
      return { part, which: job.which, inv, info: { dRange: [S.inversionGrid(2, job.cfgB)[0], S.inversionGrid(2, job.cfgB)[1]] } };
    }
    if (part === "smps" || part === "smps-fwd") job = Object.assign({}, job, { aps: null, ops: [] });
    const { F, P0 } = smpsTruthOp();
    const mean = matvec(F, nTrue).map((v) => v / dil);
    const single = matvec(P0, nTrue).map((v) => v / dil);
    const rnd = mulberry32(job.seed || 1);
    // Measured scan data, when given, replace the simulated counts; the simulation is kept for comparison.
    const counts = job.measured ? S.binMeasured(job.measured) : job.noise ? mean.map((m) => poisson(m, rnd)) : mean.slice();
    if (part === "smps-fwd") return { part, d: Array.from(S.d), nTrue, mix: mixOut, tBins: Array.from({ length: S.nbins }, (_, i) => (i + 0.5) * S.p.t_bin), counts, mean, single,
      info: { tres: S.tres, tShift: S.tShift, nbins: S.nbins, gfInst: growthFactor(100e-9, S.p.kappa, S.p.rh_inst, S.g.T),
        impCut: (job.truth.impactor === "none") ? null : S.impactorCut(job.truth) } };
    const scale = (inv) => { inv.x = inv.x.map((v) => v * dil); inv.fit = inv.fit.map((v) => v / dil); return inv; };
    const invA = scale(S.invert(counts, job.cfgA));
    const invB = scale(S.invert(counts, job.cfgB, 64, smpsB()));
    const tBins = Array.from({ length: S.nbins }, (_, i) => (i + 0.5) * S.p.t_bin);
    const aps = job.aps ? apsRun(rnd) : null;
    const ops = (job.ops || []).map((o) => opsRun(o, rnd));
    return {
      d: Array.from(S.d), nTrue, mix: mixOut, tBins, counts, mean, single,
      invA, invB, aps, ops, measured: job.measured ? { name: job.measured.name || "measured scan", bins: counts.filter(Number.isFinite).length } : null,
      info: { tres: S.tres, tShift: S.tShift, nbins: S.nbins, dRange: [S.inversionGrid(2, job.cfgB)[0], S.inversionGrid(2, job.cfgB)[1]],
        impCut: (job.truth.impactor === "none") ? null : S.impactorCut(job.truth), impCutGeo: (job.truth.impactor === "none") ? null : S.geometricCut(job.truth),
        gfInst: growthFactor(100e-9, S.p.kappa, S.p.rh_inst, S.g.T) },
    };
  }


  function blockResponse(job) {
    const S = Setup(job.params, job.custom);
    return S.blockCurves(job.truth, job.block);
  }
  function probe(job) {
    const types = mixTypes(job);
    if (!types) { const S = Setup(job.params, job.custom); return S.probe(job.truth, lognormal(S.d, job.modes), job.probe); }
    // a mixture: each type at this point, summed on the dry size grid (types grow differently with humidity)
    const rs = types.map((t) => t.S.probe(job.truth, t.n, Object.assign({}, job.probe, { dry: true })));
    const add = (k) => rs[0][k] ? rs[0][k].map((_, i) => rs.reduce((a, r) => a + (r[k] ? r[k][i] : 0), 0)) : null;
    const out = Object.assign({}, rs[0], { here: add("here"), single: add("single"), src: add("src"), dry: true,
      Nsrc: rs.reduce((a, r) => a + r.Nsrc, 0), Nhere: rs.reduce((a, r) => a + r.Nhere, 0), mix: rs.map((r, i) => ({ name: types[i].name, here: r.here })) });
    const dil = Math.max(1, (job.probe && job.probe.dil) || 1);
    out.pen = out.here.map((v, i) => (out.src[i] > 0 ? v * dil / out.src[i] : 0));
    if (out.dma) out.dma = Object.assign({}, out.dma, { N: out.Nhere, Nsingle: rs.reduce((a, r) => a + (r.dma ? r.dma.Nsingle : 0), 0) });
    return out;
  }

  // ---- retrieval: aerosol properties that best explain several instruments' reported distributions ----
  // job = { params, meas: [{ kind: "smps"|"aps"|"ops", name, lo: [m], hi: [m], y: [dN/dlog10D, cm⁻³], rh, segments,
  //   ops: {wl, ranges, cal, sig, Q, t} | aps: {Q, t, d50lo, cut, res}, factor: {x: [m], y: [×]} (community correction) }],
  //   fit: { n_re, n_im, rho, chi, kappa } (booleans), maxModes (1–3) }
  // Returns best-fit properties with ranges, lognormal modes, and each instrument's prediction and residuals.
  const RET_BOUNDS = { n_re: [1.33, 1.75], n_im: [0, 0.12], rho: [700, 3000], chi: [1, 2], kappa: [0, 1.2] };
  function retrieve(job, progress) {
    const cfg = Object.assign({}, CURRENT, job.cfg || {});
    const meas = job.meas.filter((m) => m.lo.length && (job.predictOnly || (m.y && m.y.length === m.lo.length)));
    if (!meas.length) throw new Error("No instrument data to fit.");
    const base = Object.assign({}, job.params);
    const keys = Object.keys(RET_BOUNDS).filter((k) => job.fit && job.fit[k]);
    const theta0 = { n_re: base.n_re != null ? base.n_re : DEFAULT.n_re, n_im: base.n_im || 0, rho: base.rho != null ? base.rho : DEFAULT.rho, chi: base.chi || 1, kappa: base.kappa != null ? base.kappa : DEFAULT.kappa };
    let evals = 0;
    // weights: log residuals, 15% per bin, floor at 1e-3 of each instrument's peak
    const eps = meas.map((m) => 1e-3 * Math.max(...(m.y || []).filter(Number.isFinite), 1e-9));
    const SIG = 0.15;
    const kernels = (th) => {
      const S = Setup(Object.assign({}, base, th), job.custom);
      return { S, K: meas.map((m) => {
        let rows;
        if (m.kind === "smps") rows = S.smpsReportedRows(cfg, m);
        else if (m.kind === "aps") { const a = Object.assign({}, m.aps, { edges: m.lo.concat([m.hi[m.hi.length - 1]]), segments: m.segments, rh: m.rh }); rows = S.apsForward(cfg, a).map((r, c) => r.map((v) => v / (a.Q * 1e6 * a.t * Math.log10(m.hi[c] / m.lo[c])))); }
        else { const o = Object.assign({}, m.ops, { edgesCal: m.lo.concat([m.hi[m.hi.length - 1]]), dmin: m.lo[0], dmax: m.hi[m.hi.length - 1], segments: m.segments, rh: m.rh });
          rows = S.opsForward(cfg, o).map((r, c) => r.map((v) => v / (o.Q * 1e6 * o.t * Math.log10(m.hi[c] / m.lo[c])))); }
        if (m.factor) rows = rows.map((r, c) => { const f = interpLin(m.factor.x.map(Math.log), m.factor.y, Math.log(Math.sqrt(m.lo[c] * m.hi[c]))); return r.map((v) => v * f); });
        return rows;
      }) };
    };
    const predict = (KS, modes) => { const n = lognormal(KS.S.d, modes); return KS.K.map((rows) => rows.map((r) => { let s = 0; for (let i = 0; i < r.length; i++) s += r[i] * n[i]; return s; })); };
    const chi2Of = (pred) => { let c = 0, nb = 0; meas.forEach((m, j) => m.y.forEach((y, k) => { if (!Number.isFinite(y)) return; const r = Math.log((pred[j][k] + eps[j]) / (Math.max(y, 0) + eps[j])) / SIG; c += r * r; nb++; })); return { c, nb }; };
    // modes as free parameters: [ln N, ln GMD, ln ln σg] per mode
    const toModes = (v) => { const out = []; for (let i = 0; i < v.length; i += 3) out.push([Math.exp(v[i]), Math.exp(v[i + 1]), 1 + Math.exp(v[i + 2])]); return out; };
    // starting modes from the data: number in each decade of reported size
    const startModes = (M) => {
      if (job.initModes && job.initModes.length === M) return job.initModes.flatMap(([N, gm, sg]) => [Math.log(N), Math.log(gm), Math.log(sg - 1)]);
      const centers = [40e-9, 200e-9, 2e-6].slice(0, M);
      return centers.flatMap((c) => {
        let N = 0; meas.forEach((m) => m.y.forEach((y, k) => { const dc = Math.sqrt(m.lo[k] * m.hi[k]); if (Number.isFinite(y) && Math.abs(Math.log10(dc / c)) < 0.5) N = Math.max(N, y); }));
        return [Math.log(Math.max(N, 1e-3) * 0.6), Math.log(c), Math.log(0.6)];
      });
    };
    if (job.predictOnly) { const KS = kernels(Object.assign({}, theta0)); return { instruments: meas.map((m, j) => ({ name: m.name, pred: predict(KS, job.modes)[j] })) }; }
    // Levenberg–Marquardt on log residuals for the modes, kernels fixed
    const fitModes = (KS, v0) => {
      const resid = (v) => { const pred = predict(KS, toModes(v)); const r = []; meas.forEach((m, j) => m.y.forEach((y, k) => { if (Number.isFinite(y)) r.push(Math.log((pred[j][k] + eps[j]) / (Math.max(y, 0) + eps[j])) / SIG); })); return r; };
      let v = v0.slice(), r = resid(v), c = r.reduce((a, b) => a + b * b, 0), lam = 1e-2;
      for (let it = 0; it < 60; it++) {
        const J = v.map((_, q) => { const h = 1e-4, vv = v.slice(); vv[q] += h; const rr = resid(vv); return rr.map((x, i) => (x - r[i]) / h); });
        const P = v.length, A = Array.from({ length: P }, (_, a) => Array.from({ length: P }, (_, b) => { let s = 0; for (let i = 0; i < r.length; i++) s += J[a][i] * J[b][i]; return s; }));
        const gvec = Array.from({ length: P }, (_, a) => { let s = 0; for (let i = 0; i < r.length; i++) s += J[a][i] * r[i]; return -s; });
        let improved = false;
        for (let t = 0; t < 8; t++) {
          const Ad = A.map((row, a) => row.map((x, b) => (a === b ? x * (1 + lam) + 1e-9 : x)));
          const step = solveLin(Ad, gvec);
          if (!step) { lam *= 10; continue; }
          const vn = v.map((x, q) => x + Math.max(-1, Math.min(1, step[q])));
          for (let q = 2; q < vn.length; q += 3) vn[q] = Math.max(Math.log(0.04), Math.min(Math.log(2.5), vn[q]));  // 1.04 < σg < 3.5
          const rn = resid(vn), cn = rn.reduce((a, b) => a + b * b, 0);
          if (cn < c) { v = vn; r = rn; c = cn; lam = Math.max(lam / 3, 1e-6); improved = true; break; }
          lam *= 10;
        }
        if (!improved || lam > 1e8) break;
      }
      return { v, c };
    };
    // best modes for a property set: 1, 2 and 3 modes, chosen by BIC
    let warm = {};
    const evalTheta = (th) => {
      evals++; if (progress) progress({ evals, th });
      const KS = kernels(th); let best = null;
      for (let M = 1; M <= (job.maxModes || 3); M++) {
        let f = fitModes(KS, warm[M] || startModes(M));
        if (warm[M]) { const f2 = fitModes(KS, startModes(M)); if (f2.c < f.c) f = f2; }   // fresh start too: keeps χ²(properties) smooth
        const nb = meas.reduce((a, m) => a + m.y.filter(Number.isFinite).length, 0);
        const bic = f.c + 3 * M * Math.log(nb);
        if (!best || bic < best.bic) best = { M, v: f.v, c: f.c, bic, nb };
        warm[M] = f.v;
      }
      return Object.assign(best, { KS });
    };
    if (job.evalTheta) {   // one property set: best modes (1–3, by BIC) and χ²; a server drives the search over properties
      if (job.warm) Object.assign(warm, job.warm);
      const e = evalTheta(Object.assign({}, theta0, job.evalTheta));
      const out = { c: e.c, M: e.M, nb: e.nb, bic: e.bic, modes: toModes(e.v), warm };
      if (job.withPred) { out.pred = predict(e.KS, toModes(e.v)); out.grid = { d: Array.from(e.KS.S.d), n: Array.from(lognormal(e.KS.S.d, toModes(e.v))) }; out.eps = eps; }
      return out;
    }
    // properties: Nelder–Mead on properties scaled to [0, 1] within their bounds; all properties move together,
    // which matters because they trade off (e.g. density against shape factor, index against size)
    let th = Object.assign({}, theta0), cur = evalTheta(th);
    const toTh = (u) => { const t2 = Object.assign({}, th); keys.forEach((k, q) => { const [lo, hi] = RET_BOUNDS[k]; t2[k] = lo + (hi - lo) * Math.min(1, Math.max(0, u[q])); }); return t2; };
    const toU = (t2) => keys.map((k) => { const [lo, hi] = RET_BOUNDS[k]; return (t2[k] - lo) / (hi - lo); });
    const cache = new Map();
    const F = (u) => { const uc = u.map((x) => Math.min(1, Math.max(0, x))); const key = uc.map((x) => x.toFixed(4)).join(","); if (cache.has(key)) return cache.get(key);
      const e = evalTheta(toTh(uc)); const out = { f: e.c + 1e3 * u.reduce((a, x) => a + Math.max(0, -x, x - 1) ** 2, 0), e, u: uc }; cache.set(key, out); return out; };
    for (let restart = 0, last = Infinity, step = 0.2; restart < 4 && keys.length; restart++, step *= 0.5) {
      const n = keys.length, u0 = toU(th).map((x) => Math.min(0.97, Math.max(0.03, x)));
      let simplex = [F(u0)].concat(keys.map((_, q) => { const u = u0.slice(); u[q] += u[q] > 0.6 ? -step : step; return F(u); }));
      for (let it = 0; it < 60 * n && evals < (job.maxEvals || 400); it++) {
        simplex.sort((a, b) => a.f - b.f);
        const best = simplex[0], worst = simplex[n], cen = Array.from({ length: n }, (_, q) => simplex.slice(0, n).reduce((a, v) => a + v.u[q], 0) / n);
        if (Math.max(...simplex.map((v) => Math.max(...v.u.map((x, q) => Math.abs(x - best.u[q]))))) < 2e-3) break;
        const at = (t) => cen.map((c, q) => c + t * (worst.u[q] - c));
        const r = F(at(-1));
        if (r.f < best.f) { const e2 = F(at(-2)); simplex[n] = e2.f < r.f ? e2 : r; }
        else if (r.f < simplex[n - 1].f) simplex[n] = r;
        else { const c2 = F(at(r.f < worst.f ? -0.5 : 0.5)); if (c2.f < Math.min(r.f, worst.f)) simplex[n] = c2;
          else simplex = simplex.map((v, i) => (i === 0 ? v : F(v.u.map((x, q) => best.u[q] + 0.5 * (x - best.u[q]))))); }
      }
      simplex.sort((a, b) => a.f - b.f);
      th = toTh(simplex[0].u); cur = simplex[0].e;
      if (last - simplex[0].f < 0.5) break;   // a restart no longer helps
      last = simplex[0].f;
    }
    // joint Levenberg–Marquardt over properties and modes together, started from the search above. It follows the
    // narrow valleys where properties trade off, and its covariance gives ranges that include those trade-offs.
    const residAll = (KS, v) => { const pred = predict(KS, toModes(v)); const r = []; meas.forEach((m, j) => m.y.forEach((y, k) => { if (Number.isFinite(y)) r.push(Math.log((pred[j][k] + eps[j]) / (Math.max(y, 0) + eps[j])) / SIG); })); return r; };
    const ranges = {};
    let cov = null;
    if (keys.length) {
      const nk = keys.length, kcache = new Map();
      const KSof = (u) => { const key = u.map((x) => x.toFixed(6)).join(","); if (!kcache.has(key)) { evals++; if (progress) progress({ evals }); kcache.set(key, kernels(toTh(u))); } return kcache.get(key); };
      let u = toU(th), v = cur.v.slice(), KS = cur.KS, r = residAll(KS, v), c = r.reduce((a, b) => a + b * b, 0), lam = 1e-2;
      const jac = (u, v, KS, r) => {
        const cols = [];
        keys.forEach((_, q) => { const h = 2e-3, uu = u.slice(); uu[q] = Math.min(1, uu[q] + h); const dh = uu[q] - u[q] || -h; if (dh < 0) uu[q] = u[q] - h; const rr = residAll(KSof(uu), v); cols.push(rr.map((x, i) => (x - r[i]) / (uu[q] - u[q]))); });
        v.forEach((_, q) => { const h = 1e-4, vv = v.slice(); vv[q] += h; const rr = residAll(KS, vv); cols.push(rr.map((x, i) => (x - r[i]) / h)); });
        return cols;
      };
      let J = null;
      for (let it = 0; it < 25 && evals < (job.maxEvals || 600); it++) {
        J = jac(u, v, KS, r);
        const P = J.length, A = Array.from({ length: P }, (_, a) => Array.from({ length: P }, (_, b) => { let s2 = 0; for (let i = 0; i < r.length; i++) s2 += J[a][i] * J[b][i]; return s2; }));
        const gv = Array.from({ length: P }, (_, a) => { let s2 = 0; for (let i = 0; i < r.length; i++) s2 += J[a][i] * r[i]; return -s2; });
        let improved = false;
        for (let t = 0; t < 6; t++) {
          const step = solveLin(A.map((row, a) => row.map((x, b) => (a === b ? x * (1 + lam) + 1e-9 : x))), gv);
          if (!step) { lam *= 10; continue; }
          const un = u.map((x, q) => Math.min(1, Math.max(0, x + Math.max(-0.1, Math.min(0.1, step[q])))));
          const vn = v.map((x, q) => x + Math.max(-0.5, Math.min(0.5, step[nk + q])));
          for (let q = 2; q < vn.length; q += 3) vn[q] = Math.max(Math.log(0.04), Math.min(Math.log(2.5), vn[q]));
          const KSn = KSof(un), rn = residAll(KSn, vn), cn = rn.reduce((a, b) => a + b * b, 0);
          if (cn < c) { u = un; v = vn; KS = KSn; r = rn; improved = c - cn > 1e-3 * c; c = cn; lam = Math.max(lam / 3, 1e-7); break; }
          lam *= 8;
        }
        if (!improved) break;
      }
      th = toTh(u); cur = Object.assign({}, cur, { v, c, KS });
      // covariance of the scaled properties: scale·(JᵀJ)⁻¹, from the Jacobian at the solution
      J = jac(u, v, KS, r);
      const P = J.length, A = Array.from({ length: P }, (_, a) => Array.from({ length: P }, (_, b) => { let s2 = 0; for (let i = 0; i < r.length; i++) s2 += J[a][i] * J[b][i]; return s2; }));
      const dof0 = Math.max(1, cur.nb - P), scale0 = Math.max(1, c / dof0);
      cov = keys.map((_, q) => solveLin(A.map((row) => row.slice()), Array.from({ length: P }, (__, z) => (z === q ? 1 : 0))));
      keys.forEach((k, q) => {
        const [lo, hi] = RET_BOUNDS[k], vq = cov[q] ? cov[q][q] * scale0 : NaN;
        const sd = Number.isFinite(vq) && vq > 0 ? Math.sqrt(vq) * (hi - lo) : Infinity;
        ranges[k] = { lo: Math.max(lo, th[k] - sd), hi: Math.min(hi, th[k] + sd), sd, constrained: Number.isFinite(sd) && sd < 0.25 * (hi - lo) };
      });
    }
    const dof = Math.max(1, cur.nb - 3 * cur.M - keys.length);
    const pred = predict(cur.KS, toModes(cur.v));
    return {
      theta: th, ranges, modes: toModes(cur.v), chi2: cur.c, nb: cur.nb, dof, redchi2: cur.c / dof, evals, fitted: keys,
      instruments: meas.map((m, j) => ({ name: m.name, kind: m.kind, model: m.model || null, d: m.lo.map((l, k) => Math.sqrt(l * m.hi[k])), y: m.y, pred: pred[j],
        ratio: m.y.map((y, k) => (Number.isFinite(y) && pred[j][k] > 0 ? (y + eps[j]) / (pred[j][k] + eps[j]) : NaN)) })),
      grid: { d: Array.from(cur.KS.S.d), n: Array.from(lognormal(cur.KS.S.d, toModes(cur.v))) },
    };
  }
  function solveLin(A, b) { // Gaussian elimination with partial pivoting
    const n = b.length, M = A.map((r, i) => r.concat([b[i]]));
    for (let c = 0; c < n; c++) {
      let piv = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
      if (Math.abs(M[piv][c]) < 1e-14) return null; [M[c], M[piv]] = [M[piv], M[c]];
      for (let r = c + 1; r < n; r++) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
    }
    const x = new Array(n).fill(0);
    for (let r = n - 1; r >= 0; r--) { let s = M[r][n]; for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k]; x[r] = s / M[r][r]; }
    return x;
  }

  const api = { Setup, run, probe, retrieve, blockResponse, lognormal, CURRENT, LEGACY, DEFAULT, chargeFraction, gas, physics, tableInterp, growthFactor, mieIntensity, opticalSignal };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.STREAM = api;
})(typeof self !== "undefined" ? self : this);
