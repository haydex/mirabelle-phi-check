// Drives the real app (a private production snapshot, served from disk) through the
// mocked harness and records what the detector answers for each rendered view. Pictures
// never leave the page: only numbers and state class names are read. The harness's route
// stays in place, so everything but /mira, the mocked /papi and the /files map is blocked.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { launch, openApp } from "../harness.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const BUILD = path.join(HERE, "build");
const PHI_WORKER_MARK = "isRendered";
const TYPES = { ".js": "text/javascript", ".html": "text/html", ".wasm": "application/wasm", ".svg": "image/svg+xml", ".png": "image/png", ".css": "text/css", ".json": "application/json", ".txt": "text/plain" };

// The chunk holding the PHI worker in the snapshot: the only one besides the main
// bundle that mentions isRendered.
export function phiWorkerFile(build = BUILD) {
  const hits = fs.readdirSync(build).filter((f) => f.endsWith(".js") && f !== "bundle.js" && fs.readFileSync(path.join(build, f), "utf8").includes(PHI_WORKER_MARK));
  if (hits.length !== 1) throw new Error(`expected one PHI worker chunk, found ${hits.length}`);
  return hits[0];
}

// The same message handling as burnedInText.worker.js, around any detector file.
export function detectorWorkerSource(file, { altChannels = false } = {}) {
  const source = fs.readFileSync(file, "utf8").replace(/^export\s+(function|const|let|class|async)/gm, "$1").replace(/^export\s*\{[^}]*\};?\s*$/gm, "");
  // Optionally the same picture again in other single channels, for comparison only: the
  // app's own filter still sees the brightest-channel answer.
  const alt = altChannels
    ? `const extras = {};
    if (isRendered && samplesPerPixel === 4) {
      const n = width * height;
      const luma = new Uint8Array(n);
      const least = new Uint8Array(n);
      for (let i = 0; i < n; i += 1) {
        const r = pixels[i * 4], g = pixels[i * 4 + 1], b = pixels[i * 4 + 2];
        luma[i] = 0.299 * r + 0.587 * g + 0.114 * b;
        least[i] = Math.min(r, g, b);
      }
      extras.luma = detectBurnedInText({ pixels: luma, width, height, samplesPerPixel: 1, isRendered: true });
      extras.least = detectBurnedInText({ pixels: least, width, height, samplesPerPixel: 1, isRendered: true });
    }`
    : "const extras = {};";
  return `${source}
self.onmessage = ({ data: { id, pixels, width, height, samplesPerPixel, isRendered } }) => {
  try {
    ${alt}
    const boxes = detectBurnedInText({ pixels, width, height, samplesPerPixel, isRendered });
    self.postMessage({ id, boxes, extras });
  } catch (error) {
    self.postMessage({ id, boxes: [], error: "failed" });
  }
};`;
}

