/**
 * Slab images for the tomosynthesis viewer.
 *
 * A slab blends the slices around a centre slice into one image. Each has its
 * own image id, so a stack viewport shows a list of them just as it shows a
 * stack's frames: the wheel, the slice keys, the scrollbar and cine all work
 * unchanged, and the camera and tools don't know the difference.
 *
 * They're blended here rather than with a volume viewport's slab, because that
 * needs the whole stack as one 3D texture. DBT frames are often larger than
 * many GPUs allow for one (2048 pixels is a common limit), and a DBT file's
 * frames don't always carry the geometry a volume needs.
 *
 * Whichever engine loaded the stack makes its slabs: Cornerstone through an
 * image loader of its own, registered once it starts, and the Native
 * renderer through the engine's made images (engine/madeImages.js). The
 * blending is the same code for both.
 */

import {
  imageLoader as engineImageLoader,
  metaData as engineMetaData,
} from "@/engine";
import {
  cornerstone,
  cornerstoneIfStarted,
  whenCornerstoneStarts,
} from "@/engine/cornerstoneLink";
import { registerImageMaker } from "@/engine/madeImages";
import { removeImage as removeNativeImage } from "@/engine/nativeStore";
import { isNativeStackImage } from "@/engine/stack/stackLoader";

import { SlabMode } from "./tomoOptions";

// Cornerstone's own, reached through engine/cornerstoneLink: stand-ins until
// it is loaded. Only used for a stack Cornerstone loaded.
const { imageLoader, metaData, utilities } = cornerstone;

const SCHEME = "tomoslab";
const SCHEME_PREFIX = `${SCHEME}:`;

// Slabs kept ready, so going back over recent slices is instant. Each is as
// large as a frame, so keeping them all would hold another copy of the exam for
// every slab setting tried.
const MAX_SLABS_KEPT = 16;

// Ahead of the DICOM loader's provider, which can't read these image ids.
const METADATA_PRIORITY = 100;

const stackIds = new WeakMap();
const stacks = new Map();
let nextStackId = 1;
let keptSlabIds = [];

function stackIdOf(frames) {
  if (!stackIds.has(frames)) {
    const stackId = nextStackId++;
    stackIds.set(frames, stackId);
    stacks.set(stackId, frames);
  }
  return stackIds.get(frames);
}

function isSlabImageId(imageId) {
  return typeof imageId === "string" && imageId.startsWith(SCHEME_PREFIX);
}

function parseSlabImageId(imageId) {
  const [stackId, mode, slices, center] = imageId
    .slice(SCHEME_PREFIX.length)
    .split("/");
  return {
    frames: stacks.get(Number(stackId)),
    mode,
    slices: Number(slices),
    center: Number(center),
  };
}

/**
 * The slices a slab covers, centred on `center` and cut short at the ends of
 * the stack.
 *
 * @param {number} center
 * @param {number} slices the slab's thickness, in slices
 * @param {number} total slices in the stack
 * @returns {{first: number, last: number}} zero-based and inclusive
 */
export function slabRange(center, slices, total) {
  return {
    first: Math.max(center - Math.floor((slices - 1) / 2), 0),
    last: Math.min(center + Math.ceil((slices - 1) / 2), total - 1),
  };
}

/**
 * One slab image id per slice of `frames`, in the same order.
 *
 * @param {string[]} frames the stack's image ids, kept by reference until
 *   releaseSlabs
 * @param {string} mode a SlabMode other than OFF
 * @param {number} slices the slab's thickness, in slices
 * @returns {string[]}
 */
export function slabImageIds(frames, mode, slices) {
  const stackId = stackIdOf(frames);
  return frames.map(
    (_, center) => `${SCHEME_PREFIX}${stackId}/${mode}/${slices}/${center}`,
  );
}

/**
 * The slice a slab image is centred on. Any other image id comes back as it is.
 *
 * @param {string} imageId
 * @returns {string|undefined} undefined if the stack has been released
 */
export function centerFrameOf(imageId) {
  if (!isSlabImageId(imageId)) return imageId;
  const { frames, center } = parseSlabImageId(imageId);
  return frames?.[center];
}

/**
 * Forget a stack and free its slabs, once nothing is showing them.
 *
 * @param {string[]} frames the array given to slabImageIds
 */
export function releaseSlabs(frames) {
  const stackId = stackIds.get(frames);
  if (stackId === undefined) return;
  const prefix = `${SCHEME_PREFIX}${stackId}/`;
  keptSlabIds = keptSlabIds.filter((imageId) => {
    if (!imageId.startsWith(prefix)) return true;
    removeSlab(imageId);
    return false;
  });
  stacks.delete(stackId);
  stackIds.delete(frames);
}

// A slab is held by the engine that made it.
function removeSlab(imageId) {
  removeNativeImage(imageId);
  const cornerstoneCache = cornerstoneIfStarted()?.core.cache;
  if (cornerstoneCache?.getImageLoadObject(imageId)) {
    cornerstoneCache.removeImageLoadObject(imageId, { force: true });
  }
}

function keepSlab(imageId) {
  keptSlabIds.push(imageId);
  while (keptSlabIds.length > MAX_SLABS_KEPT) {
    removeSlab(keptSlabIds.shift());
  }
}

function keepHigherValues(blended, layer) {
  for (let i = 0; i < blended.length; i++) {
    if (layer[i] > blended[i]) blended[i] = layer[i];
  }
}

function keepLowerValues(blended, layer) {
  for (let i = 0; i < blended.length; i++) {
    if (layer[i] < blended[i]) blended[i] = layer[i];
  }
}

function blendExtremes(layers, keepValues) {
  const blended = layers[0].slice();
  for (let l = 1; l < layers.length; l++) keepValues(blended, layers[l]);
  return blended;
}

