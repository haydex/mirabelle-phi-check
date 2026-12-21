/**
 * A small copy of an exam for the Explorer's preview: up to PREVIEW_SLICES of
 * its slices, evenly spaced, each shrunk to PREVIEW_SIDE voxels across. It
 * is enough to turn the exam around in 3D and leaf through it, and costs a
 * fraction of opening it in the viewer.
 *
 * The copy fills in as slices arrive: `onProgress` is called after each one,
 * with the same volume object. Until a slice has arrived, the nearest one
 * that has stands in for it (see filledSliceFor).
 *
 * None of it is stored: the voxels and pictures live in memory only, like
 * the viewer's. The last copies made are kept there (KEPT_BYTES), so coming
 * back to an exam shows it at once, and a copy left half made carries on
 * from where it stopped.
 *
 * A DICOM slice is read by the viewer chosen in Settings > Viewing: the
 * Native renderer's own reader, which keeps nothing, or Cornerstone's loader.
 */
import {
  cornerstone,
  dicomImageLoader,
  needCornerstone,
} from "@/engine/cornerstoneLink";
import { UnreadableDicomError } from "@/engine/dicom/dicomFile";
import { metadataOf } from "@/engine/dicom/dicomMetadata";
import { parseImageId } from "@/engine/dicom/imageId";
import { readNativeImage } from "@/engine/dicom/imageLoader";
import { usesNativeEngine } from "@/features/settings/settingsStore";

import { describeError } from "@/lib/describeError";
import { allowPreviewDownloads, isExamFile } from "@/lib/examDownloads";
import { fileImageIds, getFrameList, getRowInfo } from "@/lib/iecExplorerData";
import { messages } from "@/lib/messages";
import { NiftiThumbnailError, streamNiftiSlices } from "@/lib/niftiThumbnail";

// Cornerstone's own, reached through engine/cornerstoneLink: stand-ins until
// it is loaded. Only used with Cornerstone as the viewer.
const { wadouri } = dicomImageLoader;

export const PREVIEW_SLICES = 72;
export const PREVIEW_SIDE = 144;
/**
 * How much of an exam a copy keeps: the quick copy that comes up in
 * seconds, with a picture of each slice to leaf through; and the sharper
 * one a DICOM volume's flat views and 3D take once it has loaded behind it
 * (about 40 MB at most, where the quick one is under 6 MB).
 */
export const QUICK = Object.freeze({
  name: "quick",
  slices: PREVIEW_SLICES,
  side: PREVIEW_SIDE,
  pictures: true,
});
export const SHARP = Object.freeze({
  name: "sharp",
  slices: 160,
  side: 256,
  pictures: false,
});
// A card's copy, turning under the pointer: small, so it shows in a moment.
export const CARD = Object.freeze({
  name: "card",
  slices: 48,
  side: 112,
  pictures: false,
});
// The slices' own pictures, for leafing through them.
const PICTURE_SIDE = 384;
const PICTURE_QUALITY = 0.82;
// DICOM slices asked for at a time: thumbnails keep the rest of the
// download queue's slots (lib/examDownloads).
const SLICES_AT_ONCE = 4;

// A CT's values are Hounsfield units, the same in every exam, so its preview
// can name them: air at one end, dense bone at the other.
const CT_RANGE = [-1024, 2048];
// For everything else, the values shown from dark to bright are the copy's
// own spread, clipped at both ends.
const LOW_SHARE = 0.01;
const HIGH_SHARE = 0.999;
const HISTOGRAM_BINS = 512;

/** A preview that can't be made, with a reason safe to show. */
export class PreviewError extends Error {
  constructor(message) {
    super(message);
    this.name = "PreviewError";
  }
}

const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const subtract = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const lengthOf = (vector) => Math.hypot(...vector);
const unit = (vector) => {
  const length = lengthOf(vector) || 1;
  return vector.map((value) => value / length);
};

/**
 * Sets `object[key]` to `value`, read and written as usual but left out when
 * the object's keys are listed. React's development build lists each changed
 * prop for its Performance panel, typed arrays value by value: a copy's
 * millions of values held the page up for seconds whenever the preview
 * changed copies.
 */
export function setUnlisted(object, key, value) {
  Object.defineProperty(object, key, {
    value,
    writable: true,
    enumerable: false,
    configurable: true,
  });
  return object;
}

