/**
 * How much memory the whole app uses in its tab, not only the cached exams.
 *
 * Chrome and Edge measure it for a cross-origin isolated page, which Mirabelle
 * is (its COOP and COEP headers): performance.measureUserAgentSpecificMemory()
 * counts the page's JavaScript memory with its ArrayBuffers, the DOM, canvases,
 * and the workers (the text detector, the text reader). Measured in headless
 * Chrome: a 300 MB ArrayBuffer read as 300 MB, 200 MB held in a worker as
 * 200 MB, a 4000 × 4000 canvas as 61 MB. A reading takes 5 to 13 seconds,
 * since the browser waits for its next garbage collection.
 *
 * What it can't see: WebAssembly memory (200 MB of it in a worker raised the
 * tab's footprint by 200 MB and the reading by 1 MB), textures on the graphics
 * card, and the browser's own share of the tab. The textures are counted with
 * the exams (lib/examMemory). The rest is estimated (browserShareBytes below):
 * no page can read it.
 *
 * The exam pixels and files are in the reading too, as ArrayBuffers. What the
 * app holds besides its exams is the reading less those, taken at the moment of
 * the reading, and it's added to what the exams hold now, so nothing is counted
 * twice while exams come and go between readings.
 *
 * Other browsers have no such measure: there the whole app isn't counted.
 */

import { describeError } from "@/lib/describeError";
import { examMemoryInUse } from "@/lib/examMemory";
import { appPath, getPageHeader } from "@/lib/pageHeader";
import { getSavingOptions, subscribeSavingOptions } from "@/lib/savingOptions";

// The wait after one reading before the next starts.
const READING_GAP_MS = 10_000;

const ONE_MB = 1024 ** 2;
// What Chrome holds for the tab beyond the reading: its own allocations (fonts,
// graphics, image decoding), the shared memory that carries images to the
// graphics card, WebGL's buffers, the compositor's tiles, the WebAssembly
// memory of the text reader and the image decoders, and memory it has freed
// but keeps. From Chrome's own memory dumps of the tab (memory-infra) and its
// footprint, against the reading, on invented exams in headless Chrome on a
// Mac, moving between pages in the app as a curator does: 83 MB more on the
// home page at first, then 299 to 374 MB once exam images had been shown,
// whether an exam was still on screen or not. A computer with a graphics card
// of its own may differ.
const BROWSER_SHARE = Object.freeze({
  atStart: 70 * ONE_MB,
  onceImagesShown: 340 * ONE_MB,
});

const listeners = new Set();
// The latest reading: what the app held besides its exams, and when.
let reading = null;
// Whether a page has shown exam images in this tab: the browser keeps what it
// took for them, through a reload too, so it's kept for the tab.
const IMAGES_SHOWN_KEY = "mirabelle.memory.imagesShown";
let hasShownImages = readImagesShown();
let isMeasuring = false;
let timer = null;
let isStopped = true;

/** Whether this browser can measure the whole app. */
export function canMeasureAppMemory() {
  return (
    window.crossOriginIsolated === true &&
    typeof performance.measureUserAgentSpecificMemory === "function"
  );
}

// The exam memory that sits in the page's JavaScript memory, and so in a
// reading. Graphics textures aren't.
function examBytesInPage() {
  const { pixels, files } = examMemoryInUse();
  return pixels + files;
}

// What the app held besides its exams, from a reading of `bytes`. A reading is
// of one moment between its start and its end, and an exam can load or go in
// between: the exams' part of it lies somewhere between what they held at the
// two, so the app's part is only known as a range. Out of that range the one
// nearest the last reading is taken, as the app's own part moves little from
// one reading to the next. The first reading has no other to go by and takes
// the most it can be.
//
// It used to be the most it can be every time. While an exam downloaded, what
// had arrived during the reading could then be counted twice, as the app's
// and as the exam's, until the next reading: enough to put the exams past the
// limit and free the exam the curator had just left.
function appBytesOf(bytes, examBytesBefore, examBytesAfter) {
  const least = Math.max(bytes - Math.max(examBytesBefore, examBytesAfter), 0);
  const most = Math.max(bytes - Math.min(examBytesBefore, examBytesAfter), 0);
  if (!reading) return most;
  return Math.min(Math.max(reading.appBytes, least), most);
}

async function measureOnce() {
  isMeasuring = true;
  try {
    const examBytesBefore = examBytesInPage();
    const { bytes } = await performance.measureUserAgentSpecificMemory();
    reading = Object.freeze({
      appBytes: appBytesOf(bytes, examBytesBefore, examBytesInPage()),
      at: Date.now(),
    });
    listeners.forEach((listener) => listener());
  } catch (error) {
    // A reading can be refused, say while the page is being torn down. The
    // last one stands, and the next try comes as usual.
    console.warn(
      "[appMemory] couldn't measure the app's memory:",
      describeError(error),
    );
  } finally {
    isMeasuring = false;
  }
}

function measureAgainLater() {
  if (isStopped) return;
  timer = setTimeout(async () => {
    timer = null;
    await measureOnce();
    measureAgainLater();
  }, READING_GAP_MS);
}

/**
 * Start measuring, again and again, while the whole app is counted. Does
 * nothing where the browser can't measure it.
 */
export function startMeasuringAppMemory() {
  if (!isStopped || !canMeasureAppMemory()) return;
  isStopped = false;
  if (isMeasuring) return;
  measureOnce().then(measureAgainLater);
}

/** Stop measuring. The last reading is kept. */
export function stopMeasuringAppMemory() {
  isStopped = true;
  clearTimeout(timer);
  timer = null;
}

/**
 * What the app holds besides its exams, from the latest reading.
 *
 * @returns {{ appBytes: number, at: number } | null} null before the first
 *   reading, or where the browser can't measure
 */
export function getAppMemoryReading() {
  return reading;
}

/** Subscribe to new readings; returns an unsubscribe. */
export function subscribeAppMemory(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Whether the whole app is counted against the memory limit: the curator's
 * switch is on and the browser can measure it.
 */
export function isWholeAppCounted() {
  return getSavingOptions().countWholeApp && canMeasureAppMemory();
}

function readImagesShown() {
  try {
    return sessionStorage.getItem(IMAGES_SHOWN_KEY) === "true";
  } catch (error) {
    console.warn("[appMemory] couldn't read the tab's state:", error?.name);
    return false;
  }
}

function rememberImagesShown() {
  hasShownImages = true;
  try {
    sessionStorage.setItem(IMAGES_SHOWN_KEY, "true");
  } catch (error) {
    // Still remembered until the page reloads.
    console.warn("[appMemory] couldn't save the tab's state:", error?.name);
  }
}

/**
 * The browser's own share of the tab, which no page can measure: an estimate,
 * from what it was in Chrome's own memory dumps (BROWSER_SHARE).
 *
 * @returns {number} bytes
 */
export function browserShareBytes() {
  if (!hasShownImages && getPageHeader(appPath()).showsImages) {
    rememberImagesShown();
  }
  return hasShownImages ? BROWSER_SHARE.onceImagesShown : BROWSER_SHARE.atStart;
}

/**
 * What the app holds besides its exams, as counted against the limit: the
 * latest reading's and the browser's share, or 0 when the whole app isn't
 * counted.
 */
export function appBytesCounted() {
  if (!isWholeAppCounted()) return 0;
  return (reading?.appBytes ?? 0) + browserShareBytes();
}

// Measure only while the whole app is counted.
function followSwitch() {
  if (isWholeAppCounted()) startMeasuringAppMemory();
  else stopMeasuringAppMemory();
}

subscribeSavingOptions(followSwitch);
followSwitch();
