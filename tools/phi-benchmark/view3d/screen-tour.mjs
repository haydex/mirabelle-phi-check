// The on-screen check on real curated volumes: every hit is false. Numbers only.
// usage: node view3d/screen-tour.mjs <detector.js> <name> <series,series,...> [--dsf=1] [--size=1600x1000] [--maxSlices=150] [--stops=full|yaw]
// cwd must be tools/phi-benchmark. Writes results/view3d-<name>.screen.json as it goes; read with screen-report.mjs.
import fs from "node:fs";
import path from "node:path";
import { launch, openSnapshotApp, phiWorkerFile, detectorWorkerSource, stopsFor, scanSettled, numbersState, tourExam } from "./screenlib.mjs";
import { volumeOfSeries } from "./flatlib.mjs";

const [detector, name, seriesCsv, ...flags] = process.argv.slice(2);
const option = (key, fallback) => flags.find((f) => f.startsWith(`--${key}=`))?.split("=")[1] ?? fallback;
const dsf = Number(option("dsf", "1"));
const [vw, vh] = option("size", "1600x1000").split("x").map(Number);
const maxSlices = Number(option("maxSlices", "150"));
const stops = stopsFor(option("stops", "full"));
const repeats = Number(option("repeats", "1"));
// Another preset than the modality's default, as a curator might choose.
const preset = option("preset", "");
const base = path.resolve("data/MIDI-B-Curated-Validation");
const outFile = `results/view3d-${name}.screen.json`;
const results = [];
const browser = await launch();
const detectorSource = detectorWorkerSource(detector, { altChannels: option("alt", "0") === "1" });
const workerFile = phiWorkerFile();

// Reads each file when it's asked for, so a series never sits in memory.
class DiskFiles extends Map {
  constructor(table) { super(); this.table = table; }
  get(key) { const file = this.table.get(key); return file ? fs.readFileSync(file) : undefined; }
}

let iec = 993000;
for (const series of seriesCsv.split(",")) {
  iec += 1;
  const vol = volumeOfSeries(path.join(base, series));
  const row = { series, mod: series.split("-")[0] };
  if (vol.skip) { row.skip = vol.skip; results.push(row); continue; }
  const startAt = Math.max(0, Math.floor((vol.slices.length - maxSlices) / 2));
  const slices = vol.slices.slice(startAt, startAt + maxSlices);
  const table = new Map(slices.map((s, k) => [`real/${iec}/${k}.dcm`, s.file]));
  const frames = slices.map((_, k) => ({ path: `real/${iec}/${k}.dcm`, num_of_frames: 1 }));
  const exams = { [iec]: { volumetric: true, modality: vol.modality, frames, details: { patient_id: "AR-1", series_description: "X", path: "/p" } } };
  const app = await openSnapshotApp(browser, { exams, files: new DiskFiles(table), viewport: { width: vw, height: vh }, deviceScaleFactor: dsf, detectorSource, workerFile });
  const t0 = Date.now();
  try {
    await app.page.goto(`http://localhost:8080/mira/review/dicom/iec/${iec}`, { waitUntil: "domcontentloaded" });
    await scanSettled(app.page, iec);
    row.loadMs = Date.now() - t0;
    row.slices = slices.length;
    row.totalSlices = vol.slices.length;
    row.dims = vol.dimensions.slice(0, 2);
    row.state = await numbersState(app.page);
    const others = await app.page.evaluate(() => { const o = window.__phi.others; return { n: o.length, slicesFlagged: o.slice(0, -3).filter((x) => x.boxes.length).length, flat: o.slice(-3).map((x) => ({ w: x.w, h: x.h, type: x.type, sum: x.sum, count: x.count, boxes: x.boxes })) }; });
    row.flat = others.flat;
    row.sliceMessages = others.n - 3;
    row.slicesWithBoxes = others.slicesFlagged;
    if (preset) {
      await app.page.evaluate(async (name) => {
        const v = window.cornerstone.getRenderingEngines()[0].getViewport("coronal3d");
        await v.setProperties({ preset: name });
        v.render();
      }, preset);
      row.preset = preset;
    }
    row.stops = await tourExam(app.page, stops, { repeats });
    row.stateAfter = await numbersState(app.page);
  } catch (error) {
    // Only the kind of failure: a message could quote what's on the page.
    row.failed = error.name;
  }
  row.pageErrors = app.pageErrors.length;
  row.consoleErrors = app.consoleErrors.filter((e) => !/Failed to load resource/.test(e)).length;
  row.unknownApi = app.unknown.size;
  row.swapped = await app.page.evaluate(() => window.__phi?.swapped ?? null).catch(() => null);
  await app.context.close();
  results.push(row);
  fs.writeFileSync(outFile, JSON.stringify(results));
  console.log(`${series}: ${row.failed ? `failed ${row.failed}` : `load ${Math.round(row.loadMs / 1000)} s, stops ${row.stops?.length}, flagged ${row.stops?.filter((s) => s.chip === "is-flagged").length}`}; page errors ${row.pageErrors}, console errors ${row.consoleErrors}`);
}
await browser.close();
process.exit(0);