function blendAverage(layers) {
  const { length } = layers[0];
  const totals = new Float64Array(length);
  for (const layer of layers) {
    for (let i = 0; i < length; i++) totals[i] += layer[i];
  }
  const blended = new layers[0].constructor(length);
  for (let i = 0; i < length; i++) blended[i] = totals[i] / layers.length;
  return blended;
}

/**
 * Blend same-sized slices. MIP and MinIP mean brightest and darkest on screen,
 * and on a MONOCHROME1 image (`invert`) low values are the ones shown bright.
 *
 * @param {ArrayLike<number>[]} layers each slice's pixels
 * @param {string} mode a SlabMode other than OFF
 * @param {boolean} invert
 * @returns {ArrayLike<number>} a new array of the same type
 */
export function blendSlices(layers, mode, invert) {
  if (mode === SlabMode.AVERAGE) return blendAverage(layers);
  const keepsHighValues = (mode === SlabMode.MIP) !== invert;
  return blendExtremes(
    layers,
    keepsHighValues ? keepHigherValues : keepLowerValues,
  );
}

// The slab is only as good as what loaded, so a failed neighbour is left out.
// The centre slice has to be there: it supplies the slab's metadata.
// `loadFrame` gets a frame from the engine that holds the stack.
async function loadSlabFrames(frameIds, centerOffset, loadFrame) {
  const results = await Promise.allSettled(frameIds.map(loadFrame));
  const centerResult = results[centerOffset];
  if (centerResult.status === "rejected") throw centerResult.reason;
  const center = centerResult.value;
  const images = results
    .filter((result) => result.status === "fulfilled")
    .map((result) => result.value)
    .filter(
      ({ rows, columns }) => rows === center.rows && columns === center.columns,
    );
  return { center, images };
}

function createSlabImage(imageId, center, images, pixels) {
  const { min, max } = utilities.getMinMax(pixels);
  const voxelManager = utilities.VoxelManager.createImageVoxelManager({
    width: center.width,
    height: center.height,
    numberOfComponents: center.numberOfComponents ?? 1,
    scalarData: pixels,
    id: imageId,
  });
  return {
    // Window/level, rescale, spacing and the rest are the centre slice's.
    ...center,
    imageId,
    minPixelValue: min,
    maxPixelValue: max,
    sizeInBytes: pixels.byteLength,
    sharedCacheKey: undefined,
    voxelManager,
    getPixelData: () => voxelManager.getScalarData(),
    // So the PHI marks can show flags on any of the slices blended into it.
    slabImageIds: images.map((image) => image.imageId),
  };
}

function rangeOf(pixels) {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < pixels.length; i++) {
    if (pixels[i] < min) min = pixels[i];
    if (pixels[i] > max) max = pixels[i];
  }
  return { min, max };
}

// The same image, shaped as the Native renderer's own are.
function createNativeSlabImage(imageId, center, images, pixels) {
  const range = rangeOf(pixels);
  return {
    // Window/level, rescale, spacing and the rest are the centre slice's.
    ...center,
    imageId,
    minPixelValue: range.min,
    maxPixelValue: range.max,
    sizeInBytes: pixels.byteLength,
    voxelManager: { getScalarData: () => pixels, getMinMax: () => range },
    getPixelData: () => pixels,
    // So the PHI marks can show flags on any of the slices blended into it.
    slabImageIds: images.map((image) => image.imageId),
  };
}

// `loadFrame` and `createImage` are the engine's that holds the stack.
async function buildSlabImage(imageId, { loadFrame, createImage }) {
  const { frames, mode, slices, center } = parseSlabImageId(imageId);
  if (!frames) throw new Error(`No stack for slab image ${imageId}`);
  const { first, last } = slabRange(center, slices, frames.length);
  const { center: centerImage, images } = await loadSlabFrames(
    frames.slice(first, last + 1),
    center - first,
    loadFrame,
  );
  const pixels = blendSlices(
    images.map((image) => image.getPixelData()),
    mode,
    Boolean(centerImage.invert),
  );
  return createImage(imageId, centerImage, images, pixels);
}

// Everything but the pixels is the centre slice's.
function slabMetadata(type, imageId) {
  if (!isSlabImageId(imageId)) return undefined;
  const centerFrame = centerFrameOf(imageId);
  return centerFrame ? metaData.get(type, centerFrame) : undefined;
}

// Whether a slab is the Native renderer's to make: its stack is one that
// engine's loader holds.
function isNativeSlab(imageId) {
  const firstFrame = parseSlabImageId(imageId).frames?.[0];
  return Boolean(firstFrame) && isNativeStackImage(firstFrame);
}

registerImageMaker(SCHEME, {
  handles: isNativeSlab,
  make(imageId) {
    keepSlab(imageId);
    return buildSlabImage(imageId, {
      loadFrame: (frameId) => engineImageLoader.loadAndCacheImage(frameId),
      createImage: createNativeSlabImage,
    });
  },
  metadata(type, imageId) {
    const centerFrame = centerFrameOf(imageId);
    return centerFrame ? engineMetaData.get(type, centerFrame) : undefined;
  },
});

// Cornerstone's slabs are Cornerstone images, so their loader is registered
// once it starts.
whenCornerstoneStarts(() => {
  imageLoader.registerImageLoader(SCHEME, (imageId, options) => {
    keepSlab(imageId);
    return {
      promise: buildSlabImage(imageId, {
        loadFrame: (frameId) => imageLoader.loadAndCacheImage(frameId, options),
        createImage: createSlabImage,
      }),
    };
  });
  metaData.addProvider(slabMetadata, METADATA_PRIORITY);
});
