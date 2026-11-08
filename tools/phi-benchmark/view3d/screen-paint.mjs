// Recall of the 3D checks: paints invented labels into real volumes and tours the app.
// A label is on screen where its corners project; a box over that rectangle found it.
// usage: node view3d/screen-paint.mjs <detector.js> <name> <series,...> [--geometry=flat|oblique] [--dsf=1] [--size=1600x1000] [--maxSlices=100] [--mm=16] [--rows=8]
// cwd must be tools/phi-benchmark. Writes results/view3d-<name>.paint.json as it goes. Numbers only.
import fs from "node:fs";
import path from "node:path";
import { launch, openSnapshotApp, phiWorkerFile, detectorWorkerSource, scanSettled, numbersState, tourExam } from "./screenlib.mjs";
import { volumeOfSeries } from "./flatlib.mjs";
import { planLabels, patchedSlice, windowed, LABEL_SPECS } from "./paintlib.mjs";

const [detector, name, seriesCsv, ...flags] = process.argv.slice(2);
const option = (key, fallback) => flags.find((f) => f.startsWith(`--${key}=`))?.split("=")[1] ?? fallback;
const dsf = Number(option("dsf", "1"));
const [vw, vh] = option("size", "1600x1000").split("x").map(Number);
const maxSlices = Number(option("maxSlices", "100"));
const geometry = option("geometry", "flat");
const mm = Number(option("mm", "16"));
const rows = Number(option("rows", "8"));
const repeats = Number(option("repeats", "1"));
const base = path.resolve("data/MIDI-B-Curated-Validation");
const outFile = `results/view3d-${name}.paint.json`;
const results = [];
const browser = await launch();
const detectorSource = detectorWorkerSource(detector, { altChannels: option("alt", "0") === "1" });
const workerFile = phiWorkerFile();

const stopSets = {
  flat: [{ name: "y0", yaw: 0, elevation: 0, zoom: 1 }, { name: "y20", yaw: 20, elevation: 0, zoom: 1 }, { name: "y340", yaw: 340, elevation: 0, zoom: 1 }, { name: "y0z2", yaw: 0, elevation: 0, zoom: 2 }, { name: "y0z15", yaw: 0, elevation: 0, zoom: 1.5 }],
  skin: [{ name: "y0", yaw: 0, elevation: 0, zoom: 1 }, { name: "y20", yaw: 20, elevation: 0, zoom: 1 }, { name: "y340", yaw: 340, elevation: 0, zoom: 1 }, { name: "y0z2", yaw: 0, elevation: 0, zoom: 2 }, { name: "y0z15", yaw: 0, elevation: 0, zoom: 1.5 }],
  oblique: [{ name: "y0", yaw: 0, elevation: 0, zoom: 1 }, { name: "y45", yaw: 45, elevation: 0, zoom: 1 }, { name: "y315", yaw: 315, elevation: 0, zoom: 1 }, { name: "y45z2", yaw: 45, elevation: 0, zoom: 2 }, { name: "y315z2", yaw: 315, elevation: 0, zoom: 2 }],
};

class DiskFiles extends Map {
  constructor(table) { super(); this.table = table; }
  get(key) { const e = this.table.get(key); return e ? patchedSlice(e.entry, e.list, e.tech) : undefined; }
}
const overlap = (t, b) => { const w = Math.min(t.x + t.width, b.x + b.width) - Math.max(t.x, b.x), h = Math.min(t.y + t.height, b.y + b.height) - Math.max(t.y, b.y); return w > 0 && h > 0 ? (w * h) / Math.max(t.width * t.height, 1) : 0; };

let iec = 995000;
for (const series of seriesCsv.split(",")) {
  iec += 1;
  const full = volumeOfSeries(path.join(base, series));
  const row = { series, mod: series.split("-")[0], geometry };
  if (full.skip) { row.skip = full.skip; results.push(row); continue; }
  const vol = windowed(full, maxSlices);
  const specs = LABEL_SPECS[geometry].map((s) => ({ ...s, mmAtLeast: mm, rowsAtLeast: rows }));
  const { labels, patches, front } = planLabels(vol, specs, `${series}/${geometry}`);
  const tech = { signed: vol.signed };
  const table = new Map(vol.slices.map((entry, k) => [`real/${iec}/${k}.dcm`, { entry, list: patches.get(k), tech }]));
  const frames = vol.slices.map((_, k) => ({ path: `real/${iec}/${k}.dcm`, num_of_frames: 1 }));
  const exams = { [iec]: { volumetric: true, modality: vol.modality, frames, details: { patient_id: "AR-1", series_description: "X", path: "/p" } } };
  const app = await openSnapshotApp(browser, { exams, files: new DiskFiles(table), viewport: { width: vw, height: vh }, deviceScaleFactor: dsf, detectorSource, workerFile });
  try {
    await app.page.goto(`http://localhost:8080/mira/review/dicom/iec/${iec}`, { waitUntil: "domcontentloaded" });
    await scanSettled(app.page, iec);
    row.slices = vol.slices.length;
    row.dims = vol.dimensions.slice(0, 2);
    row.front = front;
    const usable = labels.filter((l) => !l.skipped);
    const flat = await app.page.evaluate(() => { const o = window.__phi.others; return { sliceBoxes: o.slice(0, -3).filter((x) => x.boxes.length).length, views: o.slice(-3).map((x) => ({ w: x.w, h: x.h, boxes: x.boxes })) }; });
    row.flatBoxes = flat.views.map((v) => v.boxes);
    row.flatDims = flat.views.map((v) => [v.w, v.h]);
    row.slicesWithBoxes = flat.sliceBoxes;
    row.state = await numbersState(app.page);
    // One tour reads every label's place at every stop.
    const stops = stopSets[geometry];
    const tour = await tourExam(app.page, stops, { truthWorld: usable.map((l) => l.corners), repeats });
    usable.forEach((label, index) => {
      label.perStop = tour.map((t) => {
        const place = t.labels[index];
        return { stop: t.stop, rect: place.rect, p10: place.p10, p50: place.p50, p90: place.p90, inCanvas: place.inCanvas, boxes: t.boxes.filter((b) => overlap(place.rect, b) >= 0.3), extras: Object.fromEntries(Object.entries(t.extras ?? {}).map(([key, list]) => [key, list.filter((b) => overlap(place.rect, b) >= 0.3)])), again: t.again.map((a) => ({ samePicture: a.samePicture, boxes: a.boxes.filter((b) => overlap(place.rect, b) >= 0.3) })) };
      });
    });
    row.tour = tour.map((t) => ({ stop: t.stop, n: t.boxes.length, timedOut: t.timedOut, lit: t.litShare, canvas: t.canvas, boxes: t.boxes, extras: t.extras, again: t.again }));
    row.labels = labels.map(({ corners, ...rest }) => rest);
  } catch (error) {
    row.failed = error.name;
  }
  row.pageErrors = app.pageErrors.length;
  await app.context.close();
  results.push(row);
  fs.writeFileSync(outFile, JSON.stringify(results));
  console.log(`${series} ${geometry}: ${row.failed ? `failed ${row.failed}` : `labels ${row.labels.filter((l) => !l.skipped).length}/${row.labels.length}`}`);
}
await browser.close();
process.exit(0);

