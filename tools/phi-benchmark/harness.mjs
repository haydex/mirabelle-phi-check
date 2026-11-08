// Drives the real app with every /papi and /files call answered here, and anything else outside
// the dev server's /mira assets blocked, so nothing can reach the production backend. The exams
// built here are SYNTHETIC and their names invented, but the view3d tools also serve public
// curated slices through `files`, so real images do load. Numbers and DOM checks only.
import zlib from "node:zlib";
import { chromium } from "playwright-core";

export const FAKE_NAME = "ZZTESTOVA^QUINN";
const CT = "1.2.840.10008.5.1.4.1.1.2";
const TS = "1.2.840.10008.1.2.1";
const pad = (s, filler = " ") => (s.length % 2 ? s + filler : s);

function el(group, element, vr, value) {
  const tag = Buffer.alloc(4);
  tag.writeUInt16LE(group, 0);
  tag.writeUInt16LE(element, 2);
  const long = ["OB", "OW", "UN", "SQ", "UT"].includes(vr);
  const body = Buffer.isBuffer(value)
    ? value
    : typeof value === "number"
      ? (() => { const b = Buffer.alloc(2); b.writeUInt16LE(value); return b; })()
      : Buffer.from(pad(value, vr === "UI" ? "\0" : " "), "latin1");
  const head = Buffer.alloc(long ? 8 : 4);
  head.write(vr, 0, "latin1");
  if (long) head.writeUInt32LE(body.length, 4);
  else head.writeUInt16LE(body.length, 2);
  return Buffer.concat([tag, head, body]);
}

export function dicomFile({ uid, modality, instance, size, pixels, spacing = 1, thickness = 1, seriesUid = "1.2.3.998.1", tags = [] }) {
  const meta = Buffer.concat([el(0x0002, 0x0002, "UI", CT), el(0x0002, 0x0003, "UI", uid), el(0x0002, 0x0010, "UI", TS)]);
  const metaLength = Buffer.alloc(4);
  metaLength.writeUInt32LE(meta.length);
  const all = [
    el(0x0008, 0x0016, "UI", CT),
    el(0x0008, 0x0018, "UI", uid),
    el(0x0008, 0x0060, "CS", modality),
    ...tags,
    el(0x0020, 0x000d, "UI", "1.2.3.998.0"),
    el(0x0020, 0x000e, "UI", seriesUid),
    el(0x0020, 0x0013, "IS", String(instance)),
    el(0x0020, 0x0032, "DS", `0\\0\\${instance * thickness}`),
    el(0x0020, 0x0037, "DS", "1\\0\\0\\0\\1\\0"),
    el(0x0028, 0x0002, "US", 1),
    el(0x0028, 0x0004, "CS", "MONOCHROME2"),
    el(0x0028, 0x0010, "US", size),
    el(0x0028, 0x0011, "US", size),
    el(0x0028, 0x0030, "DS", `${spacing}\\${spacing}`),
    el(0x0028, 0x0100, "US", 16),
    el(0x0028, 0x0101, "US", 16),
    el(0x0028, 0x0102, "US", 15),
    el(0x0028, 0x0103, "US", 1),
    el(0x0028, 0x1052, "DS", "0"),
    el(0x0028, 0x1053, "DS", "1"),
    el(0x7fe0, 0x0010, "OW", pixels),
  ];
  return Buffer.concat([Buffer.alloc(128), Buffer.from("DICM", "latin1"), el(0x0002, 0x0000, "UL", metaLength), meta, ...all]);
}
export const tag = el;

let seed = 777;
export const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
export const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-9)) * Math.cos(2 * Math.PI * rand());

export async function launch() {
  return chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
  });
}

