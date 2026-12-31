// STREAM instrument catalog.
//
// Every commercial instrument model STREAM knows about is one entry in this file (CPCs, optical
// particle spectrometers, and whole instruments). To add a model,
// copy an entry, change the values, give your source, and open a pull request. Nothing else in the
// code needs to change: the diagram editor and the Setup values panel list every entry automatically.
// You can also save a model from inside the app ("Save as my model") and download its entry.
//
// Entry fields (CPC):
//   id        unique, lowercase, e.g. "tsi-3750"
//   maker     manufacturer as sold today (former maker in notes)
//   model     model name or number
//   status    "current" or "discontinued"
//   fluid     working fluid
//   d50_nm    50% counting-efficiency diameter, as specified
//   d90_nm    90% diameter, if the maker gives one (used to set d0)
//   d0_nm     size below which nothing is counted, if known; otherwise derived (see below)
//   flow_lpm  aerosol (counting) flow through the optics
//   inlet_lpm inlet flow options, if different
//   resp      response time as specified: { kind: "T95" | "T90" | "T10-90" | "T63", s: seconds }
//   tau_s     mixing time constant, if known directly; otherwise derived from resp
//   max_conc  single-count upper limit, particles/cm³
//   notes     anything a user should know
//   assumed   list of fields that are STREAM estimates, not manufacturer values
//   sources   [{ t: title, u: url }]
//
// STREAM's CPC model: efficiency = 1 − exp(−ln2·(d − d0)/(d50 − d0)) and a first-order mixing
// response with time constant τ.
//   d0 from d90: d0 = (3.32·d50 − d90)/2.32 (from the same curve). Without d90: d0 = 0.45·d50.
//   τ from response time: T95 = 3.0τ, T90 = 2.3τ, T10-90 = 2.2τ, T63 = τ. Specified response times
//   include some transport delay, so τ from T95 is an upper bound on the mixing time.
(function (root) {
  "use strict";
  const TSI_CAT = { t: "TSI Particle Instruments catalog (CPC comparison chart)", u: "https://tsi.com/getmedia/46813296-bb91-4fe6-b44e-bce3df9b8a43/5867291247_Particle-Catalog_1931001_RevS_Web.pdf?ext=.pdf" };
  const TSI_3750_10 = { t: "TSI CPC 3750-10 specification sheet", u: "https://tsi.com/getmedia/045b017d-2d53-4f7b-9f5c-847c7a89c7c1/6392117417_2024_PI_3750-10_US_5003155_RevA_Web?ext=.pdf" };
  const TSI_3750_CEN = { t: "TSI CPC 3750-10 / 3750-CEN10 specification sheet", u: "https://tsi.com/getmedia/5b77bd57-347b-4755-a478-736d8fdafb45/3750-10_3750-CEN10_A4_5002774_RevE_web.pdf?ext=.pdf" };
  const TSI_3772 = { t: "TSI 3772/3771 CPC manual, ch. 5", u: "https://downloads.psl.noaa.gov/psd3/cruises/CAPRICORN_2016/Investigator/CAPRICORN/CAPRICORN_Aerosols/Manuals/3772-3771-part_2.pdf" };
  const TSI_3010 = { t: "TSI 3010 product information (with comparison chart)", u: "https://bodc.ac.uk/data/documents/nodb/pdf/tsi3010_cpc.pdf" };
  const GRIMM = { t: "GRIMM 5410–5421 CPC line (Durag)", u: "https://yodify.com/Products/RKonlZ/GRIMM-Model-5410-5421-Condensation-Counter" };
  const KANG = { t: "Kangasluoma et al. (2017), AMT 10, 2271", u: "https://amt.copernicus.org/articles/10/2271/2017/amt-10-2271-2017.pdf" };

  const OPSS26 = { t: "Bau et al. (2026), An intercomparison study of optical particle size spectrometers for aerosol number size distribution measurements, Aerosol Research 4, 255–264 (Table 1)", u: "https://ar.copernicus.org/articles/4/255/2026/" };
  const LUT26 = { t: "Look-up tables for complex refractive index correction of particle sizes measured by common research-grade optical particle counters (2026), Aerosol Research 4, 429–440", u: "https://ar.copernicus.org/articles/4/429/2026/" };

  const CPC = [
    // ---------------- TSI, butanol / alcohol, current
    { id: "tsi-3750", maker: "TSI", model: "3750", status: "current", fluid: "n-butanol", d50_nm: 7, flow_lpm: 1.0, resp: { kind: "T95", s: 2 }, max_conc: 1e5,
      notes: "Standard 4th-generation butanol CPC; SMPS detector. Response time from the 3750-10 sheet (same platform).", sources: [TSI_CAT, TSI_3750_10] },
    { id: "tsi-3750-10", maker: "TSI", model: "3750-10", status: "current", fluid: "n-butanol", d50_nm: 10, d90_nm: 20, flow_lpm: 1.0, resp: { kind: "T95", s: 2 }, max_conc: 1e5,
      notes: "D90 is specified as below 20 nm; 20 nm is used, so d0 is a lower bound.", sources: [TSI_3750_10, TSI_3750_CEN] },
    { id: "tsi-3750-cen10", maker: "TSI", model: "3750-CEN10", status: "current", fluid: "n-butanol", d50_nm: 10, d90_nm: 20, flow_lpm: 1.0, resp: { kind: "T95", s: 2 }, max_conc: 1e5,
      notes: "EN 16976 calibration with silver particles.", sources: [TSI_3750_CEN] },
    { id: "tsi-3752", maker: "TSI", model: "3752", status: "current", fluid: "n-butanol", d50_nm: 4, flow_lpm: 0.3, inlet_lpm: [0.3, 1.5], resp: { kind: "T95", s: 3 }, max_conc: 1e5,
      notes: "Photometric mode to 1e7 cm⁻³. T95 < 3 s at high inlet flow, < 4 s at low flow.", sources: [TSI_CAT, { t: "TSI 3752 specification sheet", u: "https://TSI.com/getmedia/168d681a-435e-404c-9fcb-5dfa0047d541/3752_US_5002013_RevB_Web?ext=.pdf" }] },
    { id: "tsi-3756", maker: "TSI", model: "3756", status: "current", fluid: "n-butanol", d50_nm: 2.5, flow_lpm: 0.05, inlet_lpm: [0.3, 1.5], resp: { kind: "T95", s: 1 }, max_conc: 3e5,
      notes: "Successor to the 3776. D50 verified by TSI with sucrose. T95 < 1 s at high inlet flow, < 3 s at low flow.", sources: [TSI_CAT, { t: "TSI 3756 specification sheet (5002016 Rev C)", u: "https://olil.lv/wp-content/uploads/2024/07/3756_A4_5002016_RevC_Web_1.pdf" }] },
    { id: "tsi-3757-50", maker: "TSI", model: "3757 Nano Enhancer + 3750", status: "current", fluid: "DEG + n-butanol", d50_nm: 1.4, flow_lpm: 0.15, inlet_lpm: [2.5], resp: { kind: "T95", s: 4 }, max_conc: 3e5,
      notes: "D50 1.4 nm mobility (1.1 nm geometric), NaCl. Aerosol flow 150 cm³/min out of the 2.5 L/min inlet flow. T95 is specified as below 4 s.", sources: [TSI_CAT, KANG, { t: "TSI 3757-50 product page", u: "https://tsi.com/products/particle-counters-and-detectors/condensation-particle-counters/1nm-condensation-particle-counter-3757-50" }] },
    { id: "tsi-3790a", maker: "TSI", model: "3790A EECPC", status: "current", fluid: "n-butanol", d50_nm: 23, d90_nm: 41, flow_lpm: 1.0, resp: { kind: "T95", s: 5 }, max_conc: 1e4,
      notes: "Engine-exhaust CPC, PMP / ISO 27891 at 23 nm. External vacuum.", sources: [{ t: "TSI 3790A / 3790A-10 specification sheet", u: "https://tsi.com/getmedia/b47c8afa-2dbe-4174-8783-aa167723d012/6853507888_2024_PI_3790A-and-3790A-10-EECPCs_US-5001112_RevK_Web.pdf?ext=.pdf" }] },
    { id: "tsi-3790a-10", maker: "TSI", model: "3790A-10 EECPC", status: "current", fluid: "n-butanol", d50_nm: 10, flow_lpm: 1.0, resp: { kind: "T95", s: 5 }, max_conc: 1e4,
      notes: "10 nm version of the 3790A. Response time assumed equal to the 3790A.", assumed: ["tau_s"], sources: [TSI_CAT] },
    { id: "tsi-3007", maker: "TSI", model: "3007 handheld", status: "current", fluid: "isopropanol", d50_nm: 10, flow_lpm: 0.1, resp: { kind: "T95", s: 9 }, max_conc: 1e5,
      notes: "Battery handheld. Accuracy ±20%.", sources: [TSI_CAT, { t: "TSI 3007 datasheet", u: "https://www.atecorp.com/getmedia/0d6ac6cb-86db-468d-8bd7-25e16d661031/TSI-3007-datasheet.pdf?ext=.pdf" }] },
    { id: "tsi-8525", maker: "TSI", model: "8525 P-Trak", status: "current", fluid: "isopropanol", d50_nm: 20, flow_lpm: 0.1, tau_s: 3, max_conc: 5e5, assumed: ["d50_nm", "tau_s"],
      notes: "Specified size range 0.02–1 µm; 20 nm used as d50. Response time not found; τ assumed equal to the 3007.", sources: [{ t: "TSI P-Trak 8525 datasheet", u: "https://www.transcat.ca/media/pdf/tsiincorporated-ptrak-8525-datasheet.pdf" }] },
    // ---------------- TSI, water, current
    { id: "tsi-3789", maker: "TSI", model: "3789 (2.2 nm setting)", status: "current", fluid: "water", d50_nm: 2.2, flow_lpm: 0.3, inlet_lpm: [0.6, 1.5, 2.5], resp: { kind: "T10-90", s: 0.6 }, max_conc: 2e5,
      notes: "User-adjustable D50 through growth-section temperatures.", sources: [TSI_CAT, { t: "TSI 3789 WCPC specification sheet", u: "https://olil.lv/wp-content/uploads/2024/07/5677187537_3789-WCPC_A4-5002240_RevC_Web.pdf" }] },
    { id: "tsi-3789-7", maker: "TSI", model: "3789 (7 nm setting)", status: "current", fluid: "water", d50_nm: 7, flow_lpm: 0.3, inlet_lpm: [0.6, 1.5, 2.5], resp: { kind: "T10-90", s: 0.6 }, max_conc: 2e5,
      notes: "Same instrument at the 7 nm temperature setting.", sources: [TSI_CAT, { t: "TSI 3789 WCPC specification sheet", u: "https://olil.lv/wp-content/uploads/2024/07/5677187537_3789-WCPC_A4-5002240_RevC_Web.pdf" }] },
    { id: "tsi-3783", maker: "TSI", model: "3783 EPC", status: "current", fluid: "water", d50_nm: 7, flow_lpm: 0.12, tau_s: 0.5, max_conc: 1e6, assumed: ["tau_s"],
      notes: "Environmental particle counter for high-concentration sites. Response time not found; τ assumed.", sources: [TSI_CAT, { t: "TSI 3783 brochure", u: "https://apellaser.ro/wp-content/uploads/2023/12/Brochure-Environmental-Particle-Counter-3783.pdf" }] },
    { id: "tsi-3001", maker: "TSI", model: "3001/3002 OmniCount", status: "current", fluid: "water", d50_nm: 10, flow_lpm: 0.1, tau_s: 1, max_conc: 2e5, assumed: ["d50_nm", "tau_s"],
      notes: "D50 specified as below 10 nm; 10 nm used. Accuracy ±20%. Response time not found.", sources: [{ t: "TSI OmniCount specification sheet", u: "https://tsi.com/getmedia/ecf1243b-6094-40c4-b6b3-6ea4485cd2ef/PI_2025_OmniCount-Spec-Sheet_US_5003268_RevD_web.pdf" }] },
    { id: "tsi-9001", maker: "TSI", model: "AeroTrak 9001 cleanroom", status: "current", fluid: "water", d50_nm: 10, flow_lpm: 2.83, tau_s: 0.5, assumed: ["tau_s"],
      notes: "Laminar-flow water CPC at 0.1 CFM. Response time given only as fast; τ assumed.", sources: [{ t: "TSI AeroTrak 9001 specification sheet", u: "https://tsi.com/getmedia/661771d4-946d-4725-814c-b7cd7f37d853/AeroTrak-CPC-9001_US_5001667_RevF_Web" }] },
    // ---------------- TSI, discontinued (still common in labs and archived data)
    { id: "tsi-3010", maker: "TSI", model: "3010", status: "discontinued", fluid: "n-butanol", d50_nm: 10, flow_lpm: 1.0, resp: { kind: "T95", s: 5 }, max_conc: 1e4,
      notes: "Counting efficiency depends strongly on the saturator–condenser temperature difference (Mertes et al., 1995).", sources: [TSI_3010] },
    { id: "tsi-3022a", maker: "TSI", model: "3022A", status: "discontinued", fluid: "n-butanol", d50_nm: 7, flow_lpm: 0.3, inlet_lpm: [0.3, 1.5], resp: { kind: "T95", s: 13 }, max_conc: 1e7,
      notes: "T95 < 13 s at high inlet flow, < 20 s at low flow. Photometric above 1e4 cm⁻³.", sources: [{ t: "TSI 3022A product information", u: "https://epic2-clone.awi.de/id/eprint/27246/1/TSI1999a.pdf" }] },
    { id: "tsi-3025a", maker: "TSI", model: "3025A UCPC", status: "discontinued", fluid: "n-butanol", d50_nm: 3, flow_lpm: 0.03, inlet_lpm: [0.3, 1.5], resp: { kind: "T95", s: 1 }, max_conc: 1e5,
      notes: "T95 1 s in high-flow mode, < 5 s in low-flow mode.", sources: [{ t: "TSI 3025A product information", u: "https://www.bodc.ac.uk/data/documents/nodb/pdf/tsi3025a_cpc.pdf" }] },
    { id: "tsi-3771", maker: "TSI", model: "3771", status: "discontinued", fluid: "n-butanol", d50_nm: 10, flow_lpm: 1.0, resp: { kind: "T95", s: 3 }, max_conc: 1e4, sources: [TSI_3772] },
    { id: "tsi-3772", maker: "TSI", model: "3772", status: "discontinued", fluid: "n-butanol", d50_nm: 10, flow_lpm: 1.0, resp: { kind: "T95", s: 3 }, max_conc: 1e4, sources: [TSI_3772] },
    { id: "tsi-3775", maker: "TSI", model: "3775", status: "discontinued", fluid: "n-butanol", d50_nm: 4, flow_lpm: 0.3, inlet_lpm: [0.3, 1.5], tau_s: 1, max_conc: 1e7, assumed: ["tau_s"],
      notes: "Photometric above 5e4 cm⁻³. Response time not found; τ assumed equal to the 3772.", sources: [{ t: "TSI particle technology catalog (3776, 3775, 3772)", u: "https://www.acomee.com.mx/catalogos/catalogost/TSI-INSTRUMENTS PARTICLE TECHNOLOGY.pdf" }] },
    { id: "tsi-3776", maker: "TSI", model: "3776 UCPC", status: "discontinued", fluid: "n-butanol", d50_nm: 2.5, flow_lpm: 0.05, inlet_lpm: [0.3, 1.5], resp: { kind: "T95", s: 0.8 }, max_conc: 3e5,
      notes: "T95 < 0.8 s in high-flow mode, < 5 s in low-flow mode. Efficiency curve: Shi et al. (2005).", sources: [{ t: "TSI 3776 specification sheet", u: "https://downloads.psl.noaa.gov/psd3/arctic/tiksi/aerosol/cpc/0_docs/ultrafine_CPC_3776.pdf" }] },
    { id: "tsi-3781", maker: "TSI", model: "3781 WCPC", status: "discontinued", fluid: "water", d50_nm: 6, flow_lpm: 0.6, resp: { kind: "T95", s: 2 }, max_conc: 5e5, assumed: ["flow_lpm"],
      sources: [{ t: "TSI 3781 product page", u: "https://tsi.com/discontinued-products/water-based-condensation-particle-counter-3781" }] },
    { id: "tsi-3782", maker: "TSI", model: "3782 WCPC (10 nm)", status: "discontinued", fluid: "water", d50_nm: 10.8, flow_lpm: 0.6, tau_s: 1, assumed: ["flow_lpm", "tau_s"],
      notes: "Measured D50 10.8 nm for sucrose at the 10 nm setting, 19.8 nm at the 20 nm setting.", sources: [{ t: "Water-based CPCs for environmental monitoring of ultrafine particles (EPA HERO 5760059)", u: "https://hero.epa.gov/hero/index.cfm/reference/details/reference_id/5760059" }] },
    { id: "tsi-3785", maker: "TSI", model: "3785 WCPC", status: "discontinued", fluid: "water", d50_nm: 5, flow_lpm: 1.0, tau_s: 0.5, assumed: ["flow_lpm", "tau_s"],
      notes: "Discontinued 2010; replaced by the 3787 and 3788.", sources: [{ t: "TSI 3785 product page", u: "https://tsi.com/discontinued-products/water-based-condensation-particle-counter-3785" }] },
    { id: "tsi-3786", maker: "TSI", model: "3786 UWCPC", status: "discontinued", fluid: "water", d50_nm: 2.5, flow_lpm: 0.3, tau_s: 0.3, assumed: ["d50_nm", "flow_lpm", "tau_s"],
      notes: "Ultrafine water CPC (Iida et al., 2008). Check your calibration certificate.", sources: [KANG] },
    { id: "tsi-3787", maker: "TSI", model: "3787 WCPC", status: "discontinued", fluid: "water", d50_nm: 5, flow_lpm: 0.6, resp: { kind: "T10-90", s: 0.3 }, max_conc: 2.5e5,
      notes: "General-purpose water CPC; replaced by the 3789.", sources: [{ t: "TSI 3787 product page", u: "https://tsi.com/discontinued-products/general-purpose-water-based-condensation-particle-counter-(cpc)-3787" }] },
    { id: "tsi-3788", maker: "TSI", model: "3788 N-WCPC", status: "discontinued", fluid: "water", d50_nm: 2.5, flow_lpm: 0.3, resp: { kind: "T10-90", s: 0.1 }, max_conc: 4e5, assumed: ["flow_lpm"],
      notes: "Rise time < 100 ms.", sources: [{ t: "TSI 3788 product page", u: "https://tsi.com/discontinued-products/nano-water-based-condensation-particle-counter-(cpc)-3788" }] },
    // ---------------- GRIMM / Durag
    { id: "grimm-5410", maker: "GRIMM (Durag)", model: "5410", status: "current", fluid: "n-butanol", d50_nm: 4, flow_lpm: 0.6, resp: { kind: "T10-90", s: 3 }, max_conc: 1e5,
      notes: "Also sold with 1.0 L/min flow. D50 for tungsten oxide. Photometric to 1e7 cm⁻³.", sources: [{ t: "GRIMM 5410 (Environmental XPRT)", u: "https://www.environmental-expert.com/products/application-precise-detection-instruments-for-automotive-industry-automobile-ground-transport" }, GRIMM] },
    { id: "grimm-5411", maker: "GRIMM (Durag)", model: "5411 Sky-CPC", status: "current", fluid: "n-butanol", d50_nm: 5.6, flow_lpm: 0.6, resp: { kind: "T10-90", s: 3 }, max_conc: 1e5, assumed: ["tau_s", "max_conc"],
      notes: "Aircraft CPC; needs an external pump. D50 5.6 ± 0.5 nm is the measured mean with butanol over 1000–250 hPa; with DMSO 5.8 ± 0.9 nm at the best temperature settings (AMT 19, 5243). D50 depends on temperature settings and fluid: 11–15 nm with FC-43 at 250 hPa (AMT 19, 1093). Response time and single-count limit are taken from the maker's 5410 Sky-CPC.",
      sources: [{ t: "Evaluation of DMSO as working fluid in condensation particle counters (2026), AMT 19, 5243–5266", u: "https://amt.copernicus.org/articles/19/5243/2026/" },
        { t: "Characterization and operation of a multi-channel CPC for aircraft-based measurements (2026), AMT 19, 1093–1116", u: "https://amt.copernicus.org/articles/19/1093/2026/" },
        { t: "GRIMM 5410 Sky-CPC (Environmental XPRT)", u: "https://www.environmental-expert.com/products/condensation-particle-counter-and-research-troposhperic-aerosols-699918" }] },
    { id: "grimm-5412", maker: "GRIMM (Durag)", model: "5412", status: "current", fluid: "n-butanol", d50_nm: 4, flow_lpm: 0.6, resp: { kind: "T10-90", s: 3 }, max_conc: 1.5e5, assumed: ["flow_lpm"],
      notes: "Compact model with integrated pump.", sources: [GRIMM] },
    { id: "grimm-5420", maker: "GRIMM (Durag)", model: "5420 rack", status: "current", fluid: "n-butanol", d50_nm: 4, flow_lpm: 0.3, resp: { kind: "T10-90", s: 3 }, max_conc: 1.5e5, assumed: ["flow_lpm"],
      sources: [{ t: "GRIMM 5420 (Environmental XPRT)", u: "https://www.environmental-expert.com/products/19-rack-based-condensation-particle-counter-699885" }] },
    { id: "grimm-5421", maker: "GRIMM (Durag)", model: "5421", status: "current", fluid: "n-butanol", d50_nm: 4, flow_lpm: 0.3, resp: { kind: "T10-90", s: 3 }, max_conc: 1.5e5,
      sources: [{ t: "GRIMM 5421 (Environmental XPRT)", u: "https://www.environmental-expert.com/products/upgradeable-19-699877" }] },
    { id: "grimm-5421-cen", maker: "GRIMM (Durag)", model: "5421-TR-CEN", status: "current", fluid: "n-butanol", d50_nm: 10, flow_lpm: 0.3, resp: { kind: "T10-90", s: 3 }, max_conc: 1.5e5, assumed: ["flow_lpm"],
      notes: "EN 16976 version.", sources: [{ t: "GRIMM CPC 5421 / 5421-TR-CEN", u: "https://www.directindustry.com/prod/durag-group/product-9067-2698730.html" }] },
    // ---------------- Airmodus / Envea
    { id: "airmodus-a20", maker: "Airmodus (Envea)", model: "A20 bCPC", status: "current", fluid: "n-butanol", d50_nm: 10, flow_lpm: 1.0, tau_s: 0.4, max_conc: 5e5, assumed: ["flow_lpm", "tau_s"],
      notes: "Cut-off configurable 3–23 nm; set d50 from your certificate.", sources: [{ t: "Airmodus A20 (DirectIndustry)", u: "https://www.directindustry.com/prod/envea/product-23554-2859525.html" }] },
    { id: "airmodus-a20-uf", maker: "Airmodus (Envea)", model: "A20-UF", status: "current", fluid: "n-butanol", d50_nm: 3, flow_lpm: 1.0, resp: { kind: "T95", s: 1.15 }, assumed: ["flow_lpm"],
      sources: [{ t: "Airmodus A20-UF bCPC", u: "https://www.directindustry.com/prod/envea/product-23554-2859560.html" }] },
    { id: "airmodus-a20-cen", maker: "Airmodus (Envea)", model: "A20-CEN", status: "current", fluid: "n-butanol or propylene glycol", d50_nm: 10, flow_lpm: 1.05, tau_s: 0.4, assumed: ["tau_s"],
      notes: "Flow from the PG version.", sources: [{ t: "Airmodus A20 variants", u: "https://www.directindustry.com/prod/envea/product-23554-2859526.html" }, { t: "A20-CEN pgCPC", u: "https://www.directindustry.com/prod/envea/product-23554-2859531.html" }] },
    { id: "airmodus-a20-hf", maker: "Airmodus (Envea)", model: "A20-HF", status: "current", fluid: "n-butanol or propylene glycol", d50_nm: 7, flow_lpm: 2.3, tau_s: 0.4, assumed: ["tau_s"],
      notes: "High-flow version for cleanrooms and eddy covariance; 4–10 nm cut-offs on request.", sources: [{ t: "Airmodus A20-HF", u: "https://www.directindustry.com/prod/envea/product-23554-2859535.html" }] },
    // ---------------- Brechtel
    { id: "brechtel-1720", maker: "Brechtel", model: "1720 MCPC", status: "current", fluid: "n-butanol", d50_nm: 7, resp: { kind: "T63", s: 0.18 }, assumed: ["d50_nm"],
      notes: "Mixing CPC; detector in the Brechtel SEMS. Flow not found. D50 from the related aMCPC.", sources: [{ t: "Brechtel 1720 (Environmental XPRT)", u: "https://www.environmental-expert.com/products/mixing-condensation-particle-counter-mcpc-589442" }] },
    { id: "brechtel-9403", maker: "Brechtel", model: "9403 aMCPC", status: "current", fluid: "n-butanol", d50_nm: 7, flow_lpm: 0.36, resp: { kind: "T63", s: 0.18 }, max_conc: 1e5,
      notes: "Advanced mixing CPC (ARM). The 180 ms response is used as τ. Sample flow 0.36 L/min (0.72 L/min also possible), detectable range 7–2000 nm.",
      sources: [{ t: "ARM aMCPC instrument handbook (DOE/SC-ARM-TR-257)", u: "https://www.arm.gov/publications/tech_reports/handbooks/doe-sc-arm-tr-257.pdf" },
        { t: "Mei & Pekour (2026), Multi-instrument comparison of AAF condensation particle counters, DOE/SC-ARM-TR-336", u: "https://arm.gov/publications/programdocs/doe-sc-arm-tr-336.pdf" }] },
    // ---------------- Cambustion
    { id: "cambustion-5210", maker: "Cambustion", model: "5210", status: "current", fluid: "not stated", d50_nm: 5, resp: { kind: "T63", s: 0.02 }, max_conc: 1e5,
      notes: "Wickless mixing design; T10-90 about 40 ms.", sources: [{ t: "Cambustion CPC brochure", u: "https://cambustion.com/files/1739368578-cambustion-cpc-brochure.pdf" }] },
    // ---------------- Aerosol Dynamics / Aerosol Devices
    { id: "adi-magic-250", maker: "Aerosol Dynamics", model: "MAGIC 250", status: "current", fluid: "water", d50_nm: 5, flow_lpm: 0.3, tau_s: 0.3, assumed: ["d50_nm", "flow_lpm", "tau_s"],
      notes: "Lower threshold given as below 6 nm. Portable, motion-tolerant.", sources: [{ t: "MAGIC 250 (Environmental XPRT)", u: "https://www.environmental-expert.com/products/water-based-condensation-particle-counter-1037954" }] },
    { id: "adi-magic-210lp", maker: "Aerosol Dynamics", model: "MAGIC 210-LP", status: "discontinued", fluid: "water", d50_nm: 5, flow_lpm: 0.3, tau_s: 0.3, assumed: ["flow_lpm", "tau_s"],
      notes: "Low-pressure version for aircraft; replaced by the MAGIC 250-LP. Measured D50 about 5 nm for ammonium sulfate from 700 to 200 hPa; for fresh soot about 10 nm, with D90 rising from 19 nm at 700 hPa to 37 nm at 200 hPa (Weber et al. 2023).", sources: [{ t: "Weber et al. (2023), AMT 16, 3505", u: "https://amt.copernicus.org/articles/16/3505/2023/" }] },
    // ---------------- Palas
    { id: "palas-envi-cpc-100", maker: "Palas", model: "ENVI-CPC 100", status: "current", fluid: "n-butanol", d50_nm: 7, flow_lpm: 0.9, tau_s: 1, max_conc: 7e4, assumed: ["tau_s"],
      notes: "Nafion dryer at the inlet.", sources: [{ t: "Palas ENVI-CPC 100 datasheet", u: "https://hrdina-kubo.flox.cz/files/produkty/mereni-aerosolu/envicpc100-en-datasheet.pdf" }] },
    { id: "palas-uf-cpc-50", maker: "Palas", model: "UF-CPC 50", status: "current", fluid: "various", d50_nm: 7, resp: { kind: "T90", s: 2.8 }, assumed: ["d50_nm"],
      notes: "Universal-fluid CPC; d50 depends on fluid and saturator temperature (about 3 nm reported for the UF-CPC 100). Set d50 from your certificate.", sources: [{ t: "Palas UF-CPC 50", u: "https://hrdina-kubo.flox.cz/en/p/441/uf-cpc-50" }] },
    { id: "palas-uf-cpc-100", maker: "Palas", model: "UF-CPC 100", status: "current", fluid: "n-butanol (also isopropanol, water)", d50_nm: 3, flow_lpm: 0.6, resp: { kind: "T90", s: 3 }, max_conc: 2e4, assumed: ["flow_lpm", "status"],
      notes: "Universal-fluid CPC. D50 about 3 nm with butanol at raised saturator temperature; other fluids give larger d50. Sample flow adjustable 0.3–0.6 L/min; 0.6 is used, set your own. T90 ≤ 3 s. Single counting to 2×10⁴ cm⁻³, photometric to 10⁷. Specifications from a Palas brochure; current availability not confirmed with Palas.",
      sources: [{ t: "Palas UF-CPC 100/200 brochure", u: "https://www.greenunivers.com/wp-content/uploads/2012/02/ufcpc.pdf" }] },
    { id: "palas-uf-cpc-200", maker: "Palas", model: "UF-CPC 200", status: "current", fluid: "n-butanol (also isopropanol, water)", d50_nm: 3, flow_lpm: 0.6, resp: { kind: "T90", s: 3 }, max_conc: 1e6, assumed: ["d50_nm", "flow_lpm", "status"],
      notes: "High-concentration version of the UF-CPC 100: single counting to 10⁶ cm⁻³. Palas gives no d50 for it; the UF-CPC 100's 3 nm (butanol) is assumed. Sample flow adjustable 0.3–0.6 L/min; 0.6 is used. T90 ≤ 3 s. Current availability not confirmed with Palas.",
      sources: [{ t: "Palas UF-CPC 100/200 brochure", u: "https://www.greenunivers.com/wp-content/uploads/2012/02/ufcpc.pdf" }] },
    // ---------------- Kanomax
    { id: "kanomax-3650", maker: "Kanomax", model: "3650 Fast CPC", status: "current", fluid: "alcohol", d50_nm: 1.9, tau_s: 0.3, assumed: ["d50_nm", "tau_s"],
      notes: "Minimum detectable size 1.9 nm is quoted; whether that is d50 is not stated. Response time not found.", sources: [{ t: "Kanomax Fast CPC 3650 (IPROS)", u: "https://mono.ipros.com/product/detail/2000433976/" }] },
    // ---------------- other
    { id: "hct-wcpc-cleanroom", maker: "HCT", model: "water CPC, 2.83 L/min", status: "current", fluid: "water", d50_nm: 10, flow_lpm: 2.83, resp: { kind: "T95", s: 0.8 },
      notes: "Cleanroom water CPC.", sources: [{ t: "HCT 2014 product catalog", u: "https://www.scribd.com/document/351339999/2014-Product-Catalog-Rev5" }] },
    { id: "teledyne-651", maker: "Teledyne API", model: "651", status: "current", fluid: "water", d50_nm: 7, flow_lpm: 0.6, inlet_lpm: [0.6, 3.0], resp: { kind: "T95", s: 3 },
      notes: "Ultrafine particle monitor. Size range given as D50 7 nm to about 3 µm. Low-flow mode 0.6 L/min, high-flow mode 3.0 L/min. T95 < 3 s at 3 L/min, < 5 s at 0.6 L/min. Concentration range 0.001–10⁶ cm⁻³ (±10% at 10⁶); the sheet does not say where single counting ends, so no limit is set.",
      sources: [{ t: "Teledyne API 651 (ATEC)", u: "https://www.atecorp.com/products/teledyne-api/651" }, { t: "Teledyne API Model 651 Ultrafine Particle Monitor data sheet (SAL000071A, 2011)", u: "https://www.atecorp.com/getmedia/20384ffc-2c8e-428b-b93e-2117c0c73094/teledyne-api-model-651_1.pdf" }] },
    { id: "avl-ufpm", maker: "AVL", model: "Ultrafine Particle Monitor", status: "current", fluid: "not stated", d50_nm: 10, flow_lpm: 1.0, resp: { kind: "T90", s: 1 }, max_conc: 1e5, assumed: ["d50_nm"],
      notes: "Ambient UFP monitor. D50 not found.", sources: [{ t: "AVL UFP monitor", u: "https://www.avl.com/en/testing-solutions/all-testing-products-and-software/emission-analysis-and-measurement/avl-ultrafine-particle-monitor" }] },
  ];

  // ------------------------------------------------------------ optical particle spectrometers
  // Entry fields:
  //   wl_nm      light source: one wavelength in nm, or "white" (LED spectrum, see WHITE below)
  //   angles     collection angle ranges in degrees from the forward beam, e.g. "33-75.2, 104.8-147"
  //   cal_n      refractive index of the calibration particles at that wavelength (PSL unless noted)
  //   dmin_nm, dmax_nm, channels   reported size range and number of channels (log-spaced edges)
  //   sig        spread of the pulse height for one particle size, as a natural-log standard deviation
  //   flow_lpm   sample flow through the sensing volume; sample_s: averaging time per distribution
//   (block setting "merge": report every n channels combined, as when coarsening the bins)
  // STREAM computes the light each particle scatters into the collection angles with Mie theory
  // (full azimuth, unpolarized light), sets the channel thresholds from calibration particles of the
  // channel-edge sizes, and sorts particles of the aerosol's own refractive index into those channels.
  const OPS = [
    { id: "dmt-uhsas", maker: "Droplet Measurement Technologies", model: "UHSAS", status: "current", wl_nm: 1054, angles: "33-75.2, 104.8-147", cal_n: 1.574,
      dmin_nm: 60, dmax_nm: 1000, channels: 99, sig: 0.06, flow_lpm: 0.05, sample_s: 10, max_rate: 3000, assumed: ["sig", "flow_lpm"],
      notes: "Intracavity Nd:YLF laser at about 1054 nm. Mangin mirror pair collects 33–147°, minus the 75.2–104.8° opening; the real optics do not cover the full circumference, which STREAM (like Lewis et al.'s digital UHSAS) assumes. PSL index 1.574 at 1054 nm (Miles et al. 2010). 99 bins, 60–1000 nm; above 1000 nm the response stops being monotonic. Count rate to 3000 particles/s. Sample flow assumed 50 cm³/min; set your own. STREAM reproduces the published digital UHSAS (Lewis et al. 2026), including the spurious modes near 600 and 850–930 nm for particles with a lower index than PSL.",
      sources: [{ t: "DMT UHSAS operator manual (DOC-0210 Rev E), optical block", u: "https://manualshive.com/ru/manual/droplet/uhsas/2532829?page=14" },
        { t: "Kupc et al. (2018), AMT 11, 369", u: "https://doi.org/10.5194/amt-11-369-2018" },
        { t: "Lewis, Gasparik & Uin (2026), The impact of optical measurement techniques on measured aerosol particle size distributions, AS&T 60, 784–796", u: "https://doi.org/10.1080/02786826.2025.2609928" }, { t: "ARM UHSAS handbook (DOE/SC-ARM-TR-250)", u: "https://www.arm.gov/publications/tech_reports/handbooks/doe-sc-arm-tr-250.pdf" }, LUT26] },
    { id: "handix-pops", maker: "Handix Scientific", model: "POPS", status: "current", wl_nm: 405, angles: "38-142", cal_n: 1.615,
      dmin_nm: 140, dmax_nm: 3000, channels: 32, sig: 0.07, flow_lpm: 0.18, sample_s: 10, assumed: ["cal_n"],
      notes: "Portable (formerly Printed) Optical Particle Spectrometer, developed at NOAA CSL. 405 nm diode laser; spherical mirror collects 38–142°. Nominal flow 3 cm³/s (1–5 cm³/s). Pulse-height spread about 7% at 510 nm PSL. Mie resonances above about 600 nm make sizing sensitive to refractive index.",
      sources: [{ t: "Gao et al. (2016), Aerosol Sci. Technol. 50, 88–99", u: "https://doi.org/10.1080/02786826.2015.1131809" },
        { t: "Mei et al. (2020), Performance assessment of POPS, Sensors 20, 6294", u: "https://www.mdpi.com/1424-8220/20/21/6294/htm" }] },
    { id: "grimm-11d", maker: "GRIMM (Durag)", model: "11-D", status: "current", wl_nm: 683, angles: "30-150", cal_n: 1.585,
      dmin_nm: 253, dmax_nm: 35150, channels: 30, sig: 0.10, flow_lpm: 1.2, sample_s: 6, assumed: ["sig"],
      notes: "Portable aerosol spectrometer (DustDecoder 11-D). 683 nm laser, light collected at 30–150°, PSL index 1.585 at 683 nm (Miles et al. 2010). 31 size channels from 0.253 to 35.15 µm, equally spaced on a log scale; STREAM uses the 30 closed bins. Its bins are about six times wider than the UHSAS's, which is why the UHSAS modes near 600 and 850 nm do not show in Grimm data (Lewis et al. 2026). STREAM's size grid stops at 20 µm.",
      sources: [{ t: "Lewis, Gasparik & Uin (2026), AS&T 60, 784–796 (digital Grimm)", u: "https://doi.org/10.1080/02786826.2025.2609928" },
        { t: "Durag / GRIMM DustDecoder 11-D", u: "https://www.durag.com/en/aerosol-research-and-science-5749.htm" },
        { t: "GRIMM 11-D and SMPS+C product information (Environmental XPRT)", u: "https://www.environmental-expert.com/products/indoor-wide-range-aerosol-spectrometer-699909" }] },
    { id: "tsi-3340a", maker: "TSI", model: "LAS 3340A", status: "current", wl_nm: 633, angles: "35-120", cal_n: 1.59,
      dmin_nm: 90, dmax_nm: 7500, channels: 100, sig: 0.15, flow_lpm: 0.05, sample_s: 10, max_rate: 3000, assumed: ["cal_n", "sig", "flow_lpm"],
      notes: "Laser aerosol spectrometer, intracavity HeNe laser (> 1 W). Wide-angle collection at 35–120°, from the response figure on TSI's 2026 sheet (Rev C); the specification table itself lists no angles. Earlier STREAM versions borrowed the UHSAS angles (33–147° minus 75.2–104.8°). PSL index 1.59 is the usual visible-light value. Sample flow is user-selectable, 10–95 cm³/min; set your own. Up to 100 channels, set by the user. Pulse-height spread from the typical 2.5% size resolution at 0.1 µm, where signal goes as about the sixth power of size; it may be too wide for larger particles. Counts more than 50% of particles at 90 nm. Concentration limit 3600 cm⁻³ at 50 cm³/min (18000 at 10, 1800 at 95), about 3000 particles/s. The 3340 is the earlier version.",
      sources: [{ t: "TSI 3340A specification sheet, P/N 5002269 Rev C (2026)", u: "https://www.kenelec.com.au/wp-content/uploads/2026/02/TSI-3340A-Laser-Aerosol-Spectrometer-SpecSheet-revC-2026.pdf" },
        { t: "TSI 3340A specification sheet (earlier revision)", u: "https://www.atecorp.com/getmedia/d8764b35-00c4-4126-a488-acc77515563e/3340A-Laser-Aerosol-Spectrometer_Specs.pdf?ext=.pdf" },
        { t: "Brock et al. (2019), AMT 12, 3081 (LAS and UHSAS geometry)", u: "https://amt.copernicus.org/articles/12/3081/2019/" },
        { t: "Sizing response of the UHSAS and LAS to aerosol composition and refractive index (2021), AMT 14, 4517", u: "https://amt.copernicus.org/articles/14/4517/2021/" }] },
    { id: "tsi-3330", maker: "TSI", model: "OPS 3330", status: "current", wl_nm: 660, angles: "30-150", cal_n: 1.59,
      dmin_nm: 300, dmax_nm: 10000, channels: 16, sig: 0.16, flow_lpm: 1.0, sample_s: 10, assumed: ["sig"],
      notes: "Optical particle sizer. 660 nm laser diode; mirror collects 90° ± 60°. Up to 16 channels, set by the user; STREAM spaces them evenly on a log scale. Pulse-height spread from the 5% size resolution specified at 0.5 µm (ISO 21501-1) and the slope of the Mie response there; ten prototypes measured 2.2–3.9%. Up to 3000 particles/cm³.",
      sources: [{ t: "TSI OPS 3330 specification sheet", u: "https://tsi.com/getmedia/559c1b9f-7421-494a-a978-062313e43d30/7741848330_2024_PI_OPS-3330_A4_5001324_RevH_Web.pdf?ext=.pdf" },
        { t: "Han et al., Performance of a high resolution optical particle spectrometer (TSI, EAC 2011)", u: "https://tsi.com/getmedia/506a0411-f866-44b8-9fae-c150ee3dbcba/Han_OPS_poster_for_EAC2011-8P291-LTR?ext=.pdf" },
        { t: "AMT 15, 3161 (2022): OPS 3330 angles and PSL index", u: "https://amt.copernicus.org/articles/15/3161/2022/amt-15-3161-2022.pdf" },
        { t: "Sizing accuracy of low-cost optical particle sensors (2025), Atmosphere 16, 502", u: "https://www.mdpi.com/2073-4433/16/5/502" }] },
    { id: "pms-pcasp-100x", maker: "Droplet Measurement Technologies", model: "PCASP-100X", status: "current", wl_nm: 632.8, angles: "35-120, 60-145", cal_n: 1.59,
      dmin_nm: 100, dmax_nm: 3000, channels: 30, sig: 0.10, flow_lpm: 0.06, sample_s: 10, assumed: ["sig"],
      notes: "Passive cavity aerosol spectrometer probe, originally made by PMS. The laser beam passes twice: the mirror collects 35–120° from the direct beam and 60–145° from the reflected beam, so the overlap counts twice, as STREAM's two ranges do. Factory sample flow 1 cm³/s. Real channels are unevenly spaced across three gain stages; STREAM spaces them evenly on a log scale. Heated-inlet drying is not modeled.",
      sources: [LUT26, { t: "Rosenberg et al. (2012), AMT 5, 1147", u: "https://amt.copernicus.org/articles/5/1147/2012/amt-5-1147-2012.pdf" },
        { t: "ARM PCASP handbook (DOE/SC-ARM-TR-241)", u: "https://www.arm.gov/publications/tech_reports/handbooks/doe-sc-arm-tr-241.pdf" }] },
    { id: "grimm-1109", maker: "GRIMM (Durag)", model: "1.109", status: "discontinued", wl_nm: 655, angles: "30-150, 81-98", cal_n: 1.59,
      dmin_nm: 250, dmax_nm: 32000, channels: 30, sig: 0.10, flow_lpm: 1.2, sample_s: 6, assumed: ["sig", "status"],
      notes: "Portable aerosol spectrometer, common in archived data; Sky-OPC 1.129 is the aircraft version. Light comes from the reflected beam (30–150°) and the direct beam (81–98°). 31 channels from 0.25 µm; STREAM uses the 30 closed bins up to 32 µm, spaced evenly on a log scale. 655 nm is the maker's value; Heim et al. (2008) give 683 nm. Listed as discontinued because the 11-D has taken its place; not confirmed by the maker. STREAM's size grid stops at 20 µm.",
      sources: [LUT26, { t: "GRIMM 1.108/1.109 manual", u: "https://cires1.colorado.edu/jimenez-group/Manuals/Grimm_OPC_Manual.pdf" }] },
    { id: "palas-fidas-200", maker: "Palas", model: "Fidas 200", status: "current", wl_nm: "white", angles: "85-95", cal_n: 1.59,
      dmin_nm: 178, dmax_nm: 17800, channels: 64, sig: 0.15, flow_lpm: 4.8, sample_s: 10, assumed: ["cal_n", "sig"],
      notes: "Fine-dust monitor with a polychromatic LED and 90° detection, 32 channels per decade. Detection angle 90° ± 5° from Bau et al. (2026), Table 1 (earlier STREAM versions assumed ± 12°). Up to 20 000 particles/cm³ at 10% coincidence. The white-light spectrum is STREAM's generic LED. PSL is assumed as the size standard. STREAM predicts the size distribution, not the instrument's PM mass algorithm.",
      sources: [OPSS26, { t: "Palas Fidas 200 datasheet", u: "https://www.palas.de/en/product/download/fidas200/datasheet/pdf" },
        { t: "Palas Fidas operating manual", u: "https://uploads-ssl.webflow.com/628397868d2bbbf9b0a6363d/6396fe8b4d8563ca997c590e_Palas%20Fidas%20Operating%20Manual.pdf" }] },
    { id: "palas-fidas-frog", maker: "Palas", model: "Fidas Frog", status: "current", wl_nm: "white", angles: "85-95", cal_n: 1.59,
      dmin_nm: 180, dmax_nm: 18000, channels: 64, sig: 0.15, flow_lpm: 1.4, sample_s: 10, assumed: ["cal_n", "sig"],
      notes: "Battery-powered portable version of the Fidas: polychromatic LED, 90° ± 5° detection, 64 channels over 0.18–18 µm at 1.4 L/min, up to 20 000 particles/cm³ at 10% coincidence (Bau et al. 2026, Table 1, which lists the Fidas Mobile with the same values). Other sensor ranges are offered (Palas quotes up to about 100 µm); STREAM's size grid stops at 20 µm. Calibration index and pulse spread are taken from the Fidas 200 entry. STREAM predicts the size distribution, not the PM mass algorithm.",
      sources: [OPSS26, { t: "EPFL LAPI, Fidas Frog instrument page", u: "https://www.epfl.ch/labs/lapi/facilities-and-instruments/fidas-frog/" }] },
    { id: "grimm-1108", maker: "GRIMM (Durag)", model: "1.108", status: "discontinued", wl_nm: 780, angles: "30-150, 81-98", cal_n: 1.58,
      dmin_nm: 300, dmax_nm: 20000, channels: 14, sig: 0.10, flow_lpm: 1.2, sample_s: 6, assumed: ["angles", "cal_n", "sig", "status"],
      notes: "Portable aerosol spectrometer, predecessor of the 1.109 and common in archived data. 780 nm diode laser, scattered light at a mean 90°: a 120° mirror on one side and an 18° collector opposite (Burkart et al. 2010); STREAM uses the 1.109's 30–150° and 81–98° for this geometry. 15 channels with lower edges 0.3, 0.4, 0.5, 0.65, 0.8, 1.0, 1.6, 2, 3, 4, 5, 7.5, 10, 15 and 20 µm (the last open-ended); STREAM uses the 14 closed bins, spaced evenly on a log scale. Flow 1.2 L/min; up to 2000 particles/cm³. PSL index at 780 nm is estimated as 1.58, between Miles et al.'s values at 683 and 1054 nm. Listed as discontinued; not confirmed by the maker.",
      sources: [{ t: "GRIMM 1.108 dust monitor product information", u: "https://www.bodc.ac.uk/data/documents/nodb/pdf/grimm_1108_dustmonitor.pdf" },
        { t: "Burkart et al. (2010), Characterizing the performance of two optical particle counters (Grimm OPC1.108 and OPC1.109) under urban aerosol conditions, J. Aerosol Sci. 41, 953–962", u: "https://pmc.ncbi.nlm.nih.gov/articles/PMC2954282/" }, OPSS26, LUT26] },
    { id: "noaa-cmass", maker: "NOAA CSL", model: "CMASS", status: "current", wl_nm: "white", angles: "78-102", cal_n: 1.59,
      dmin_nm: 400, dmax_nm: 40000, channels: 64, sig: 0.15, flow_lpm: 5, sample_s: 10, assumed: ["wl_nm", "angles", "channels", "sig", "flow_lpm"],
      notes: "Coarse-mode aerosol size spectrometer in NOAA's AMP suite: optical sizing with a large sensing volume and a white light source, 400 nm to 40 µm. The optics are not published; STREAM assumes a 90° ± 12° white-light design like Palas instruments. White light smooths the Mie resonances that complicate laser OPCs. STREAM's size grid stops at 20 µm.",
      sources: [{ t: "NOAA CSL, Aerosol Microphysical Properties (AMP) suite", u: "https://csl.noaa.gov/groups/csl2/instruments/amp/" }] },
  ];
  // Assumed white-LED spectrum (blue peak plus phosphor), [λ nm, weight]
  const WHITE = [[450, 0.6], [490, 0.45], [530, 0.8], [570, 1], [610, 0.9], [650, 0.6], [690, 0.3]];
  // Engine input for an optical spectrometer from block parameters.
  function opsJob(prm, name) {
    const wl = String(prm.wl_nm).trim().toLowerCase() === "white" ? WHITE : [[+prm.wl_nm || 633, 1]];
    const wsum = wl.reduce((a, v) => a + v[1], 0);
    const ranges = String(prm.angles || "").split(/[,;]/).map((r) => r.split(/[-–]/).map(parseFloat)).filter((r) => r.length === 2 && r.every(isFinite) && r[1] > r[0] && r[0] >= 0 && r[1] <= 180);
    return { name: name || "OPC", model: prm.model || null, wl: wl.map(([l, w]) => [l * 1e-9, w / wsum]), ranges: ranges.length ? ranges : [[30, 150]], cal: [+prm.cal_n || 1.59, 0],
      dmin: (+prm.dmin_nm || 100) * 1e-9, dmax: (+prm.dmax_nm || 3000) * 1e-9, channels: Math.max(2, Math.min(200, Math.round(+prm.channels || 32))),
      sig: Math.max(0.005, +prm.sig || 0.08), Q: (+prm.flow_lpm || 0.1) / 60000, t: +prm.sample_s || 10, merge: Math.max(1, Math.round(+prm.merge || 1)) };
  }
  function opsParams(e) { return { wl_nm: e.wl_nm, angles: e.angles, cal_n: e.cal_n, dmin_nm: e.dmin_nm, dmax_nm: e.dmax_nm, channels: e.channels, sig: e.sig, flow_lpm: e.flow_lpm, sample_s: e.sample_s }; }

  // ------------------------------------------------------------ systems (templates built from data)
  // A system is a whole instrument made of blocks. Node fields: k (local key), type, label, x, y,
  // params, model (catalog id). Edge fields: from, to, plus tube values. Add one here and it appears
  // as a template card.
  const SYSTEMS = [
    { key: "smps-optical", name: "SMPS + UHSAS, POPS, CMASS", maker: "",
      desc: "Dried sample split to an SMPS and three optical spectrometers, to compare optical and mobility sizing of the same aerosol.",
      aerosol: [[3000, 40e-9, 1.6], [1500, 150e-9, 1.5], [5, 1.5e-6, 1.8]],
      notes: "Optical sizes depend on refractive index. Set the aerosol's refractive index on the aerosol source block, and compare inversion A (calibration-particle sizes, as the instruments report) with B (the aerosol's own index).",
      sources: [],
      nodes: [
        { k: "s", type: "source", label: "Aerosol source", x: 80, y: 200, params: { rh_pct: 60 } },
        { k: "dr", type: "dryer", label: "Dryer", x: 230, y: 200, params: { rh_out_pct: 10, length_m: 0.6 } },
        { k: "sp", type: "splitter", label: "Flow splitter", x: 380, y: 200 },
        { k: "n", type: "neutralizer", label: "Neutralizer", x: 540, y: 60 },
        { k: "d", type: "dma", label: "DMA (long)", x: 700, y: 60, params: { sheath_lpm: 10, aerosol_lpm: 1 } },
        { k: "c", type: "cpc", label: "CPC 3750", x: 860, y: 60, model: "tsi-3750" },
        { k: "u", type: "ops", label: "UHSAS", x: 600, y: 160, model: "dmt-uhsas" },
        { k: "p", type: "ops", label: "POPS", x: 600, y: 250, model: "handix-pops" },
        { k: "m", type: "ops", label: "CMASS", x: 600, y: 340, model: "noaa-cmass" },
      ],
      edges: [
        { from: "s", to: "dr", length_m: 1, id_mm: 9.5 }, { from: "dr", to: "sp", length_m: 0.2, id_mm: 9.5 },
        { from: "sp", to: "n", length_m: 0.3, id_mm: 4.6 }, { from: "n", to: "d" }, { from: "d", to: "c", length_m: 0.2, id_mm: 4.6 },
        { from: "sp", to: "u", length_m: 0.5, id_mm: 4.6 }, { from: "sp", to: "p", length_m: 0.5, id_mm: 4.6 }, { from: "sp", to: "m", length_m: 0.5, id_mm: 9.5 },
      ] },
    { key: "smps-ops", name: "TSI SMPS 3938L52 + OPS 3330", maker: "TSI",
      desc: "Wide-range pair: long-DMA SMPS with a 3752 CPC for the submicron range, and an optical particle sizer for 0.3–10 µm.",
      aerosol: [[3000, 40e-9, 1.6], [1500, 150e-9, 1.5], [10, 2e-6, 1.8]],
      notes: "TSI lists the 3938L52 as the 3752 CPC with the 3081A long DMA. The flows (3 L/min sheath, 0.3 L/min aerosol) are STREAM's choice within TSI's ranges, not a TSI default. The two instruments overlap above 0.3 µm, where the OPS sizes depend on refractive index.",
      sources: [{ t: "TSI SMPS 3938 specification sheet", u: "https://tsi.com/getmedia/361e55da-1f39-40d3-afef-472f00d9758b/3938-SMPS_US_5001531_RevM_Web.pdf?ext=.pdf" },
        { t: "TSI OPS 3330 specification sheet", u: "https://tsi.com/getmedia/559c1b9f-7421-494a-a978-062313e43d30/7741848330_2024_PI_OPS-3330_A4_5001324_RevH_Web.pdf?ext=.pdf" }],
      nodes: [
        { k: "s", type: "source", label: "Aerosol source", x: 90, y: 210 },
        { k: "sp", type: "splitter", label: "Flow splitter", x: 260, y: 210 },
        { k: "n", type: "neutralizer", label: "Neutralizer", x: 450, y: 130 },
        { k: "d", type: "dma", label: "DMA 3081A", x: 640, y: 130, params: { column: "long", sheath_lpm: 3, aerosol_lpm: 0.3 } },
        { k: "c", type: "cpc", label: "CPC 3752", x: 840, y: 130, model: "tsi-3752" },
        { k: "o", type: "ops", label: "OPS 3330", x: 450, y: 310, model: "tsi-3330" },
      ],
      edges: [
        { from: "s", to: "sp", length_m: 1, id_mm: 6.35 },
        { from: "sp", to: "n", length_m: 0.3, id_mm: 4.6 }, { from: "n", to: "d" },
        { from: "d", to: "c", length_m: 0.2, id_mm: 4.6 },
        { from: "sp", to: "o", length_m: 0.3, id_mm: 6.35 },
      ] },
    { key: "smps-3938n56", name: "TSI SMPS 3938N56 (nano DMA + 3756)", maker: "TSI",
      desc: "Nano SMPS: 3085A nano DMA with the 3756 ultrafine CPC, 2.5–150 nm.",
      aerosol: [[8000, 15e-9, 1.5], [2000, 40e-9, 1.5], [0, 1.5e-6, 1.8]],
      notes: "TSI lists the 3938N56 as the 3756 CPC with the 3085A nano DMA, 2.5–150 nm. The flows (15 L/min sheath, 1.5 L/min aerosol, the 3756's high inlet flow) are STREAM's choice within TSI's ranges (sheath 2–30, aerosol 0.2–5 L/min); lower flows reach larger sizes. The DMA loss length is the generic nano value.",
      sources: [{ t: "TSI SMPS 3938 specification sheet", u: "https://tsi.com/getmedia/361e55da-1f39-40d3-afef-472f00d9758b/3938-SMPS_US_5001531_RevM_Web.pdf?ext=.pdf" }],
      nodes: [
        { k: "s", type: "source", label: "Aerosol source", x: 120, y: 200 },
        { k: "n", type: "neutralizer", label: "Neutralizer", x: 350, y: 200 },
        { k: "d", type: "dma", label: "DMA 3085A", x: 580, y: 200, params: { column: "nano", sheath_lpm: 15, aerosol_lpm: 1.5, loss_m: 3.6 } },
        { k: "c", type: "cpc", label: "CPC 3756", x: 810, y: 200, model: "tsi-3756" },
      ],
      edges: [
        { from: "s", to: "n", length_m: 0.5, id_mm: 4.6, bends: 1 }, { from: "n", to: "d" },
        { from: "d", to: "c", length_m: 0.3, id_mm: 4.6 },
      ] },
    { key: "wps", name: "MSP WPS 1000XP", maker: "MSP (now TSI)",
      desc: "Wide-range particle spectrometer: 1.0 L/min inlet split into a DMA–CPC (0.3 L/min, 10–500 nm) and a laser particle spectrometer (0.7 L/min, 0.35–10 µm).",
      aerosol: [[3000, 40e-9, 1.6], [1500, 150e-9, 1.5], [10, 2e-6, 1.8]],
      notes: "The WPS steps the DMA voltage (about 3 s per channel, about 5 min for a full scan). STREAM scans continuously, so a slow up-scan stands in for the steps. The DMA geometry is not published; a long column is assumed. The internal CPC's d50 is not published; 10 nm is assumed from the stated lower size limit. The LPS is shown but not simulated yet.",
      sources: [{ t: "Liu et al. (2010), A wide-range particle spectrometer for aerosol measurement from 0.010 µm to 10 µm, AAQR 10, 125–139", u: "https://aaqr.org/articles/aaqr-09-10-oa-0062.pdf" }],
      nodes: [
        { k: "s", type: "source", label: "Aerosol source", x: 90, y: 210 },
        { k: "sp", type: "splitter", label: "WPS inlet split", x: 260, y: 210 },
        { k: "n", type: "neutralizer", label: "WPS neutralizer", x: 450, y: 130 },
        { k: "d", type: "dma", label: "WPS DMA", x: 640, y: 130, params: { column: "long", sheath_lpm: 3, aerosol_lpm: 0.3, v_start: 10, v_end: 9500, scan_s: 150, bin_s: 1, loss_m: 13 } },
        { k: "c", type: "cpc", label: "WPS CPC", x: 840, y: 130, params: { d50_nm: 10, d0_nm: 4.5, tau_s: 1 } },
        { k: "o", type: "opc", label: "WPS LPS", x: 450, y: 310, params: { flow_lpm: 0.7, dmin_um: 0.35, dmax_um: 10, channels: 24 } },
      ],
      edges: [
        { from: "s", to: "sp", length_m: 1, id_mm: 6.35, flow_lpm: 1.0 },
        { from: "sp", to: "n", length_m: 0.1, id_mm: 4.6 },
        { from: "n", to: "d" },
        { from: "d", to: "c", length_m: 0.2, id_mm: 4.6 },
        { from: "sp", to: "o", length_m: 0.1, id_mm: 4.6, flow_lpm: 0.7 },
      ] },
  ];

  const RESP = { "T95": 3.0, "T90": Math.LN10, "T10-90": Math.log(9), "T63": 1 };
  // The values STREAM uses for a CPC entry, with where each came from.
  function cpcParams(e) {
    let d0, d0from;
    if (e.d0_nm != null) { d0 = e.d0_nm; d0from = "given"; }
    else if (e.d90_nm != null) { d0 = Math.max(0, (Math.log(10) / Math.LN2 * e.d50_nm - e.d90_nm) / (Math.log(10) / Math.LN2 - 1)); d0from = `from d90 = ${e.d90_nm} nm`; }
    else { d0 = 0.45 * e.d50_nm; d0from = "assumed 0.45 × d50"; }
    let tau, taufrom;
    if (e.tau_s != null) { tau = e.tau_s; taufrom = (e.assumed || []).includes("tau_s") ? "assumed" : "given"; }
    else if (e.resp && RESP[e.resp.kind]) { tau = e.resp.s / RESP[e.resp.kind]; taufrom = `from ${e.resp.kind} = ${e.resp.s} s`; }
    else { tau = 0.6; taufrom = "default"; }
    return { d50_nm: e.d50_nm, d0_nm: +d0.toFixed(2), tau_s: +tau.toFixed(3), d0from, taufrom };
  }

  // Aerosol sources (generators). Output size distributions are typical values to start from, not maker
  // specifications: every generator's output depends on the solution or powder, pressure and flow. Modes are
  // [number concentration cm⁻³, geometric mean diameter nm (dry), geometric standard deviation].
  const T = ["modes"];   // fields that are typical values, not from the maker
  const SOURCES = [
    { id: "tsi-3076-nacl", group: "Atomizers and nebulizers", maker: "TSI", model: "3076 Constant Output Atomizer, NaCl solution", status: "current", flow_lpm: 3, rh_pct: 90,
      modes: [[1e6, 60, 1.9]], rho: 2165, n_re: 1.544, n_im: 0, chi: 1.08, kappa: 1.28, assumed: T.concat(["flow_lpm", "rh_pct"]),
      notes: "Wet output: follow with a dryer. Dry size scales with the cube root of solution concentration." },
    { id: "tsi-3076-as", group: "Atomizers and nebulizers", maker: "TSI", model: "3076 Constant Output Atomizer, ammonium sulfate", status: "current", flow_lpm: 3, rh_pct: 90,
      modes: [[1e6, 60, 1.9]], rho: 1770, n_re: 1.53, n_im: 0, chi: 1.03, kappa: 0.61, assumed: T.concat(["flow_lpm", "rh_pct"]),
      notes: "Wet output: follow with a dryer." },
    { id: "collison-psl", group: "Atomizers and nebulizers", maker: "", model: "Collison nebulizer, PSL suspension", status: "current", flow_lpm: 4, rh_pct: 95,
      modes: [[20, 500, 1.02], [2e4, 25, 1.6]], rho: 1050, n_re: 1.59, n_im: 0, chi: 1, kappa: 0, assumed: T.concat(["flow_lpm", "rh_pct"]),
      notes: "First mode: the PSL spheres (set their certified size). Second mode: residue from surfactant and impurities in the suspension." },
    { id: "tsi-3450-voag", group: "Atomizers and nebulizers", maker: "TSI", model: "3450 Vibrating Orifice Aerosol Generator, oleic acid", status: "current", rh_pct: 20,
      modes: [[50, 5000, 1.03]], rho: 895, n_re: 1.46, n_im: 0, chi: 1, kappa: 0, assumed: T.concat(["rh_pct"]),
      notes: "Monodisperse. Particle size is set by orifice, frequency, liquid feed rate and solution concentration." },
    { id: "tsi-3433-atd", group: "Powders and dust", maker: "TSI", model: "3433 Small-Scale Powder Disperser, Arizona test dust", status: "current", rh_pct: 20,
      modes: [[300, 1500, 1.9], [20, 6000, 1.6]], rho: 2650, n_re: 1.53, n_im: 0.003, chi: 1.5, kappa: 0.03, assumed: T.concat(["rh_pct", "chi"]),
      notes: "Output depends strongly on the powder grade and feed rate." },
    { id: "palas-rbg-atd", group: "Powders and dust", maker: "Palas", model: "RBG 1000 rotating brush generator, Arizona test dust", status: "current", rh_pct: 20,
      modes: [[2000, 1500, 1.9], [100, 6000, 1.6]], rho: 2650, n_re: 1.53, n_im: 0.003, chi: 1.5, kappa: 0.03, assumed: T.concat(["rh_pct", "chi"]),
      notes: "Output depends on piston feed rate, brush speed and powder." },
    { id: "jing-minicast", group: "Combustion and nanoparticles", maker: "Jing", model: "miniCAST soot generator", status: "current", rh_pct: 10,
      modes: [[1e7, 100, 1.75]], rho: 1800, n_re: 1.75, n_im: 0.6, chi: 2.0, kappa: 0, assumed: T.concat(["rh_pct", "chi"]),
      notes: "Fractal soot: a shape factor well above 1 stands in for the open structure. Size and organic fraction follow the fuel-to-air ratio." },
    { id: "palas-spark-carbon", group: "Combustion and nanoparticles", maker: "Palas", model: "Spark discharge generator, carbon", status: "current", rh_pct: 5,
      modes: [[1e7, 20, 1.6]], rho: 1800, n_re: 1.75, n_im: 0.6, chi: 1.3, kappa: 0, assumed: T.concat(["rh_pct", "chi"]),
      notes: "Agglomerates of few-nanometre primary particles; size grows with spark energy and frequency." },
    { id: "tsi-3480-electrospray", group: "Combustion and nanoparticles", maker: "TSI", model: "3480 Electrospray Aerosol Generator, sucrose", status: "current", rh_pct: 10,
      modes: [[1e5, 20, 1.2]], rho: 1580, n_re: 1.54, n_im: 0, chi: 1, kappa: 0.08, assumed: T.concat(["rh_pct"]),
      notes: "Narrow distributions in the nanometre range; size set by solution concentration and capillary flow." },
    { id: "furnace-nacl", group: "Combustion and nanoparticles", maker: "", model: "Evaporation–condensation tube furnace, NaCl", status: "current", rh_pct: 5,
      modes: [[1e7, 40, 1.45]], rho: 2165, n_re: 1.544, n_im: 0, chi: 1.08, kappa: 1.28, assumed: T.concat(["rh_pct"]),
      notes: "Size follows furnace temperature and carrier flow." },
    { id: "ambient-air", group: "Environment", maker: "", model: "Ambient or laboratory air", status: "current", rh_pct: 50,
      modes: [[3000, 40, 1.6], [1500, 150, 1.5], [10, 2000, 1.8]], rho: 1600, n_re: 1.53, n_im: 0.01, chi: 1, kappa: 0.3, assumed: T.concat(["rh_pct"]),
      notes: "A typical continental background: nucleation-Aitken, accumulation and coarse modes." },
    { id: "chamber-soa", group: "Environment", maker: "", model: "Environmental chamber, secondary organic aerosol", status: "current", rh_pct: 40,
      modes: [[2e4, 120, 1.5]], rho: 1300, n_re: 1.45, n_im: 0, chi: 1, kappa: 0.1, assumed: T.concat(["rh_pct"]),
      notes: "Grows with time as organics condense; set the mode to the time you are simulating." },
  ];
  // Block values for a source entry: modes spread to m1N…m3S (missing modes get zero number).
  function sourceParams(e) {
    const o = { flow_lpm: e.flow_lpm != null ? e.flow_lpm : null, rh_pct: e.rh_pct, rho: e.rho, n_re: e.n_re, n_im: e.n_im, chi: e.chi, kappa: e.kappa };
    for (let i = 0; i < 3; i++) { const m = (e.modes || [])[i]; o[`m${i + 1}N`] = m ? m[0] : 0; o[`m${i + 1}G`] = m ? m[1] : null; o[`m${i + 1}S`] = m ? m[2] : null; }
    return o;
  }

  // Community-corrected responses: written by tools/analyze_submissions.js from shared datasets (data/), inlined by build.py
  const COMMUNITY = (typeof root !== "undefined" && root.STREAM_COMMUNITY) || { responses: {} };
  const api = { cpc: CPC, ops: OPS, source: SOURCES, systems: SYSTEMS, cpcParams, opsJob, opsParams, sourceParams, community: COMMUNITY };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.STREAM_CATALOG = api;
})(typeof self !== "undefined" ? self : this);
