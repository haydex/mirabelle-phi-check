/**
 * Reads the text the detector found, to tell the everyday labels on an image
 * from text that could be PHI: a side marker, PORTABLE, a clock, a view count or
 * a rotation are put there by the scanner or the technologist, and name nobody.
 *
 * It runs here, on the curator's machine: the engine (tesseract.js) and its
 * English data are served with the app, and nothing is sent anywhere. What it
 * reads is only weighed, word by word, against the list below and then dropped:
 * it's never kept, logged or shown.
 */

import { createWorker, OEM, PSM } from "tesseract.js";

import { describeError } from "@/lib/describeError";

// Served with the app, so none of it comes from a CDN, the engine's default:
// webpack.config.js names them ocr/<name>, so the engine finds its English data
// beside them.
const WORKER_URL = new URL(
  "../../../node_modules/tesseract.js/dist/worker.min.js",
  import.meta.url,
).href;
const CORE_URL = new URL(
  "../../../node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js",
  import.meta.url,
).href;
const ENGLISH_URL = new URL(
  "../../../node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
  import.meta.url,
).href;
const LANGUAGE_DIRECTORY = ENGLISH_URL.slice(0, ENGLISH_URL.lastIndexOf("/"));

// Below this confidence (0-100) a reading proves nothing either way.
const MIN_CONFIDENCE = 60;
// Text is scaled to about this many pixels tall before it's read, and the crop
// reaches this many text heights past the box each way.
const READ_HEIGHT_PX = 40;
const MAX_SCALE = 4;
const MARGIN_HEIGHTS = 0.5;
// On the crop as read (dark text on white, 0-255), what's darker than this is
// the text's ink, and the words read must account for this share of it.
const INK_LEVEL = 96;
const MIN_INK_READ = 0.95;

// Words that name nobody: side and view markers, positioning, clock and time
// markers, technique, orientation letters and the captions viewers burn in.
const EVERYDAY_WORDS = new Set(
  `R L RT LT RIGHT LEFT AP PA LAT LATERAL OBL OBLIQUE PORTABLE PORT SUPINE PRONE
  ERECT UPRIGHT STANDING SITTING SEMI DECUB DECUBITUS LLD RLD XTABLE CROSS TABLE
  WEIGHT BEARING WB INSP EXP INSPIRATION EXPIRATION AM PM AND
  A P H F I S ANT POST ANTERIOR POSTERIOR SUP INF SUPERIOR INFERIOR HEAD FEET FOOT
  KV KVP MA MAS MS SEC MM CM M DEG DEGREE DEGREES ANGLE ROTATION ROT NB NO NUM
  NUMBER VIEW VIEWS SLICE SLICES THK THICKNESS FRAME FRAMES IMAGE IMAGES IMG IM SE
  SERIES SCOUT TOPOGRAM LOCALIZER MIP MPR VR AXIAL AX CORONAL COR SAGITTAL SAG
  ZOOM WL WW W C WINDOW LEVEL CT MR PET NM DX CR US XA RF
  CONTRAST PRE POST DELAY DELAYED ARTERIAL VENOUS PORTAL PHASE BONE LUNG SOFT TISSUE
  BRAIN ABD ABDOMEN PELVIS CHEST KNEE HAND WRIST ELBOW SHOULDER HIP ANKLE SPINE`.split(
    /\s+/,
  ),
);
// A number this short names nobody: a view count, a marker's number, a degree.
const SHORT_NUMBER = /^\d{1,3}(\.\d{1,2})?$/;
const CLOCK_SIGNS = /^[<>°:./\-+=()|]+$/;

let reader = null;
// Once the reader can't start (its files didn't load, say), it isn't tried again
// this session: every region would fail the same way. The text stays flagged.
let readerFailed = false;

function startReader() {
  if (!reader) {
    reader = createWorker("eng", OEM.LSTM_ONLY, {
      workerPath: WORKER_URL,
      corePath: CORE_URL,
      langPath: LANGUAGE_DIRECTORY,
      gzip: true,
      logger: () => {},
      errorHandler: (error) =>
        console.warn("[textReading] the reader failed:", describeError(error)),
    })
      .then(async (worker) => {
        await worker.setParameters({
          tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
        });
        return worker;
      })
      .catch((error) => {
        readerFailed = true;
        throw error;
      });
  }
  return reader;
}