// Runs in the page: swaps the PHI worker for one running the chosen detector, and keeps
// the numeric answers. Nothing here keeps pixels.
export function workerSpyScript({ detectorSource, workerFile }) {
  const Native = window.Worker;
  const blobUrl = URL.createObjectURL(new Blob([detectorSource], { type: "text/javascript" }));
  const state = (window.__phi = { sentRendered: 0, doneRendered: 0, rendered: [], others: [], errors: 0, swapped: 0 });
  const numeric = (b) => ({ x: b.x, y: b.y, width: b.width, height: b.height, score: b.score, characters: b.characters, lines: b.lines, complexity: b.complexity, shapeCount: b.shapeCount, onAnatomy: b.onAnatomy, isDrawn: b.isDrawn , characterHeight: b.characterHeight, view: b.view});
  window.Worker = class extends Native {
    constructor(url, options) {
      const isPhi = String(url?.href ?? url).endsWith(workerFile);
      super(isPhi ? blobUrl : url, isPhi ? undefined : options);
      if (!isPhi) return;
      state.swapped += 1;
      this.__pending = new Map();
      this.addEventListener("message", (event) => {
        const info = this.__pending.get(event.data?.id);
        if (!info) return;
        this.__pending.delete(event.data.id);
        if (event.data.error) state.errors += 1;
        const boxes = (event.data.boxes ?? []).map(numeric);
        if (info.isRendered) {
          state.doneRendered += 1;
          const extras = {};
          for (const [key, list] of Object.entries(event.data.extras ?? {})) extras[key] = list.map(numeric);
          state.rendered.push({ seq: state.doneRendered, w: info.w, h: info.h, boxes, extras, ms: Math.round(performance.now() - info.t0) });
        } else {
          state.others.push({ w: info.w, h: info.h, type: info.type, sum: info.sum, count: info.count, boxes });
        }
      });
    }
    postMessage(message, transfer) {
      if (this.__pending && message?.pixels) {
        const info = { isRendered: Boolean(message.isRendered), w: message.width, h: message.height, type: message.pixels.constructor.name, t0: performance.now() };
        if (!info.isRendered && info.type === "Float32Array") {
          let sum = 0;
          for (let i = 0; i < message.pixels.length; i += 1) sum += message.pixels[i];
          info.sum = sum;
          info.count = message.pixels.length;
        }
        this.__pending.set(message.id, info);
        if (info.isRendered) state.sentRendered += 1;
      }
      super.postMessage(message, transfer);
    }
  };
}

