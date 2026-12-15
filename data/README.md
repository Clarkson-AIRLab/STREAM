# Shared datasets

Measurements that users chose to share from STREAM's **Find the aerosol that explains your instruments** panel. Each file in `submissions/` is one dataset: several instruments sampling the same aerosol over the same period, with the setup that connects them. All datasets are released under CC BY 4.0; cite the contributor named in the file.

## How a dataset gets here

1. In STREAM, load each instrument's reported size distribution and run the fit.
2. Choose **Share this dataset…**, fill in your name, affiliation, site and notes, and accept the license.
3. STREAM downloads a JSON file and opens GitHub's upload page for this folder. Drop the file there and choose **Create a new branch and start a pull request**.
4. A maintainer checks it (real measurements, complete metadata, plausible units) and merges it.

## What happens with the collection

`tools/analyze_submissions.js` reads every dataset. For each instrument that has a catalog model, it fits the aerosol to the other instruments in the same dataset and records how far that instrument's data sit from the prediction at each reported size. When the same model is off in the same direction, at the same sizes, in at least 3 datasets from at least 2 groups, by more than 10% and well beyond the scatter, the script writes a correction to `community-responses.json`. Each pass leaves out size ranges already flagged for other instruments, so one biased instrument does not make its neighbours look biased.

STREAM then offers a **Community-corrected** response for that model (on the optical spectrometer block, and in the fit panel). The catalog response stays the default, so users choose whether to apply the correction.

A correction says the model and the data disagree consistently. It does not say why: calibration practice, firmware binning, inlet design, or physics the model lacks can all cause it. The datasets listed under `datasets_used` are the evidence.

Run it with `node tools/analyze_submissions.js` (a few minutes for tens of datasets).

## File format (`stream-submission/1`)

| Field | Content |
|---|---|
| `format` | `"stream-submission/1"` |
| `license` | `"CC-BY-4.0"` |
| `contributor` | `{ name, affiliation }` |
| `site`, `notes`, `submitted` | free text, ISO date |
| `setup.params` | STREAM setup values used (flows, humidity, line, aerosol properties) |
| `instruments[]` | `name`, `kind` (`smps`, `aps`, `ops`), `model` (catalog id or null), `rh` (0–1), `segments` (tubing), `ops` or `aps` (instrument settings), `lo_m`, `hi_m` (bin edges in metres, in the instrument's own diameter), `dNdlogDp_cm3` |
| `fit` | the contributor's fit result: `fitted` properties, `theta`, `ranges`, `modes`, `redchi2` |