// Text as a mask, from Chrome's own rasteriser, so it looks like real burned-in text.
export async function textMasks(browser, size, items) {
  const page = await browser.newPage();
  const b64 = await page.evaluate(({ size, items }) => {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const x = c.getContext("2d", { willReadFrequently: true });
    x.fillStyle = "#000"; x.fillRect(0, 0, size, size);
    x.fillStyle = "#fff";
    for (const it of items) { x.font = `${it.size}px monospace`; x.textBaseline = "top"; x.fillText(it.text, it.x, it.y); }
    const d = x.getImageData(0, 0, size, size).data;
    const out = new Uint8Array(size * size);
    for (let i = 0; i < out.length; i++) out[i] = d[i * 4];
    let s = ""; for (let i = 0; i < out.length; i += 8192) s += String.fromCharCode(...out.subarray(i, i + 8192));
    return btoa(s);
  }, { size, items });
  await page.close();
  return new Uint8Array(Buffer.from(b64, "base64"));
}

export function bodyPixels(size, withBody = true) {
  const px = new Int16Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const inBody = withBody && ((x - size / 2) ** 2) / (size * 0.36) ** 2 + ((y - size / 2) ** 2) / (size * 0.27) ** 2 < 1;
    px[y * size + x] = (inBody ? 40 : -1000) + Math.round(gauss() * 10);
  }
  return px;
}
export const toBuffer = (px) => Buffer.from(px.buffer, px.byteOffset, px.byteLength);

export function burn(px, mask, value) {
  for (let i = 0; i < mask.length; i++) if (mask[i] > 0) px[i] = px[i] * (1 - mask[i] / 255) + value * (mask[i] / 255);
  return px;
}

export function niftiFile({ dims, spacing, description = "", voxels }) {
  const h = Buffer.alloc(352);
  h.writeInt32LE(348, 0);
  [3, dims[0], dims[1], dims[2], 1, 1, 1, 1].forEach((d, i) => h.writeInt16LE(d, 40 + i * 2));
  h.writeInt16LE(4, 70);
  h.writeInt16LE(16, 72);
  [1, spacing[0], spacing[1], spacing[2], 1, 1, 1, 1].forEach((p, i) => h.writeFloatLE(p, 76 + i * 4));
  h.writeFloatLE(352, 108);
  h.writeFloatLE(1, 112);
  h.write(description, 148, 80, "latin1");
  h.writeInt16LE(1, 254);
  [spacing[0], 0, 0, 0].forEach((v, i) => h.writeFloatLE(v, 280 + i * 4));
  [0, spacing[1], 0, 0].forEach((v, i) => h.writeFloatLE(v, 296 + i * 4));
  [0, 0, spacing[2], 0].forEach((v, i) => h.writeFloatLE(v, 312 + i * 4));
  h.write("n+1\0", 344, "latin1");
  return zlib.gzipSync(Buffer.concat([h, toBuffer(voxels)]));
}

