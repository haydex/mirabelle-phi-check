# PHI benchmark

Measures the PHI Check on real anatomy, and rebuilds its text detector's models. Not part of the app: nothing here is bundled, and it has its own dependencies (`npm install` in this folder).

## The data

[MIDI-B](https://doi.org/10.7937/cf2p-aw56) from The Cancer Imaging Archive: real, de-identified CT, MR, PET, DX, CR, MG and US.

- `MIDI-B-Synthetic-*` has fake PHI inserted in headers and pixels.
- `MIDI-B-Curated-*` is the same images with the PHI removed by TCIA's curators.

Matching each file to its twin by its pixels (`pair.mjs`) shows exactly where burned-in PHI is, and which tags changed, without anyone reading a value or looking at an image. The data isn't kept in the repo.

```
node download.mjs data 6 MIDI-B-Synthetic-Validation MIDI-B-Curated-Validation
node pair.mjs data MIDI-B-Synthetic-Validation MIDI-B-Curated-Validation pairs.json
node make-masks.mjs
```

The Test collections go in `data-test`, for one final measurement only. Don't tune on them.

### Data and licence

Every collection used here is CC BY 4.0, and TCIA requires its citation, DOI included, wherever results from it are used. That includes the models in `src/features/phi/textModels.js`, trained on MIDI-B-Curated-Validation, and the numbers in `docs/phi-check.md`.

- MIDI-B (all four collections): Rutherford, M. W., Nolan, T., Pei, L., Wagner, U., Pan, Q., Farmer, P., Smith, K., Kopchick, B., Laura Opsahl-Ong, Sutton, G., Clunie, D. A., Farahani, K., & Prior, F. (2025). Data in Support of the MIDI-B Challenge (MIDI-B-Synthetic-Validation, MIDI-B-Curated-Validation, MIDI-B-Synthetic-Test, MIDI-B-Curated-Test) (Version 1) [Data set]. The Cancer Imaging Archive. https://doi.org/10.7937/cf2p-aw56

`eval-extra.mjs` also reads, from `data-extra`:

- COVID-19-AR: Desai, S., Baghal, A., Wongsurawat, T., Al-Shukri, S., Gates, K., Farmer, P., Rutherford, M., Blake, G.D., Nolan, T., Powell, T., Sexton, K., Bennett, W., Prior, F. (2020). Data from Chest Imaging with Clinical and Genomic Correlates Representing a Rural COVID-19 Positive Population [Data set]. The Cancer Imaging Archive. https://doi.org/10.7937/tcia.2020.py71-5978
- CMMD: Cui, Chunyan; Li Li; Cai, Hongmin; Fan, Zhihao; Zhang, Ling; Dan, Tingting; Li, Jiao; Wang, Jinghua. (2021) The Chinese Mammography Database (CMMD): An online mammography database with biopsy confirmed types for machine diagnosis of breast. The Cancer Imaging Archive. https://doi.org/10.7937/tcia.eqde-4b16
- Prostate-MRI-US-Biopsy: Natarajan, S., Priester, A., Margolis, D., Huang, J., & Marks, L. (2020). Prostate MRI and Ultrasound With Pathology and Coordinates of Tracked Biopsy (Prostate-MRI-US-Biopsy) (version 2) [Data set]. The Cancer Imaging Archive. https://doi.org/10.7937/TCIA.2020.A61IOC1A
- B-mode-and-CEUS-Liver: Eisenbrey, J., Lyshchik, A., & Wessner, C. (2021). Ultrasound data of a variety of liver masses [Data set]. The Cancer Imaging Archive. https://doi.org/10.7937/tcia.2021.v4z7-tc39

Use also follows the [TCIA Data Usage Policy](https://www.cancerimagingarchive.net/data-usage-policies-and-restrictions/).

## Numbers only

The data can hold fake PHI, and other collections may hold more than they should. Everything here prints counts, sizes, positions, scores and tag numbers. Keep it that way:

- Never print or log a tag's value, a file name within a series, OCR text or pixels.
- Never look at an image from these folders, or run `strings` or a hex dump on them.
- Keep scripts outside the data folders, and pass their paths as arguments.

## Measuring

```
node bundle-detector.mjs          # the app's modules as .build/detector.mjs
mkdir -p results
./scoreboard.sh .build/detector.mjs name 4        # add "quick" to sample slices
node eval-header.mjs data pairs.json              # header rules against curators' changes
./view3d/run-3d.sh .build/detector.mjs name flat  # flattened views
./view3d/run-3d.sh .build/detector.mjs name screen  # the on-screen check, in a browser
```

How to read a scoreboard: CT, MR and PT curated slices have almost no burned-in text, so nearly every box on them is false. Not all: a few MR series keep real text that OCR reads, and training (`train/collect.mjs`) took every curated CT, MR and PT slice as "not text", theirs included (see `docs/phi-check.md`). US, DX, CR and MG keep harmless real text, so a box there isn't necessarily false. Painted regions are the most real measure of misses. Invented text (`eval-inject.mjs`) covers what the painted regions don't, in 12 fonts the character model never trained on.

`same-answers.mjs a.js b.js` checks that two builds give identical boxes on real frames. Use it after any refactor.

The on-screen tools drive a private production build of the app through `harness.mjs`, which mocks every `/papi` and `/files` request and blocks everything else. Keep that so: the dev server proxies production. Build it with `npx webpack --mode production --devtool false --output-path tools/phi-benchmark/view3d/build` from the repo root. The on-screen numbers in `docs/phi-check.md` were measured in such a build, made just before midnight on 5 November. The on-screen check and the detector haven't changed since, but other PHI code has (the flattened views and the header rules), so rebuild before measuring again, and after any later change to the app's PHI code.

Flattened views:

- `flat-eval.mjs` measures a view as the scanner does (`detectInView` in `phiScanner.js`): it looks at the picture and, if it's short, at the picture padded to square (`paddedPicture`), keeps each look's boxes from 0.7, the scanner's threshold, and takes their merge by `withTallLettering` whole (both in `volumeProjections.js`). The merge can leave out boxes of either look, such as lettering no taller than one of the volume's rows (the one-row rule). The plain look's boxes under 0.7 follow, through the same one-row rule, for the counts below 0.7; the padded look's aren't kept.
- Before the one-row rule came in (6 November), `flat-eval.mjs` kept every box of the plain look, and the padded look's tall lettering at any score. On the validation volumes, the new merge alone took label boxes at any score from 4,024 to 3,921, and moved nothing at 0.7. So counts below 0.7 from before then, such as the label boxes at any score in `flat-recall.mjs` and `flat-gates.mjs`'s slice-mode rows at 0.6, can't be compared with later ones. Its rendered-mode rows don't go through the merge, so they can.
- `flat-report.mjs` and `flat-recall.mjs` count at a score of 0.8 unless given another. The app reports flattened-view boxes from 0.7 (`MIN_PROJECTION_SCORE` in `phiScanner.js`), so pass `0.7` to match it. `run-3d.sh` uses the default.
- `flat-eval.mjs` reads `data/MIDI-B-Curated-Validation` under the current folder, and refuses a path naming `data-test`. To measure the Test set, run it from a folder of its own holding `data/MIDI-B-Curated-Validation` as a link to the test collection, with `masks`, `view3d` and a `results` folder beside it. The flattened views were measured there twice on 6 November (see `docs/phi-check.md`), so the Test set is no longer fresh for them.
- The screen tools take a volume's last three worker messages for its flattened views. With the second look a volume can send five, so `screen-tour`'s flat counts and `screen-paint`'s `flatBoxes` (and `paint-report`'s flattened front view section) are off. They're for information only; the on-screen boxes and the panel's cards are counted right.

## Rebuilding the models

`train/retrain.sh` renders text in fonts kept apart from the benchmark's, collects shapes from curated CT, MR, PT, X-ray and ultrasound, trains the character network, mines its hard cases, trains again, fits the line model, and writes `src/features/phi/textModels.js`. Series are split into train, validation and test, never slices, because neighbouring slices are nearly the same. Afterwards run a full scoreboard, then the Test collections once.

Compare with the numbers in `docs/phi-check.md`, and count both false boxes and text found: a change that only counts false boxes hides what it costs.