export async function openSnapshotApp(browser, { exams, files, viewport, deviceScaleFactor, detectorSource, workerFile }) {
  const app = await openApp(browser, { exams, files, viewport, deviceScaleFactor });
  const headers = { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" };
  // Registered after the harness's route, so it answers first, and only for /mira.
  await app.context.route(
    (url) => url.hostname === "localhost" && url.port === "8080" && url.pathname.startsWith("/mira"),
    (route) => {
      const name = new URL(route.request().url()).pathname.replace(/^\/mira\/?/, "");
      const candidate = path.join(BUILD, name);
      const isFile = name && !name.includes("..") && fs.existsSync(candidate) && fs.statSync(candidate).isFile();
      const file = isFile ? candidate : path.join(BUILD, "index.html");
      return route.fulfill({ body: fs.readFileSync(file), contentType: TYPES[path.extname(file)] ?? "application/octet-stream", headers });
    },
  );
  await app.page.addInitScript(workerSpyScript, { detectorSource, workerFile });
  return app;
}

export { launch };

// Each stop as a camera: yaw round the patient, optional elevation, optional zoom.
export function stopsFor(kind = "full") {
  const yaw = [0, 45, 90, 135, 180, 225, 270, 315].map((deg) => ({ name: `y${deg}`, yaw: deg, elevation: 0, zoom: 1 }));
  if (kind === "yaw") return yaw;
  return [
    ...yaw,
    ...[0, 90, 180, 270].map((deg) => ({ name: `y${deg}e35`, yaw: deg, elevation: 35, zoom: 1 })),
    { name: "top", yaw: 0, elevation: 90, zoom: 1 },
    { name: "bottom", yaw: 0, elevation: -90, zoom: 1 },
    { name: "y0z2", yaw: 0, elevation: 0, zoom: 2 },
    { name: "y90z2", yaw: 90, elevation: 0, zoom: 2 },
  ];
}

export const scanSettled = (page, iec, timeout = 280000) =>
  page.waitForFunction(
    (id) => {
      const chip = document.querySelector(".phi-chip");
      // The header shows no exam text any more, so the route says which exam is open.
      return location.pathname.endsWith(`/${id}`) &&
        chip && !chip.querySelector(".phi-chip-progress") && /to check|checked|confirmed|No PHI|incomplete/.test(chip.textContent) &&
        document.querySelector(".phi-3d-chip--screen:not(.is-idle):not(.is-checking)");
    },
    iec,
    { timeout },
  );

// Only numbers and fixed titles: card details and the chip's text can hold values.
export const numbersState = (page) =>
  page.evaluate(() => {
    const count = (title) => [...document.querySelectorAll("#phi-panel .phi-card")].filter((c) => c.querySelector(".phi-card-title")?.textContent === title).length;
    const classOf = (el) => (el ? [...el.classList].find((x) => x.startsWith("is-")) ?? "none" : null);
    const chips = [...document.querySelectorAll(".phi-3d-chip")];
    return {
      flatCards: count("Text in the 3D view"),
      screenCards: count("Text-like marks on screen"),
      sliceCards: count("Burned-in text"),
      faceCards: count("A face could be visible"),
      chips: chips.map(classOf),
    };
  });

const moveCamera = (page, stop, start) =>
  page.evaluate(
    ({ stop, start }) => {
      const v = window.cornerstone.getRenderingEngines()[0].getViewport("coronal3d");
      const a = (stop.yaw * Math.PI) / 180;
      const e = (stop.elevation * Math.PI) / 180;
      const n = [Math.sin(a) * Math.cos(e), -Math.cos(a) * Math.cos(e), Math.sin(e)];
      const dotZ = n[2];
      let up = [-dotZ * n[0], -dotZ * n[1], 1 - dotZ * n[2]];
      const size = Math.hypot(...up);
      up = size > 1e-6 ? up.map((u) => u / size) : stop.elevation > 0 ? [0, -1, 0] : [0, 1, 0];
      const { f, d, scale } = start;
      v.setCamera({ viewPlaneNormal: n, viewUp: up, focalPoint: f, position: [f[0] + n[0] * d, f[1] + n[1] * d, f[2] + n[2] * d], parallelScale: scale / stop.zoom });
      v.render();
    },
    { stop, start },
  );

const stopNumbers = (page, truthWorld) =>
  page.evaluate(
    ({ truthWorld }) => {
      const v = window.cornerstone.getRenderingEngines()[0].getViewport("coronal3d");
      const c = v.canvas;
      const { data, width, height } = c.getContext("2d").getImageData(0, 0, c.width, c.height);
      let lit = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i] + data[i + 1] + data[i + 2] > 30) lit += 1;
      const chip = document.querySelector(".phi-3d-chip--screen");
      const out = { canvas: [width, height], client: [c.clientWidth, c.clientHeight], litShare: +(lit / (width * height)).toFixed(3), chip: chip ? [...chip.classList].find((x) => x.startsWith("is-")) : null };
      if (truthWorld) {
        const scale = width / Math.max(c.clientWidth, 1);
        out.labels = truthWorld.map((four) => {
          const points = four.map((w) => v.worldToCanvas(w).map((p) => p * scale));
          const xs = points.map((p) => p[0]);
          const ys = points.map((p) => p[1]);
          const rect = { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
          // How the place looks, in numbers: the brightest channel's spread inside it.
          const x0 = Math.max(Math.floor(rect.x), 0), y0 = Math.max(Math.floor(rect.y), 0);
          const x1 = Math.min(Math.ceil(rect.x + rect.width), width - 1), y1 = Math.min(Math.ceil(rect.y + rect.height), height - 1);
          const levels = [];
          for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) {
            const i = (y * width + x) * 4;
            levels.push(Math.max(data[i], data[i + 1], data[i + 2]));
          }
          levels.sort((p, q) => p - q);
          const pick = (share) => levels[Math.min(Math.floor(share * levels.length), levels.length - 1)] ?? 0;
          return { rect, inCanvas: levels.length, p10: pick(0.1), p50: pick(0.5), p90: pick(0.9) };
        });
      }
      return out;
    },
    { truthWorld },
  );

const rawState = (page) => page.evaluate(() => ({ sent: window.__phi.sentRendered, done: window.__phi.doneRendered, errors: window.__phi.errors, swapped: window.__phi.swapped }));

