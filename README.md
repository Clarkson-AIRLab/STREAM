# STREAM

**Simulator of Train Response for Evaluating Aerosol Measurements**

[![Launch STREAM](https://img.shields.io/badge/%E2%96%B6%20Launch-STREAM%20simulator-0b6e4f?style=for-the-badge)](https://clarkson-airlab.github.io/STREAM/)

[![Status](https://img.shields.io/badge/status-active%20development-brightgreen)](#project-status) [![Last commit](https://img.shields.io/github/last-commit/Clarkson-AIRLab/STREAM)](https://github.com/Clarkson-AIRLab/STREAM/commits/main) [![Cite](https://img.shields.io/badge/cite-CITATION.cff-blue)](CITATION.cff)

**Try it now: [clarkson-airlab.github.io/STREAM](https://clarkson-airlab.github.io/STREAM/)** — runs entirely in your browser, no installation needed.

STREAM predicts what a complete aerosol measurement setup will record. Users describe their system exactly, from the aerosol source through tubing, bends, splitters, impactors, dryers, diluters and neutralizers to the instruments themselves. STREAM then simulates the signal each instrument would produce, with realistic noise. The same tool can generate the system kernel needed to invert multi-instrument data, and the large, physically faithful training sets needed for AI-based inversion.

STREAM is developed by the AIR Lab at Clarkson University and is under active development; see [Project status](#project-status) and [Recent updates](#recent-updates).

## Why STREAM

Aerosol measurements are rarely made with a single instrument under ideal conditions. What the instruments report is the true aerosol transformed by every element of the sampling train, and by each instrument's own response. Three problems follow:

- **No common tool composes the physics.** Loss and transfer calculations are assembled by hand, setup by setup, in private spreadsheets and scripts. Assumptions are rarely documented and results are hard to reproduce.
- **Inversions assume ideal particles.** Real particles are nonspherical, chemically mixed and variable in density, refractive index and hygroscopicity. Most inversions still assume spheres of one density, and properties that are known or measured alongside are rarely carried into the inversion.
- **Better instrument knowledge reaches practice slowly.** Improved transfer functions, charging models, counting efficiencies and lens transmission curves are published across many journals, and much of this never reaches the whole aerosol community. Instrument software is often not updated for years, sometimes decades.

STREAM brings these developments to users as selectable, referenced models. Once a model is validated, every user can apply it, including to archived raw data.

## Signing in (GitHub Pages)

On the hosted page, **Sign in with GitHub** (top right) connects to the lab's
Supabase project. Signed in, you can add to the community library, save setups
(private unless you tick *Share with everyone*), and make instrument streams
for the bridge programs in `bridge/`. Editors (listed in the `editors` table)
can mark library entries reviewed. Without signing in, the simulator works as
before and the public library is visible. When the page is opened inside
claude.ai it keeps using claude.ai's own storage. Backend details:
`supabase/README.md`.

## What the prototype does

- **Builds the setup.** Start from a template, draw the setup in a drag-and-connect diagram editor, or upload an image of a schematic for Claude to read and convert into a diagram you can check and correct.
- **Handles branching trains.** One source or neutralizer can feed several instruments. Each branch has its own tubing, flows, humidity and dilution.
- **Probes any point.** Select a block or tube to see the aerosol there: the local size distribution at local humidity, transmission so far, impactor cut, charge state after the neutralizer, and what the DMA passes at a chosen voltage.
- **Shows each block's transfer function.** For any tube or block, plot the fraction of particles of each size it passes, counts or selects under the chosen models: diffusion, settling and bend losses; impactor penetration against particle and aerodynamic size; charge fractions; the DMA transfer function at a chosen voltage, with multiple charging; CPC and APS counting efficiency; and dryer growth factors.
- **Exports and compares.** Download the simulated signal at any probe point and any block's transfer function as CSV files. Upload a measured distribution at a probe point to compare it with the simulation, and upload a measured transfer function for any block to compare it with the model or use it in place of the model when probing.
- **Lets you choose the physics.** Pick among published models for each component. The reference list for your selection is generated automatically.
- **Compares assumptions.** The same simulated raw data are inverted with two sets of assumptions, side by side, so you can see what each assumption costs.
- **Hosts a community library.** Users upload measured instrument performance curves and published model parameters, which become selectable models right away, marked unreviewed until checked.

## Components modeled

| Component | Models available |
| --- | --- |
| Particle drag | Slip correction: Kim et al. (2005), Davies (1945); dynamic shape factor |
| Sampling lines | Diffusion: Gormley & Kennedy (1949); settling: Thomas (1958); bends: Pui et al. (1987), Crane & Evans (1977) |
| Inlet impactor | Cut from nozzle diameter and flow (Stk50 = 0.24), applied to aerodynamic size; or a rated d50 |
| Water uptake | κ-Köhler growth (Petters & Kreidenweis, 2007) through dryers and humid lines |
| Bipolar charging | Wiedensohler (1988) with Gunn for three or more charges; multiple charging |
| DMA | Triangular (Knutson & Whitby, 1975) or diffusing (Stolzenburg, 1988) transfer function; scanning approximation; diffusion losses |
| CPC | Counting efficiency curve; plumbing delay and first-order mixing; catalog of 51 commercial models (TSI, GRIMM, Airmodus, Brechtel, Cambustion, Aerosol Dynamics, Palas, Kanomax and others) |
| APS | Time-of-flight sizing with density and shape conversion (Stokes regime); counting efficiency |
| Optical spectrometers (UHSAS, POPS, LAS 3340A, OPS 3330, PCASP, Grimm 11-D, 1.109 and 1.108, Fidas 200 and Frog, CMASS) | Mie scattering into each instrument's collection angles (Bohren & Huffman); channel thresholds set by calibration particles; pulse-height spread; sizing with calibration-particle or aerosol refractive index; optional merging of channels. UHSAS and Grimm checked against Lewis et al. (2026) and Ernie Lewis's Mie routines |

Planned: full scanning DMA transfer functions (Dubey & Dhaniyala, 2008, 2011), integrated DMA–CPC response (Mai et al., 2018), non-Stokes APS correction, optical particle counters, low-cost sensors, and composition instruments including aerosol mass spectrometer lens transmission and collection efficiency.

## Instrument catalog

Commercial instrument models live in one file, [`src/instruments.js`](src/instruments.js). Each model is a short entry with its specified values and the source they came from. Pick a model from the **Model** list on a CPC block, or in the Setup values, and STREAM fills in d50, d0 and the mixing time.

Manufacturers rarely give every value STREAM needs, so some are derived:

- **d0** (no counts below this size) comes from d90 when the maker gives one; otherwise it is set to 0.45 × d50.
- **Mixing time τ** comes from the specified response time: T95 = 3τ, T90 = 2.3τ, T10–90 = 2.2τ.

Values that are estimates rather than manufacturer specifications are listed under `assumed` and shown in the app. Replace them with your instrument's calibration certificate where you can.

Optical particle spectrometers are listed under `ops`: wavelength (or white light), collection angles, calibration-particle refractive index, size range, channels and pulse-height spread. The UHSAS and POPS values come from the manufacturer manual and published papers. The CMASS optics are not published, so its entry is mostly estimates and says so.

Whole instruments, such as the MSP WPS 1000XP, the TSI SMPS 3938N56 and the TSI SMPS 3938L52 with OPS 3330, are defined the same way under `systems` and appear as templates.

### Adding an instrument

- **In the app:** set the values on a block and choose **Save as my model**. It is kept in your browser and appears under My models. **Download catalog entry** gives you the entry to share.
- **In the catalog:** copy an entry in `src/instruments.js`, change the values, add the source, run `node tests/engine_check.js` and `python3 build.py`, and open a pull request. The diagram editor and the Setup values pick up new entries automatically.

## Using your own data

In **Results → Your measured data**:

- **Load measured scan.** A CSV with time from the start of the up-scan (s) and CPC counts per record, or concentrations if the header says `cm-3` or `#/cc`. STREAM inverts it with assumptions A and B and plots it against the counts this setup should record. Set the Setup values to match the run. **Download an example scan file** shows the format.
- **Load reference distribution.** Diameter (nm, or µm if the header says so) and dN/dlogDp from another instrument, overlaid on the inversions for validation.

- **Find the aerosol that explains your instruments.** Load what each instrument in the setup reported (SMPS, APS, optical counters), as bin edges and dN/dlogDp. STREAM fits up to three lognormal modes together with refractive index, absorption, density, shape factor and hygroscopicity (whichever the instruments can constrain), and shows each instrument's data against the fit. Ranges come from the fit covariance, so trade-offs between properties widen them.

Files stay in your browser. Live streaming from instruments is planned (see Project status).

### Sharing data and community-corrected responses

From the fit panel, **Share this dataset…** packages the data, setup and fit as a JSON file under CC BY 4.0 and opens GitHub's upload page for [`data/submissions`](data/). Shared datasets are reviewed and merged by pull request. `tools/analyze_submissions.js` looks across them for instrument models that disagree with the other instruments in the same way in at least 3 datasets from 2 groups, and writes a correction to `data/community-responses.json`. STREAM then offers a **Community-corrected** response for that model; the catalog response stays the default. See [data/README.md](data/README.md).

## Getting started

Use the hosted version at **[clarkson-airlab.github.io/STREAM](https://clarkson-airlab.github.io/STREAM/)**. To run it locally, open `index.html` in a web browser. No installation is needed; all calculations run in the browser.

The shared community library, saved setups and schematic reading need the hosted version of STREAM. Opened from this repository, the simulator, diagram editor and probes all work.

To work on the code:

| Path | Contents |
| --- | --- |
| `src/engine.js` | Physics engine (reference version). Runs in the browser and in Node. |
| `src/instruments.js` | Instrument catalog: commercial models and whole-instrument templates, with sources |
| `src/page.src.html`, `src/diagram.*` | Page layout, setup-diagram editor and probe panel |
| `build.py` | Rebuilds `index.html` after editing `src/`: `python3 build.py` |
| `tests/engine_check.js` | Quick engine check: `node tests/engine_check.js` |
| `python/stream.py` | Earlier Python version of the engine; lacks the dryer, APS, impactor and probe updates |

## Recent updates

- **Dec 2026** — Catalog update: Grimm 1.108 and Palas Fidas Frog optical spectrometers, a TSI SMPS 3938N56 template, Fidas 200 detection angle from Bau et al. (2026), Teledyne 651 d50 from its data sheet
- **Dec 2026** — Catalog update: Palas UF-CPC 100 and 200 (51 CPC models), LAS 3340A collection angles from TSI's 2026 sheet, Brechtel aMCPC flow and concentration limit
- **Dec 2026** — Catalog update: five more optical spectrometers (LAS 3340A, OPS 3330, PCASP-100X, Grimm 1.109, Fidas 200), GRIMM 5411 Sky-CPC (49 CPC models), an SMPS + OPS template, and published values in place of estimates for four CPCs (TSI 3756, 3757-50, 3787; MAGIC 210-LP)
- **Dec 2026** — Fit aerosol properties to several instruments at once; shared datasets and community-corrected responses; compact single-screen view
- **Dec 2026** — Optical particle spectrometers (UHSAS, POPS, Grimm 11-D, CMASS) with Mie scattering and a refractive-index setting for the aerosol
- **Dec 2026** — Instrument catalog with 48 CPC models and the MSP WPS template; save your own models; invert measured scans and compare with reference distributions
- **Nov 2026** — Trajectory-based scanning DMA transfer function
- **Oct 2026** — Download probe signals and transfer functions as CSV; upload measured data and transfer functions for comparison
- **Oct 2026** — Site menu, About/Sources/Contact pages, and per-block transfer functions
- **Oct 2026** — First public prototype: setup-diagram editor, probes, and referenced physics models

See the [full commit history](https://github.com/Clarkson-AIRLab/STREAM/commits/main).

## Project status

STREAM is updated regularly. A proposal to the U.S. National Science Foundation to expand STREAM, validate it experimentally, and release it as a community tool is under review.

This is an unvalidated research prototype. The models implement the cited papers but have not yet been checked against experiments. When an inversion uses the same models that generated the data, it recovers the input by construction; the comparisons show what assumptions cost, not that the models are correct. Validating each component and full multi-instrument systems in the laboratory is the next phase of the project.

## Contributing

We welcome measured instrument performance data, published model parameters and proposals for new models. During the prototype phase, please contact us before opening pull requests.

## Citing STREAM

See `CITATION.cff`. A DOI will be issued with the first public release.

## License

To be decided before the repository is made public.

## Contact

Suresh Dhaniyala, AIR Lab, Department of Mechanical and Aerospace Engineering, Clarkson University — sdhaniya@clarkson.edu

Feedback and feature requests are welcome through [GitHub Issues](https://github.com/Clarkson-AIRLab/STREAM/issues) or the feedback link on the [STREAM site](https://clarkson-airlab.github.io/STREAM/).
