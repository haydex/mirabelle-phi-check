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
// A crop counts as writing once the reader is sure of a word this long. On real
// scans it almost never is about what only looks like text, such as a scanner
// table: a single sure character turns up there, two in a word hardly ever.
const MIN_SURE_WORD_CHARACTERS = 2;
// A box read more than one way gets more tries at a chance word, so it takes a
// longer one.
const MIN_SURE_CHARACTERS_OF_SEVERAL_WAYS = 3;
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

// A crop's value between its pixels. Enlarged smoothly, coarse letters keep
// their strokes' shape, where blocks of pixels break them up for the reader.
function enlargedValue(gray, width, height, x, y) {
  const fromX = Math.min(Math.max(x, 0), width - 1.0001);
  const fromY = Math.min(Math.max(y, 0), height - 1.0001);
  const column = Math.floor(fromX);
  const row = Math.floor(fromY);
  const toRight = fromX - column;
  const toBelow = fromY - row;
  const at = row * width + column;
  const upper = gray[at] * (1 - toRight) + gray[at + 1] * toRight;
  const lower =
    gray[at + width] * (1 - toRight) + gray[at + width + 1] * toRight;
  return upper * (1 - toBelow) + lower * toBelow;
}

// How tall the box's letters stand. In a line running down the image they lie on
// their sides, so it's the box's width.
const letterHeightOf = (box) => (box.isVertical ? box.width : box.height);

// The box's pixels and a margin round them, as dark text on white, scaled so
// the text is about READ_HEIGHT_PX tall: one level a pixel, 0 for ink.
function cropForReading({ pixels, width, height, samplesPerPixel = 1 }, box) {
  const margin = Math.round(letterHeightOf(box) * MARGIN_HEIGHTS);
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
    Math.max(1, READ_HEIGHT_PX / Math.max(letterHeightOf(box), 1)),
  );
  const outWidth = Math.round(cropWidth * scale);
  const outHeight = Math.round(cropHeight * scale);
  const levels = new Uint8Array(outWidth * outHeight);
  for (let y = 0; y < outHeight; y += 1) {
    const sourceY = (y + 0.5) / scale - 0.5;
    for (let x = 0; x < outWidth; x += 1) {
      const sourceX = (x + 0.5) / scale - 0.5;
      const value = enlargedValue(
        gray,
        cropWidth,
        cropHeight,
        sourceX,
        sourceY,
      );
      // Black ink on white, which is what the reader reads best.
      levels[y * outWidth + x] = isInkValue(value) ? 0 : 255;
    }
  }
  return { levels, width: outWidth, height: outHeight, margin: margin * scale };
}

// A crop turned a quarter, to stand up letters that lie on their sides.
function turnedQuarter({ levels, width, height, margin }, isClockwise) {
  const turned = new Uint8Array(levels.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const toX = isClockwise ? height - 1 - y : y;
      const toY = isClockwise ? x : width - 1 - x;
      turned[toY * height + toX] = levels[y * width + x];
    }
  }
  return { levels: turned, width: height, height: width, margin };
}

// The ways a box's text could be facing, likeliest first, each a crop that's only
// made if the one before read as nothing: as it lies, and reading downwards and
// upwards for a line running down the image or a box taller than it's wide. The
// detector's word on which way a line runs isn't sure enough to skip the others.
function waysToRead(picture, box) {
  const level = () => cropForReading(picture, { ...box, isVertical: false });
  const sideways = (isClockwise) => () => {
    const crop = cropForReading(picture, { ...box, isVertical: true });
    return crop && turnedQuarter(crop, isClockwise);
  };
  if (box.isVertical) return [sideways(false), sideways(true), level];
  return box.height > box.width
    ? [level, sideways(false), sideways(true)]
    : [level];
}