const renderedOnce = (page, timeout) =>
  page.evaluate(
    (timeout) =>
      new Promise((resolve) => {
        const v = window.cornerstone.getRenderingEngines()[0].getViewport("coronal3d");
        const name = window.cornerstone.Enums.Events.IMAGE_RENDERED;
        const done = (value) => { v.element.removeEventListener(name, on); clearTimeout(timer); resolve(value); };
        const on = () => done(true);
        const timer = setTimeout(() => done(false), timeout);
        v.element.addEventListener(name, on);
      }),
    timeout,
  );

// Past this after a rendering, the app's check has been sent, unless the picture is
// the same as the one it last checked.
const SETTLE_MARGIN_MS = 1100;

// Turns to each stop in the running app, and waits for the app's own check of that view.
export async function tourExam(page, stops, { truthWorld = null, quietMs = 900, waitMs = 60000, repeats = 1 } = {}) {
  const start = await page.evaluate(() => {
    const v = window.cornerstone.getRenderingEngines()[0].getViewport("coronal3d");
    const { focalPoint, position, parallelScale } = v.getCamera();
    return { f: focalPoint, d: Math.hypot(position[0] - focalPoint[0], position[1] - focalPoint[1], position[2] - focalPoint[2]), scale: parallelScale };
  });
  const rows = [];
  for (const stop of stops) {
    const before = await rawState(page);
    const t0 = Date.now();
    const rendered = renderedOnce(page, waitMs);
    await moveCamera(page, stop, start);
    const didRender = await rendered;
    await page.waitForTimeout(SETTLE_MARGIN_MS);
    let timedOut = !didRender;
    try {
      await page.waitForFunction(() => window.__phi.doneRendered === window.__phi.sentRendered, undefined, { timeout: waitMs, polling: 100 });
    } catch (error) {
      if (error.name !== "TimeoutError") throw error;
      timedOut = true;
    }
    // A late re-render can still bring a second check of this view.
    let last = (await rawState(page)).done;
    for (let quiet = 0; quiet < quietMs && !timedOut; quiet += 150) {
      await page.waitForTimeout(150);
      const now = await rawState(page);
      if (now.done !== last || now.sent !== now.done) { last = now.done; quiet = -150; }
    }
    const numbers = await stopNumbers(page, truthWorld);
    const answers = await page.evaluate((seq) => window.__phi.rendered.filter((r) => r.seq > seq), before.done);
    const samePicture = answers.length === 0;
    const answer = samePicture ? await page.evaluate(() => window.__phi.rendered.at(-1) ?? null) : answers.at(-1);
    const again = [];
    // The same camera again: does the picture, and what's found on it, hold?
    for (let repeat = 1; repeat < repeats; repeat += 1) {
      const held = await rawState(page);
      const reRendered = renderedOnce(page, waitMs);
      await moveCamera(page, stop, start);
      await reRendered;
      await page.waitForTimeout(SETTLE_MARGIN_MS);
      await page.waitForFunction(() => window.__phi.doneRendered === window.__phi.sentRendered, undefined, { timeout: waitMs, polling: 100 }).catch(() => {});
      const fresh = await page.evaluate((seq) => window.__phi.rendered.filter((r) => r.seq > seq), held.done);
      again.push(fresh.length ? { samePicture: false, boxes: fresh.at(-1).boxes } : { samePicture: true, boxes: answer?.boxes ?? [] });
    }
    rows.push({ stop: stop.name, yaw: stop.yaw, elevation: stop.elevation, zoom: stop.zoom, ms: Date.now() - t0, timedOut, samePicture, checks: answers.length, boxes: answer?.boxes ?? [], extras: answer?.extras ?? {}, detectMs: answer?.ms ?? null, again, ...numbers });
  }
  return rows;
}

// The app's gate on what's on screen (phi3dMarks), for a pane `paneHeight` pixels tall.
export const currentFilter = (b, paneHeight) => b.score >= 0.7 && b.characterHeight >= 0.036 * paneHeight;