// exams: { [iec]: { volumetric, modality, details, frames: [{path, num_of_frames}] } }, files: Map(path -> Buffer)
export async function openApp(browser, { exams = {}, files = new Map(), niftis = {}, viewport = { width: 1600, height: 1000 }, allowFonts = false, colorScheme = "dark", deviceScaleFactor = 1 }) {
  const context = await browser.newContext({ viewport, colorScheme, deviceScaleFactor });
  const writes = [];
  const unknown = new Set();
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    const { pathname } = url;
    const isDev = url.hostname === "localhost" && url.port === "8080";
    if (allowFonts && /^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) return route.continue();
    if (isDev && pathname.startsWith("/mira")) return route.continue();
    if (!isDev) return route.abort();
    if (pathname.startsWith("/files/")) {
      const body = files.get(pathname.slice("/files/".length));
      return body ? route.fulfill({ body, contentType: "application/dicom" }) : route.abort();
    }
    if (!pathname.startsWith("/papi")) return route.abort();
    if (route.request().method() === "POST" && !pathname.endsWith("/filter")) {
      writes.push(pathname);
      return route.fulfill({ json: { ok: true } });
    }
    let m;
    if (pathname === "/papi/v1/other/testme") return route.fulfill({ json: { username: "synthetic" } });
    if ((m = pathname.match(/^\/papi\/v1\/iecs\/(\d+)\/info$/))) {
      const e = exams[m[1]];
      return route.fulfill({ json: { volumetric: e.volumetric, modality: e.modality, image_equivalence_class_id: Number(m[1]), file_count: e.frames.length, review_status: "Unreviewed", ...e.details } });
    }
    if ((m = pathname.match(/^\/papi\/v1\/(?:iecs\/(\d+)\/frames|masking\/(\d+)\/reviewfiles)$/))) {
      const e = exams[m[1] ?? m[2]];
      return route.fulfill({ json: { volumetric: e.volumetric, frames: e.frames } });
    }
    if ((m = pathname.match(/^\/papi\/v1\/masking\/(\d+)$/))) return route.fulfill({ json: { masking_status: "process-complete", masking_parameters: null } });
    if (pathname.endsWith("/other_iecs_in_for")) return route.fulfill({ json: [] });
    if (pathname === "/papi/v1/visualreviews/1/filter" || pathname === "/papi/v1/masking/visualreview/1/filter") return route.fulfill({ json: Object.keys(exams).map(Number) });
    if (pathname === "/papi/v1/visualreviews/1/values" || pathname === "/papi/v1/masking/visualreview/1/values") return route.fulfill({ json: { dicom_file_types: [] } });
    if ((m = pathname.match(/^\/papi\/v1\/nifti\/(\d+)$/))) {
      const n = niftis[m[1]];
      return route.fulfill({ json: { file_id: Number(m[1]), import_name: n.importName, import_path: n.importPath, posda_path: "/posda/storage/aa/bb/cc", download_path: `/papi/v1/files/${m[1]}/data`, is_zipped: true } });
    }
    if (pathname === "/papi/v1/nifti/visualreview/1") return route.fulfill({ json: Object.keys(niftis).map(Number) });
    if ((m = pathname.match(/^\/papi\/v1\/files\/(\d+)\/data\.gz$/))) return route.fulfill({ body: niftis[m[1]].body, contentType: "application/gzip" });
    unknown.add(pathname);
    return route.fulfill({ json: {} });
  });
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  page.on("pageerror", (e) => pageErrors.push(e.message.slice(0, 240)));
  page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text().slice(0, 200)); });
  return { context, page, pageErrors, consoleErrors, writes, unknown };
}

export function checker() {
  let failures = 0;
  return {
    check(name, ok, extra = "") {
      if (!ok) failures++;
      console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra !== "" ? `  [${extra}]` : ""}`);
    },
    get failures() { return failures; },
  };
}

// The chip's text, the cards and the marks. Values aren't read, just their shape.
export const phiState = (page) => page.evaluate(() => ({
  chip: document.querySelector(".phi-chip")?.textContent ?? null,
  chipTone: document.querySelector(".phi-chip")?.className ?? null,
  summary: document.querySelector(".phi-summary-title")?.textContent ?? null,
  ring: document.querySelector(".phi-ring-text")?.textContent ?? null,
  cards: [...document.querySelectorAll("#phi-panel .phi-card")].map((c) => ({
    title: c.querySelector(".phi-card-title")?.textContent,
    severity: c.querySelector(".phi-card-severity")?.textContent,
    detail: c.querySelector(".phi-card-detail")?.textContent,
    selected: c.classList.contains("is-selected"),
    decided: c.classList.contains("is-decided"),
    hasCrop: Boolean(c.querySelector("canvas.phi-crop:not(.is-empty)")),
  })),
  marks: [...document.querySelectorAll(".phi-mark")].filter((m) => m.style.display !== "none").map((m) => m.querySelector(".phi-mark-label")?.textContent),
  ticks: document.querySelectorAll(".phi-scrollbar-tick").length,
  thumbFlags: document.querySelectorAll(".slice-thumbnail.has-phi").length,
  flaggedRows: [...document.querySelectorAll(".detail-item.has-phi dt")].map((d) => d.textContent.replace(/gpp_maybe/, "")),
  hint: document.querySelector(".phi-action-hint")?.textContent?.replace(/gpp_maybe/, "") ?? null,
}));