// The box's pixels and a margin round them, as dark text on white, scaled so
// the text is about READ_HEIGHT_PX tall.
function cropForReading({ pixels, width, height, samplesPerPixel = 1 }, box) {
  const margin = Math.round(box.height * MARGIN_HEIGHTS);
  const x0 = Math.max(0, Math.floor(box.x - margin));
  const y0 = Math.max(0, Math.floor(box.y - margin));
  const x1 = Math.min(width, Math.ceil(box.x + box.width + margin));
  const y1 = Math.min(height, Math.ceil(box.y + box.height + margin));
  const cropWidth = x1 - x0;
  const cropHeight = y1 - y0;
  if (cropWidth < 2 || cropHeight < 2) return null;
  const gray = new Float32Array(cropWidth * cropHeight);
  let min = Infinity;
  let max = -Infinity;
  for (let y = 0; y < cropHeight; y += 1) {
    for (let x = 0; x < cropWidth; x += 1) {
      const at = ((y0 + y) * width + (x0 + x)) * samplesPerPixel;
      let value = 0;
      for (let s = 0; s < Math.min(samplesPerPixel, 3); s += 1) {
        value += pixels[at + s];
      }
      value /= Math.min(samplesPerPixel, 3);
      gray[y * cropWidth + x] = value;
      if (value < min) min = value;
      if (value > max) max = value;
    }
  }
  if (!(max > min)) return null;
  const inBox = (x, y) =>
    x0 + x >= box.x &&
    x0 + x < box.x + box.width &&
    y0 + y >= box.y &&
    y0 + y < box.y + box.height;
  const boxValues = [];
  let rimSum = 0;
  let rimCount = 0;
  for (let y = 0; y < cropHeight; y += 1) {
    for (let x = 0; x < cropWidth; x += 1) {
      const value = gray[y * cropWidth + x];
      if (inBox(x, y)) {
        boxValues.push(value);
      } else {
        rimSum += value;
        rimCount += 1;
      }
    }
  }
  if (boxValues.length === 0) return null;
  boxValues.sort((a, b) => a - b);
  const at = (share) =>
    boxValues[
      Math.min(boxValues.length - 1, Math.floor(share * boxValues.length))
    ];
  const median = at(0.5);
  const boxMean = boxValues.reduce((sum, v) => sum + v, 0) / boxValues.length;
  // Text brighter than what's round it (the usual), or darker on a light ground.
  const isBrightText = rimCount === 0 || boxMean > rimSum / rimCount;
  // The text's ink, whatever lies under it (air, the patient, both): past the
  // midpoint between the box's middle value and its strokes'.
  const cut = (median + at(isBrightText ? 0.97 : 0.03)) / 2;
  const isInkValue = (value) => (isBrightText ? value > cut : value < cut);
  const scale = Math.min(
    MAX_SCALE,
    Math.max(1, READ_HEIGHT_PX / Math.max(box.height, 1)),
  );
  const outWidth = Math.round(cropWidth * scale);
  const outHeight = Math.round(cropHeight * scale);
  const canvas = new OffscreenCanvas(outWidth, outHeight);
  const context = canvas.getContext("2d");
  const image = context.createImageData(outWidth, outHeight);
  for (let y = 0; y < outHeight; y += 1) {
    const sy = Math.min(cropHeight - 1, Math.floor(y / scale));
    for (let x = 0; x < outWidth; x += 1) {
      const sx = Math.min(cropWidth - 1, Math.floor(x / scale));
      // Black ink on white, which is what the reader reads best.
      const level = isInkValue(gray[sy * cropWidth + sx]) ? 0 : 255;
      const pixel = (y * outWidth + x) * 4;
      image.data[pixel] = level;
      image.data[pixel + 1] = level;
      image.data[pixel + 2] = level;
      image.data[pixel + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  // The text's ink, inside the box: what every word read has to account for.
  const margin2 = margin * scale;
  const ink = {
    width: outWidth,
    height: outHeight,
    isInk: (x, y) =>
      x >= margin2 &&
      y >= margin2 &&
      x < outWidth - margin2 &&
      y < outHeight - margin2 &&
      image.data[(y * outWidth + x) * 4] < INK_LEVEL,
  };
  return { canvas, ink };
}

const tokensOf = (word) =>
  word.text
    .toUpperCase()
    .split(/[^A-Z0-9.<>°:/\-+=()|]+/)
    .map((token) => token.replace(/^[.:]+|[.:]+$/g, ""))
    .filter(Boolean);

const isEverydayToken = (token) =>
  EVERYDAY_WORDS.has(token) ||
  SHORT_NUMBER.test(token) ||
  CLOCK_SIGNS.test(token);

// The share of the text's ink inside the boxes of the words read, so text the
// reader skipped can't pass unseen.
function inkReadShare(ink, words) {
  let total = 0;
  let read = 0;
  const pad = 2;
  for (let y = 0; y < ink.height; y += 1) {
    for (let x = 0; x < ink.width; x += 1) {
      if (!ink.isInk(x, y)) continue;
      total += 1;
      if (
        words.some(
          ({ bbox }) =>
            x >= bbox.x0 - pad &&
            x <= bbox.x1 + pad &&
            y >= bbox.y0 - pad &&
            y <= bbox.y1 + pad,
        )
      ) {
        read += 1;
      }
    }
  }
  return total === 0 ? 0 : read / total;
}

// "everyday" only when every word read is sure, every word is one of
// EVERYDAY_WORDS, a short number or clock signs, and the words account for
// nearly all the text's ink. Anything else could be PHI: "other". null when
// nothing could be read at all.
function verdictOf(words, ink) {
  const read = words.filter((word) => tokensOf(word).length > 0);
  if (read.length === 0) return null;
  const isSureEveryday = (word) =>
    word.confidence >= MIN_CONFIDENCE && tokensOf(word).every(isEverydayToken);
  if (!read.every(isSureEveryday)) return "other";
  return inkReadShare(ink, words) >= MIN_INK_READ ? "everyday" : "other";
}

/**
 * Read the text in one box of an image and say what kind it is.
 *
 * @param {object} picture the image's pixels, as the detector had them
 * @param {ArrayLike<number>} picture.pixels
 * @param {number} picture.width
 * @param {number} picture.height
 * @param {number} [picture.samplesPerPixel]
 * @param {{x: number, y: number, width: number, height: number}} box
 * @returns {Promise<"everyday" | "other" | null>} null when it couldn't be read
 */
export async function readTextKind(picture, box) {
  if (readerFailed) return null;
  const crop = cropForReading(picture, box);
  if (!crop) return null;
  const worker = await startReader();
  const { data } = await worker.recognize(crop.canvas, {}, { blocks: true });
  const words = (data.blocks ?? []).flatMap((block) =>
    (block.paragraphs ?? []).flatMap((paragraph) =>
      (paragraph.lines ?? []).flatMap((line) => line.words ?? []),
    ),
  );
  return verdictOf(words, crop.ink);
}