function emptyVolume({ size, totalFrames, modality }) {
  const [width, height, depth] = size;
  const volume = {
    size,
    // 1 once the slice has arrived.
    filled: new Uint8Array(depth),
    // Each slice's number in the exam.
    frameNumbers: new Array(depth).fill(null),
    totalFrames,
    modality: modality ?? null,
    // The patient direction (LPS: +x left, +y posterior, +z superior) each
    // voxel axis runs in, and a voxel's size along it in millimetres.
    axes: [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
    spacing: [1, 1, 1],
    // Whether the slices are known to stack into a solid: what 3D needs.
    isSolid: false,
    range: [0, 1],
    // The values the flat views show from black to white, when the files
    // name them; else they show `range`.
    window: null,
    // The whole exam's grid, for DICOM (see sourceGeometry), and its frames'
    // imageIds in the order it lists them.
    source: null,
    frameIds: null,
    arrived: 0,
    done: false,
  };
  // The values, and each slice's own picture (a data URL).
  setUnlisted(volume, "values", new Float32Array(width * height * depth));
  setUnlisted(volume, "pictures", new Array(depth).fill(null));
  return volume;
}

/**
 * The slice to show in place of `index`: itself if it has arrived, else the
 * nearest that has, or -1 while none has.
 *
 * @param {Uint8Array} filled
 * @param {number} index
 */
export function filledSliceFor(filled, index) {
  for (let step = 0; step < filled.length; step += 1) {
    if (filled[index - step]) return index - step;
    if (filled[index + step]) return index + step;
  }
  return -1;
}

// ————— Shrinking a slice —————

// The size a slice shrinks to: `side` along its longer side.
function shrunkSize(columns, rows, side = PREVIEW_SIDE) {
  const scale = Math.max(1, Math.max(columns, rows) / side);
  return [
    Math.max(1, Math.round(columns / scale)),
    Math.max(1, Math.round(rows / scale)),
  ];
}

/**
 * Average a slice's values down to `width` × `height`, into `target` at
 * `offset`. `valueAt(index)` reads the slice's value at a pixel.
 */
function shrinkInto(target, offset, { columns, rows, valueAt }, width, height) {
  const stepX = columns / width;
  const stepY = rows / height;
  for (let y = 0; y < height; y += 1) {
    const top = Math.floor(y * stepY);
    const bottom = Math.max(top + 1, Math.floor((y + 1) * stepY));
    for (let x = 0; x < width; x += 1) {
      const left = Math.floor(x * stepX);
      const right = Math.max(left + 1, Math.floor((x + 1) * stepX));
      let sum = 0;
      for (let row = top; row < bottom; row += 1) {
        for (let column = left; column < right; column += 1) {
          sum += valueAt(row * columns + column);
        }
      }
      target[offset + y * width + x] = sum / ((bottom - top) * (right - left));
    }
  }
}

// ————— The values shown —————

/** The copy's own spread, clipped, over the slices that have arrived. */
function spreadOf(volume) {
  const [width, height] = volume.size;
  const sliceLength = width * height;
  let min = Infinity;
  let max = -Infinity;
  const eachValue = (visit) => {
    volume.filled.forEach((arrived, slice) => {
      if (!arrived) return;
      const end = (slice + 1) * sliceLength;
      for (let index = slice * sliceLength; index < end; index += 1) {
        const value = volume.values[index];
        if (Number.isFinite(value)) visit(value);
      }
    });
  };
  eachValue((value) => {
    if (value < min) min = value;
    if (value > max) max = value;
  });
  if (!(max > min)) return [min, min + 1];
  const bins = new Uint32Array(HISTOGRAM_BINS);
  const perBin = (HISTOGRAM_BINS - 1) / (max - min);
  let count = 0;
  eachValue((value) => {
    bins[Math.round((value - min) * perBin)] += 1;
    count += 1;
  });
  const valueAtShare = (share) => {
    let seen = 0;
    for (let bin = 0; bin < bins.length; bin += 1) {
      seen += bins[bin];
      if (seen >= share * count) return min + bin / perBin;
    }
    return max;
  };
  const low = valueAtShare(LOW_SHARE);
  const high = valueAtShare(HIGH_SHARE);
  return high > low ? [low, high] : [min, max];
}

// Measuring the spread reads every voxel that has arrived, so it's done as
// the count of slices doubles (1, 2, 4, 8…) and once more at the end, not
// for every slice.
function updateRange(volume, { final = false } = {}) {
  if (volume.modality === "CT") {
    volume.range = CT_RANGE;
    return;
  }
  const doubled = (volume.arrived & (volume.arrived - 1)) === 0;
  if (final || doubled) volume.range = spreadOf(volume);
}

// ————— The order slices are asked for —————

/**
 * 0…count-1 with the middle first, then the middles of the halves, and so
 * on: the whole exam shows roughly at once and sharpens as more arrive.
 */
function middleOutOrder(count) {
  const order = [];
  const spans = [[0, count - 1]];
  while (spans.length > 0) {
    const [first, last] = spans.shift();
    if (first > last) continue;
    const middle = Math.floor((first + last) / 2);
    order.push(middle);
    spans.push([first, middle - 1], [middle + 1, last]);
  }
  return order;
}

/** `count` positions spread evenly over 0…total-1, the ends included. */
function spreadOver(total, count) {
  if (count <= 1) return [Math.floor((total - 1) / 2)];
  return Array.from({ length: count }, (_, index) =>
    Math.round((index * (total - 1)) / (count - 1)),
  );
}

// ————— DICOM —————

function pictureCanvas() {
  const canvas = document.createElement("canvas");
  canvas.width = PICTURE_SIDE;
  canvas.height = PICTURE_SIDE;
  return canvas;
}

const firstNumber = (value) => {
  const number = Array.isArray(value) ? value[0] : value;
  return Number.isFinite(number) ? number : null;
};

// The values a slice's picture shows from black to white: the file's own
// window if it names one, else the slice's spread.
function pictureWindow(image, valueAt, count) {
  const center = firstNumber(image.windowCenter);
  const width = firstNumber(image.windowWidth);
  if (center !== null && width !== null && width > 1) {
    return [center - width / 2, center + width / 2];
  }
  let min = Infinity;
  let max = -Infinity;
  for (let index = 0; index < count; index += 1) {
    const value = valueAt(index);
    if (value < min) min = value;
    if (value > max) max = value;
  }
  return max > min ? [min, max] : [min, min + 1];
}

// A CT whose files name no window is shown at soft tissue.
const CT_SOFT_TISSUE = [-160, 240];

/**
 * The window a DICOM exam's flat views show, in the copy's values (where
 * brighter is always denser), or null to show the copy's own spread.
 */
function viewWindowOf(image, modality) {
  const center = firstNumber(image.windowCenter);
  const width = firstNumber(image.windowWidth);
  if (center === null || width === null || width <= 1) {
    return modality === "CT" ? CT_SOFT_TISSUE : null;
  }
  const [low, high] = [center - width / 2, center + width / 2];
  return image.invert ? [-high, -low] : [low, high];
}

/**
 * A reader for a decoded DICOM image. `storedAt(pixel)` is the value in the
 * file's own units (Hounsfield for CT); `valueAt(pixel)` is the same with
 * brighter always meaning denser, which is what the 3D copy is made of.
 * Colour images are read as their brightness.
 */
function imageReader(image) {
  const pixels = image.getPixelData();
  const { rows, columns } = image;
  const channels = Math.round(pixels.length / (rows * columns));
  const size = { rows, columns, channels, pixels };
  if (channels >= 3) {
    const brightnessAt = (index) =>
      0.299 * pixels[index * channels] +
      0.587 * pixels[index * channels + 1] +
      0.114 * pixels[index * channels + 2];
    return { ...size, storedAt: brightnessAt, valueAt: brightnessAt };
  }
  // A loader that has already rescaled the pixels says so.
  const scaled = image.preScale?.scaled === true;
  const slope = scaled ? 1 : (image.slope ?? 1);
  const intercept = scaled ? 0 : (image.intercept ?? 0);
  const storedAt = (index) => pixels[index] * slope + intercept;
  return {
    ...size,
    storedAt,
    // MONOCHROME1 stores dense as dark.
    valueAt: image.invert ? (index) => -storedAt(index) : storedAt,
  };
}

function paintColour(full, { pixels, channels }, count) {
  for (let index = 0; index < count; index += 1) {
    full.data[index * 4] = pixels[index * channels];
    full.data[index * 4 + 1] = pixels[index * channels + 1];
    full.data[index * 4 + 2] = pixels[index * channels + 2];
    full.data[index * 4 + 3] = 255;
  }
}

function paintGray(full, image, { storedAt }, count) {
  const [low, high] = pictureWindow(image, storedAt, count);
  const perLevel = 255 / (high - low);
  for (let index = 0; index < count; index += 1) {
    const shown = Math.min(
      255,
      Math.max(0, (storedAt(index) - low) * perLevel),
    );
    full.data.fill(
      image.invert ? 255 - shown : shown,
      index * 4,
      index * 4 + 3,
    );
    full.data[index * 4 + 3] = 255;
  }
}

// Draws a DICOM slice at its own size, then fits it to the picture.
function drawDicomPicture(image, reader) {
  const { rows, columns } = reader;
  const count = rows * columns;
  const full = new ImageData(columns, rows);
  if (reader.channels >= 3) paintColour(full, reader, count);
  else paintGray(full, image, reader, count);
  const source = document.createElement("canvas");
  source.width = columns;
  source.height = rows;
  source.getContext("2d").putImageData(full, 0, 0);

  const rowSpacing = image.rowPixelSpacing || 1;
  const columnSpacing = image.columnPixelSpacing || 1;
  const widthMm = columns * columnSpacing;
  const heightMm = rows * rowSpacing;
  const canvas = pictureCanvas();
  const scale = Math.min(canvas.width / widthMm, canvas.height / heightMm);
  const context = canvas.getContext("2d");
  context.fillStyle = "#000";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = "high";
  context.drawImage(
    source,
    (canvas.width - widthMm * scale) / 2,
    (canvas.height - heightMm * scale) / 2,
    widthMm * scale,
    heightMm * scale,
  );
  return canvas.toDataURL("image/jpeg", PICTURE_QUALITY);
}

// Where a slice lies and how its rows and columns run, or null if the file
// doesn't say (a photograph, a screen capture). `plane` is the slice's
// "imagePlaneModule".
function planeOf(plane) {
  const position = plane?.imagePositionPatient;
  const { rowCosines, columnCosines } = plane ?? {};
  const known = [position, rowCosines, columnCosines].every(
    (vector) => vector?.length === 3 && vector.every(Number.isFinite),
  );
  if (!known) return null;
  return {
    position: [...position],
    rowCosines: [...rowCosines],
    columnCosines: [...columnCosines],
    columnSpacing: plane.columnPixelSpacing || 1,
    rowSpacing: plane.rowPixelSpacing || 1,
  };
}

// The copy's geometry, from the first and last slices that have arrived.
function setDicomGeometry(volume, planes, sources) {
  const known = planes
    .map((plane, slice) => ({ plane, slice }))
    .filter(({ plane }) => plane);
  if (known.length === 0) return;
  const { plane: first, slice: firstSlice } = known[0];
  const { plane: last, slice: lastSlice } = known[known.length - 1];
  const [width, height] = volume.size;
  const normal = unit(cross(first.rowCosines, first.columnCosines));
  const between = subtract(last.position, first.position);
  const distance = dot(between, normal);
  const sliceGap =
    lastSlice > firstSlice ? Math.abs(distance) / (lastSlice - firstSlice) : 0;
  volume.axes = [
    unit(first.rowCosines),
    unit(first.columnCosines),
    distance < 0 ? normal.map((value) => -value) : normal,
  ];
  volume.spacing = [
    (first.columnSpacing * sources.columns) / width,
    (first.rowSpacing * sources.rows) / height,
    sliceGap || first.columnSpacing,
  ];
  // Slices that stack along their normal, a real distance apart.
  volume.isSolid = known.length > 1 && sliceGap > 0;
  volume.source = sourceGeometry(volume, first, firstSlice, lastSlice, {
    normal,
    distance,
    sources,
  });
}

/**
 * The whole exam's grid, which the copy is a reduced sample of: what a box
 * stored for the exam (a mask) is measured on. Frames are counted in the
 * order the exam lists them; `step` is the signed distance from one to the
 * next along `normal`, and `firstPosition` where the list's first one lies.
 * Null until two slices a distance apart have arrived.
 */
function sourceGeometry(volume, first, firstSlice, lastSlice, facts) {
  const { normal, distance, sources } = facts;
  const firstFrame = volume.frameNumbers[firstSlice] - 1;
  const frameSpan = volume.frameNumbers[lastSlice] - 1 - firstFrame;
  if (!(frameSpan > 0) || distance === 0) return null;
  const step = distance / frameSpan;
  return {
    columns: sources.columns,
    rows: sources.rows,
    frames: volume.totalFrames,
    columnSpacing: first.columnSpacing,
    rowSpacing: first.rowSpacing,
    rowCosines: unit(first.rowCosines),
    columnCosines: unit(first.columnCosines),
    normal,
    step,
    firstPosition: first.position.map(
      (value, axis) => value - normal[axis] * step * firstFrame,
    ),
  };
}

// A slice by the Native renderer's own reader: read for this look and not
// kept, so there is nothing to let go afterwards.
async function loadSliceNatively(imageId, signal) {
  const { image, dataSet } = await readNativeImage(imageId, { signal });
  // A frame of a file of many is placed by its own frame's facts.
  const { frame } = parseImageId(imageId);
  return {
    image,
    factsOf: (type) => metadataOf(type, dataSet, frame),
    release: () => {},
  };
}

async function loadSliceWithCornerstone(imageId) {
  await needCornerstone(messages.engine.neededFor.chosenEngine);
  const { url } = wadouri.parseImageId(imageId);
  const wasCached = Boolean(cornerstone.cache.getImageLoadObject(imageId));
  const image = await cornerstone.imageLoader.loadAndCacheImage(imageId);
  const release = () => {
    // Only the shrunk copy is kept: a decoded slice of every previewed exam
    // would fill the image cache outside the exam cache's budget. Unless an
    // exam has it, or it was there before.
    if (!wasCached && !isExamFile(url)) {
      cornerstone.cache.removeImageLoadObject(imageId, { force: true });
    }
  };
  const factsOf = (type) => cornerstone.metaData.get(type, imageId);
  return { image, factsOf, release };
}

// One decoded slice, what its file says of it (`factsOf(module name)`), and
// `release()` for when the shrunk copy has been taken.
const loadDicomSlice = (imageId, signal) =>
  usesNativeEngine()
    ? loadSliceNatively(imageId, signal)
    : loadSliceWithCornerstone(imageId);

// Why no slice could be shown. A reason of the Native renderer's reader is
// one of its fixed phrases, never from the files.
function noSlicesReason(failures, unreadableReason) {
  if (unreadableReason) {
    return `The Native renderer can't read it yet: ${unreadableReason}`;
  }
  return failures > 0 ? "Its images didn't load" : "It has no images to show";
}

/**
 * Run `task(item)` over `items`, `limit` at a time, stopping early when
 * `signal` aborts. One item failing doesn't stop the rest.
 */
async function runInTurn(items, limit, signal, task) {
  const waiting = [...items];
  const worker = async () => {
    while (waiting.length > 0 && !signal?.aborted) {
      await task(waiting.shift());
    }
  };
  await Promise.all(Array.from({ length: limit }, worker));
}

// ————— Copies kept —————

// What the last copies may hold together: about three exams' quick and sharp
// copies. The least recently shown go first.
const KEPT_BYTES = 160 * 1024 * 1024;
// By `${kind}:${id}:${detail.name}`, least recently shown first:
// { volume, resume } where `resume` is what a half-made DICOM copy needs to
// carry on ({ keptIds, sources, planes }), null once the copy is whole.
const keptCopies = new Map();

const keyOf = (kind, id, detail) => `${kind}:${id}:${detail.name}`;

function bytesOf(volume) {
  let bytes = volume.values.byteLength;
  for (const picture of volume.pictures) bytes += picture?.length ?? 0;
  return bytes;
}

function forgetOldestCopies(newest) {
  let bytes = 0;
  for (const { volume } of keptCopies.values()) bytes += bytesOf(volume);
  for (const [key, { volume }] of keptCopies) {
    if (bytes <= KEPT_BYTES) return;
    if (key === newest) continue;
    keptCopies.delete(key);
    bytes -= bytesOf(volume);
  }
}

function keepCopy(key, volume, resume = null) {
  keptCopies.delete(key);
  keptCopies.set(key, { volume, resume });
  forgetOldestCopies(key);
}

/**
 * The exam's finished copy if one is kept, else null. Counts as shown, so
 * it is the last to go.
 *
 * @param {string} kind
 * @param {string} id
 * @param {object} [detail] QUICK, SHARP or CARD
 */
export function peekPreviewVolume(kind, id, detail = QUICK) {
  const key = keyOf(kind, id, kind === "nifti" ? QUICK : detail);
  const kept = keptCopies.get(key);
  if (!kept?.volume.done) return null;
  keepCopy(key, kept.volume);
  return kept.volume;
}

// A half-made copy of the same slices, to carry on with; else null.
function resumableCopy(key, keptIds) {
  const resume = keptCopies.get(key)?.resume;
  const same =
    resume &&
    resume.keptIds.length === keptIds.length &&
    resume.keptIds.every((imageId, index) => imageId === keptIds[index]);
  return same ? keptCopies.get(key) : null;
}

async function loadDicomPreview(
  kind,
  id,
  { signal, onProgress, detail, background = false, downloadsFor },
) {
  const { files, totalFrames } = await getFrameList(kind, id);
  // Stopped while the list came: a later look may already be carrying on
  // with the kept copy, which this one mustn't touch.
  if (signal?.aborted) return null;
  const imageIds = files.flatMap(fileImageIds);
  if (imageIds.length === 0) throw new PreviewError("It has no images yet");
  const kept = spreadOver(
    imageIds.length,
    Math.min(detail.slices, imageIds.length),
  );
  const keptIds = kept.map((frame) => imageIds[frame]);
  // A copy made ahead of time takes its turn like any other download.
  if (!background) {
    allowDownloadsFor(
      downloadsFor ?? (detail === CARD ? "card" : "panel"),
      keptIds,
    );
  }

  // A copy left half made carries on: only its missing slices are read.
  const key = keyOf(kind, id, detail);
  const earlier = resumableCopy(key, keptIds);
  let volume = earlier?.volume ?? null;
  let sources = earlier?.resume.sources ?? null;
  let failures = 0;
  let unreadableReason = null;
  const planes = earlier?.resume.planes ?? new Array(kept.length).fill(null);
  if (volume) {
    keepCopy(key, volume, earlier.resume);
    onProgress(volume);
  }

  await runInTurn(
    middleOutOrder(kept.length).filter((slice) => !volume?.filled[slice]),
    SLICES_AT_ONCE,
    signal,
    async (slice) => {
      const imageId = keptIds[slice];
      try {
        const { image, factsOf, release } = await loadDicomSlice(
          imageId,
          signal,
        );
        try {
          if (signal?.aborted) return;
          const reader = imageReader(image);
          if (!volume) {
            const { modality } = factsOf("generalSeriesModule") ?? {};
            sources = { columns: reader.columns, rows: reader.rows };
            volume = emptyVolume({
              size: [
                ...shrunkSize(reader.columns, reader.rows, detail.side),
                kept.length,
              ],
              totalFrames: totalFrames || imageIds.length,
              modality,
            });
            volume.frameIds = imageIds;
            if (reader.channels < 3) {
              volume.window = viewWindowOf(image, modality);
            }
            // Kept from the start, so a return finds it however far it got.
            keepCopy(key, volume, { keptIds, sources, planes });
          }
          // A series can mix sizes (a scout among slices); those are skipped.
          const fits =
            reader.columns === sources.columns && reader.rows === sources.rows;
          if (!fits) return;
          const [width, height] = volume.size;
          shrinkInto(
            volume.values,
            slice * width * height,
            reader,
            width,
            height,
          );
          if (detail.pictures) {
            volume.pictures[slice] = drawDicomPicture(image, reader);
          }
          volume.frameNumbers[slice] = kept[slice] + 1;
          volume.filled[slice] = 1;
          volume.arrived += 1;
          planes[slice] = planeOf(factsOf("imagePlaneModule"));
          setDicomGeometry(volume, planes, sources);
          updateRange(volume);
          onProgress(volume);
        } finally {
          release();
        }
      } catch (error) {
        if (signal?.aborted) return;
        failures += 1;
        if (error instanceof UnreadableDicomError) {
          unreadableReason = error.reason;
        }
        console.warn(
          `[previewVolume] a slice of ${id} didn't load:`,
          describeError(error),
        );
      }
    },
  );

  if (signal?.aborted) return null;
  if (!volume || volume.arrived === 0) {
    keptCopies.delete(key);
    throw new PreviewError(noSlicesReason(failures, unreadableReason));
  }
  updateRange(volume, { final: true });
  volume.done = true;
  keepCopy(key, volume);
  onProgress(volume);
  return volume;
}

// ————— NIfTI —————

// NIfTI's world is RAS+ (+x right, +y anterior); the preview's is LPS.
const toLps = ([x, y, z]) => [-x, -y, z];

// The copy's geometry from the grid streamNiftiSlices describes. `spacing`
// already counts the slices skipped between two kept ones.
function niftiGeometry({ axes, spacing, columns, rows, slices, kept }, shrunk) {
  // An sform's columns carry the voxel size; a qform's are directions only.
  const lengths = axes.map(lengthOf);
  const carriesSize = (index) => Math.abs(lengths[index] - 1) > 1e-3;
  const every = Math.max(1, Math.ceil(slices / kept));
  const voxel = [
    carriesSize(0) ? lengths[0] : spacing[0],
    carriesSize(1) ? lengths[1] : spacing[1],
    carriesSize(2) ? lengths[2] * every : spacing[2],
  ];
  return {
    axes: axes.map((axis) => unit(toLps(axis))),
    spacing: [
      (voxel[0] * columns) / shrunk[0],
      (voxel[1] * rows) / shrunk[1],
      voxel[2],
    ],
  };
}

async function loadNiftiPreview(id, { signal, onProgress }) {
  const { downloadPath, isZipped } = await getRowInfo("nifti", id, {
    urgent: true,
  });
  if (!downloadPath) {
    throw new PreviewError("The file's details give no download path");
  }
  let volume = null;
  const canvas = pictureCanvas();
  try {
    await streamNiftiSlices(`${downloadPath}${isZipped ? ".gz" : ""}`, {
      maxSlices: PREVIEW_SLICES,
      signal,
      onGrid: (grid) => {
        const shrunk = shrunkSize(grid.columns, grid.rows);
        volume = emptyVolume({
          size: [...shrunk, grid.kept],
          totalFrames: grid.slices,
          modality: null,
        });
        Object.assign(volume, niftiGeometry(grid, shrunk));
        volume.isSolid = grid.kept > 1;
        volume.sources = { columns: grid.columns, rows: grid.rows };
      },
      onSlice: ({ index, sliceNumber, values, paint }) => {
        const [width, height] = volume.size;
        const { columns, rows } = volume.sources;
        shrinkInto(
          volume.values,
          index * width * height,
          { columns, rows, valueAt: (pixel) => values[pixel] },
          width,
          height,
        );
        paint(canvas);
        volume.pictures[index] = canvas.toDataURL(
          "image/jpeg",
          PICTURE_QUALITY,
        );
        volume.frameNumbers[index] = sliceNumber;
        volume.filled[index] = 1;
        volume.arrived += 1;
        updateRange(volume);
        onProgress(volume);
      },
    });
  } catch (error) {
    if (signal?.aborted) return null;
    // A file that ends early still shows what arrived.
    if (!volume || volume.arrived === 0) {
      throw error instanceof NiftiThumbnailError
        ? new PreviewError(error.message)
        : error;
    }
    console.warn(`[previewVolume] ${id} stopped early:`, describeError(error));
  }
  if (signal?.aborted || !volume) return null;
  updateRange(volume, { final: true });
  volume.done = true;
  keepCopy(keyOf("nifti", id, QUICK), volume);
  onProgress(volume);
  return volume;
}

/**
 * Make the preview copy of an exam. `onProgress(volume)` is called as each
 * slice arrives and once more when it's complete (`volume.done`). Resolves
 * to the volume, or null if `signal` stopped it; rejects with a PreviewError
 * when there's a reason safe to show.
 *
 * @param {string} kind the list's name in lib/iecExplorerData
 * @param {string} id
 * @param {object} options
 * @param {AbortSignal} [options.signal]
 * @param {(volume: object) => void} options.onProgress
 * @param {object} [options.detail] QUICK or SHARP. A NIfTI file is read
 *   whole either way, so it always makes the QUICK copy.
 * @param {string} [options.downloadsFor] who the copy is for, when it isn't
 *   the preview or a turning card: its files go ahead under that name until
 *   releaseDownloadsFor(name)
 */
export function loadPreviewVolume(
  kind,
  id,
  { signal, onProgress, detail = QUICK, background = false, downloadsFor },
) {
  const kept = peekPreviewVolume(kind, id, detail);
  if (kept) {
    onProgress(kept);
    return Promise.resolve(kept);
  }
  return kind === "nifti"
    ? loadNiftiPreview(id, { signal, onProgress })
    : loadDicomPreview(kind, id, {
        signal,
        onProgress,
        detail,
        background,
        downloadsFor,
      });
}

/**
 * Let go of an exam's kept copy: whoever made it has what they wanted from
 * it. A copy still on show stays with whoever shows it.
 *
 * @param {string} kind
 * @param {string} id
 * @param {object} [detail] QUICK, SHARP or CARD
 */
export function forgetPreviewCopy(kind, id, detail = QUICK) {
  keptCopies.delete(keyOf(kind, id, kind === "nifti" ? QUICK : detail));
}

// ————— Card copies made ahead —————

// Cards whose CARD copy is still to be made, first in line first, and the
// one being made now ({ kind, id, stop }). One at a time, so the list never
// crowds out what is on screen.
const warmQueue = [];
let warming = null;
let warmingPaused = false;

const sameCard = (a, kind, id) => a?.kind === kind && a?.id === id;

function hasWholeCardCopy(kind, id) {
  const key = keyOf(kind, id, kind === "nifti" ? QUICK : CARD);
  return keptCopies.get(key)?.volume.done === true;
}

function warmNextCard() {
  if (warming || warmingPaused) return;
  const next = warmQueue.shift();
  if (!next) return;
  if (hasWholeCardCopy(next.kind, next.id)) {
    warmNextCard();
    return;
  }
  const stop = new AbortController();
  warming = { ...next, stop };
  loadPreviewVolume(next.kind, next.id, {
    signal: stop.signal,
    detail: CARD,
    background: true,
    onProgress: () => {},
  })
    .catch((error) => {
      console.warn(
        `[previewVolume] no card copy for ${next.id}:`,
        describeError(error),
      );
    })
    .finally(() => {
      if (warming?.stop !== stop) return;
      warming = null;
      warmNextCard();
    });
}

/**
 * Make this card's CARD copy ahead of time, so it turns in 3D the moment
 * the pointer reaches it. Queued behind the others asked for.
 *
 * @param {string} kind
 * @param {string} id
 */
export function warmCardCopy(kind, id) {
  if (hasWholeCardCopy(kind, id)) return;
  if (sameCard(warming, kind, id)) return;
  if (warmQueue.some((card) => sameCard(card, kind, id))) return;
  warmQueue.push({ kind, id });
  warmNextCard();
}

/** The card is gone: its copy is no longer wanted ahead of time. */
export function forgetCardWarming(kind, id) {
  const index = warmQueue.findIndex((card) => sameCard(card, kind, id));
  if (index >= 0) warmQueue.splice(index, 1);
}

/**
 * A card is turning: the copies made ahead wait, so its own comes first.
 * The one stopped half made goes back to the front and carries on later.
 */
export function pauseCardWarming() {
  warmingPaused = true;
  if (!warming) return;
  const { kind, id, stop } = warming;
  warming = null;
  stop.abort();
  warmQueue.unshift({ kind, id });
}

/** No card is turning: the copies made ahead carry on. */
export function resumeCardWarming() {
  warmingPaused = false;
  warmNextCard();
}

/**
 * Whether a SHARP copy would show more of this quick copy's exam: more of
 * its slices, or more of each slice's pixels.
 *
 * @param {object} volume a QUICK copy, complete
 */
export function sharperCopyHelps(volume) {
  const { source, size, frameIds } = volume;
  if (!source || !frameIds) return false;
  const sharpSide = shrunkSize(source.columns, source.rows, SHARP.side);
  return (
    Math.min(frameIds.length, SHARP.slices) > size[2] ||
    sharpSide[0] > size[0] ||
    sharpSide[1] > size[1]
  );
}

// The files let ahead of their exam's turn, by who asked: the preview panel
// and a card turning under the pointer each keep their own.
const allowedDownloads = new Map();

function allowDownloadsFor(who, imageIds) {
  if (imageIds.length > 0) allowedDownloads.set(who, imageIds);
  else allowedDownloads.delete(who);
  allowPreviewDownloads([...allowedDownloads.values()].flat());
}

/** The preview has closed: its downloads no longer go ahead of their exam's. */
export function releasePreviewDownloads() {
  allowDownloadsFor("panel", []);
}

/** A card has stopped turning: its downloads no longer go ahead either. */
export function releaseCardDownloads() {
  allowDownloadsFor("card", []);
}

/**
 * A copy made under a name of its own (loadPreviewVolume's `downloadsFor`)
 * is done with or given up: its downloads go ahead no more.
 *
 * @param {string} name
 */
export function releaseDownloadsFor(name) {
  allowDownloadsFor(name, []);
}