function canvasOf({ levels, width, height }) {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d");
  const image = context.createImageData(width, height);
  for (let i = 0; i < levels.length; i += 1) {
    image.data[i * 4] = levels[i];
    image.data[i * 4 + 1] = levels[i];
    image.data[i * 4 + 2] = levels[i];
    image.data[i * 4 + 3] = 255;
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

// The text's ink, inside the box: what every word read has to account for.
function inkOf({ levels, width, height, margin }) {
  return {
    width,
    height,
    isInk: (x, y) =>
      x >= margin &&
      y >= margin &&
      x < width - margin &&
      y < height - margin &&
      levels[y * width + x] < INK_LEVEL,
  };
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

// Rings and plain strokes: what the reader makes of buttons, rivets and the
// seams beside them.
const PLAIN_SHAPES_ONLY = /^[OoQD08BIl1i]+$/;

// The most letters and digits in any one word the reader is sure of. Where
// plain shapes don't count, a word made only of rings and strokes is no word.
function longestSureWord(read, plainShapesCount = true) {
  const lengths = read
    .filter((word) => word.confidence >= MIN_CONFIDENCE)
    .map((word) => word.text.replace(/[^A-Za-z0-9]/g, ""))
    .filter((letters) => plainShapesCount || !PLAIN_SHAPES_ONLY.test(letters))
    .map((letters) => letters.length);
  return Math.max(0, ...lengths);
}

// "everyday" only when every word read is sure, every word is one of
// EVERYDAY_WORDS, a short number or clock signs, and the words account for
// nearly all the text's ink. "unreadable" when no word of `minSureCharacters` or
// more could be made out with any confidence, so it may not be writing at all.
// Anything else could be PHI: "other".
function verdictOf(
  words,
  ink,
  { minSureCharacters, minEverydayCharacters, plainShapesCount },
) {
  const read = words.filter((word) => tokensOf(word).length > 0);
  const isSureEveryday = (word) =>
    word.confidence >= MIN_CONFIDENCE && tokensOf(word).every(isEverydayToken);
  if (
    read.length > 0 &&
    read.every(isSureEveryday) &&
    longestSureWord(read) >= minEverydayCharacters &&
    inkReadShare(ink, words) >= MIN_INK_READ
  ) {
    return "everyday";
  }
  return longestSureWord(read, plainShapesCount) >= minSureCharacters
    ? "other"
    : "unreadable";
}

async function wordsOfCrop(worker, crop) {
  const canvas = canvasOf(crop);
  const { data } = await worker.recognize(canvas, {}, { blocks: true });
  return (data.blocks ?? []).flatMap((block) =>
    (block.paragraphs ?? []).flatMap((paragraph) =>
      (paragraph.lines ?? []).flatMap((line) => line.words ?? []),
    ),
  );
}

async function verdictOfCrop(worker, crop, wordRule) {
  const words = await wordsOfCrop(worker, crop);
  return verdictOf(words, inkOf(crop), wordRule);
}

/**
 * How near the reader came to reading a box, as counts only, for tuning the check
 * on an exam nobody may see (phiNumbers.js). Every way of reading it is tried.
 *
 * @param {object} picture as for readTextKind
 * @param {object} box as for readTextKind
 * @returns {Promise<{waysRead: number, wordCount: number, longestSureWord: number,
 *   topConfidence: number} | null>} the most over the ways read, or null when the
 *   reader couldn't be run
 */
export async function readTextFacts(picture, box) {
  if (readerFailed) return null;
  const facts = {
    waysRead: 0,
    wordCount: 0,
    longestSureWord: 0,
    topConfidence: 0,
  };
  for (const makeCrop of waysToRead(picture, box)) {
    const crop = makeCrop();
    if (!crop) continue;
    const worker = await startReader();
    const words = await wordsOfCrop(worker, crop);
    const read = words.filter((word) => tokensOf(word).length > 0);
    const confidences = read.map((word) => word.confidence);
    facts.waysRead += 1;
    facts.wordCount = Math.max(facts.wordCount, read.length);
    facts.longestSureWord = Math.max(
      facts.longestSureWord,
      longestSureWord(read),
    );
    facts.topConfidence = Math.max(facts.topConfidence, ...confidences);
  }
  return facts;
}

/**
 * Read the text in one box of an image and say what kind it is.
 *
 * @param {object} picture the image's pixels, as the detector had them
 * @param {ArrayLike<number>} picture.pixels
 * @param {number} picture.width
 * @param {number} picture.height
 * @param {number} [picture.samplesPerPixel]
 * @param {{x: number, y: number, width: number, height: number,
 *   isVertical?: boolean}} box `isVertical` for a line running down the image.
 *   That, or a box taller than it's wide, is also read turned a quarter each way
 * @param {{minSureCharacters?: number, minSureSeveralWays?: number,
 *   minEverydayCharacters?: number, plainShapesCount?: boolean}} [options]
 *   how long a word the reader has to be sure of before the box counts as
 *   writing: 2 unless given, and for a box read more than one way 3 at least,
 *   or `minSureSeveralWays`.
 *   With `plainShapesCount` false, a word made only of rings and strokes (O, 0,
 *   8, I, l, 1 and the like) doesn't count: buttons and seams read as those.
 *   `minEverydayCharacters` is how long a word a marker or caption has to have
 *   before it counts as one: 0 unless given, so a lone "R" is a side marker
 * @returns {Promise<"everyday" | "other" | "unreadable" | null>} null when the
 *   reader couldn't be run on it
 */
export async function readTextKind(
  picture,
  box,
  {
    minSureCharacters = MIN_SURE_WORD_CHARACTERS,
    minSureSeveralWays = MIN_SURE_CHARACTERS_OF_SEVERAL_WAYS,
    minEverydayCharacters = 0,
    plainShapesCount = true,
  } = {},
) {
  if (readerFailed) return null;
  const ways = waysToRead(picture, box);
  const wordRule = {
    minSureCharacters:
      ways.length > 1
        ? Math.max(minSureCharacters, minSureSeveralWays)
        : minSureCharacters,
    minEverydayCharacters,
    plainShapesCount,
  };
  let verdict = null;
  for (const makeCrop of ways) {
    const crop = makeCrop();
    if (!crop) continue;
    const worker = await startReader();
    verdict = await verdictOfCrop(worker, crop, wordRule);
    if (verdict !== "unreadable") break;
  }
  return verdict;
}
