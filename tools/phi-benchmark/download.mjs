// Downloads whole public series into scratch, one new directory per series. Keeps no patient fields, prints counts only.
// usage: node download.mjs <dataRoot> <concurrency> <collection[:modalityList[:maxSeries]]> ...
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
const API = "https://services.cancerimagingarchive.net/nbia-api/services/v1";
const [root, concurrencyArg, ...specs] = process.argv.slice(2);
const concurrency = Number(concurrencyArg);
const getJson = async (p) => { for (let t = 0; ; t++) { try { const r = await fetch(`${API}/${p}`); if (!r.ok) throw new Error(String(r.status)); return await r.json(); } catch (e) { if (t >= 4) throw e; await new Promise((r) => setTimeout(r, 2000 * (t + 1))); } } };
const manifestPath = path.join(root, "manifest.json");
const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath)) : [];
const known = new Set(manifest.map((m) => m.uid));
const jobs = [];
for (const spec of specs) {
  const [collection, modalities, maxSeries] = spec.split(":");
  const wanted = modalities ? new Set(modalities.split(",")) : null;
  const series = await getJson(`getSeries?Collection=${encodeURIComponent(collection)}`);
  const perModality = {};
  // Smallest first, so that results come early and a size cap keeps variety.
  series.sort((a, b) => Number(a.FileSize ?? 0) - Number(b.FileSize ?? 0));
  for (const s of series) {
    if (s.Modality === "SR" || (wanted && !wanted.has(s.Modality))) continue;
    perModality[s.Modality] = (perModality[s.Modality] ?? 0) + 1;
    if (maxSeries && perModality[s.Modality] > Number(maxSeries)) continue;
    if (known.has(s.SeriesInstanceUID)) continue;
    // Only what's needed to find the files again: the series id, modality and size.
    jobs.push({ uid: s.SeriesInstanceUID, collection, modality: s.Modality, images: Number(s.ImageCount ?? 0), mb: Number(s.FileSize ?? 0) / 1e6 });
  }
}
jobs.sort((a, b) => a.mb - b.mb);
const totalMb = jobs.reduce((n, j) => n + j.mb, 0);
console.log(`to fetch: ${jobs.length} series, ${Math.round(totalMb)} MB`);
let next = 0, done = 0, failed = 0, doneMb = 0;
const started = Date.now();
async function fetchOne(job, index) {
  const dir = path.join(root, job.collection, `${job.modality}-${String(index).padStart(5, "0")}`);
  fs.mkdirSync(dir, { recursive: true });
  const zipPath = path.join(dir, "series.zip");
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const r = await fetch(`${API}/getImage?SeriesInstanceUID=${encodeURIComponent(job.uid)}`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      fs.writeFileSync(zipPath, Buffer.from(await r.arrayBuffer()));
      const un = spawnSync("unzip", ["-o", "-q", zipPath, "-d", dir], { stdio: "ignore" });
      if (un.status !== 0) throw new Error(`unzip ${un.status}`);
      fs.rmSync(zipPath);
      return dir;
    } catch (e) {
      if (attempt === 3) throw e;
      await new Promise((r) => setTimeout(r, 3000 * (attempt + 1)));
    }
  }
}
async function worker() {
  while (next < jobs.length) {
    const index = manifest.length + next;
    const job = jobs[next++];
    try {
      const dir = await fetchOne(job, index);
      manifest.push({ ...job, dir: path.relative(root, dir) });
      done++; doneMb += job.mb;
    } catch { failed++; }
    if ((done + failed) % 25 === 0 || done + failed === jobs.length) {
      fs.writeFileSync(manifestPath, JSON.stringify(manifest));
      console.log(`${done + failed}/${jobs.length} series, ${failed} failed, ${Math.round(doneMb)}/${Math.round(totalMb)} MB, ${Math.round((Date.now() - started) / 1000)} s`);
    }
  }
}
await Promise.all(Array.from({ length: concurrency }, worker));
fs.writeFileSync(manifestPath, JSON.stringify(manifest));
console.log(`DONE ${done} ok, ${failed} failed`);
