/**
 * What the cached exams really hold in memory.
 *
 * Cornerstone's cache counts decoded pixels only. A cached exam holds two more
 * copies it doesn't count: the DICOM files the pixels were decoded from (the
 * loader keeps each file's bytes for its metadata), and, for a volume, its 3D
 * texture on the graphics card. Measured on a 512 × 512 × 300 CT: 150 MB of
 * pixels, 150 MB of files and 150 MB of texture, so three times what the
 * cache reported. On a computer with no separate graphics card the texture
 * comes out of the same memory as the rest.
 *
 * The exam cache (utilities.js) limits the sum of the three, and the header's
 * Memory panel shows it (components/CachePanel).
 *
 * An exam loaded by Mirabelle's own engine (src/engine) is counted the same
 * way, from what that engine holds: its decoded pixels, its files' headers
 * (it lets the files themselves go), and its 3D texture. The native 3D pane
 * keeps that texture while the exam is in memory, as Cornerstone keeps its
 * own, so the exam's 3D picture is there at once when it is shown again
 * (engine/volume3d/paneRenderers).
 */
import { cornerstoneIfStarted } from "@/engine/cornerstoneLink";
import { parseImageId } from "@/engine/dicom/imageId";
import {
  getImage as getNativeImage,
  headerBytesOf,
  heldHeaderBytes,
  heldPixelBytes,
} from "@/engine/nativeStore";
import { nativePanes } from "@/engine/panes";
import {
  forgetVolumeTexture,
  volumeTextureBytes,
  volumeTextureBytesOf,
} from "@/engine/volume3d/paneRenderers";

// Cornerstone's image cache and its store of DICOM files, while Cornerstone
// is started. With the Mirabelle engine it may never be: then it holds
// nothing, and every count below comes out as Mirabelle's own alone.
const cornerstoneCache = () => cornerstoneIfStarted()?.core.cache;
const cornerstoneFiles = () =>
  cornerstoneIfStarted()?.dicomLoader.wadouri.dataSetCacheManager;
const cornerstoneEngines = () =>
  cornerstoneIfStarted()?.core.getRenderingEngines() ?? [];

const WADOURI_SCHEME = "wadouri:";
// Cornerstone's name for a pane that shows a stack, which Mirabelle's own
// stack pane takes too.
const STACK_PANE = "stack";

/** Whether `imageIds` are read from DICOM files, which stay in memory. */
export function keepsFiles(imageIds) {
  return Boolean(imageIds[0]?.startsWith(WADOURI_SCHEME));
}

// A volume's 3D texture, once it has been drawn. vtk.js counts its bytes.
function textureBytes(volume) {
  return volume?.vtkOpenGLTexture?.getAllocatedGPUMemoryInBytes?.() ?? 0;
}

// A slice is held by one engine or the other.
const imageOf = (imageId) =>
  getNativeImage(imageId) ?? cornerstoneCache()?.getImage(imageId);

function decodedBytesOf(imageIds) {
  return imageIds.reduce(
    (sum, imageId) => sum + (imageOf(imageId)?.sizeInBytes ?? 0),
    0,
  );
}

// The texture the native 3D pane keeps for an exam of Mirabelle's own
// engine, on screen or not.
function nativeTextureBytes(volume) {
  return volume ? volumeTextureBytesOf(volume) : 0;
}

/**
 * Whether the native 3D pane holds an exam's texture, so that its 3D picture
 * is there at once when the exam is shown.
 *
 * @param {object | null | undefined} volume the exam's volume
 */
export function hasKeptTexture(volume) {
  return nativeTextureBytes(volume) > 0;
}

/**
 * Let go of the 3D texture kept for an exam that isn't on screen. The exam
 * itself stays: shown again, its slices are sent to the graphics card once
 * more, which takes a moment (a quarter of a second for a 512 × 512 × 600
 * CT).
 *
 * @param {object | null | undefined} volume the exam's volume
 * @returns {boolean} whether memory was freed
 */
export function releaseKeptTexture(volume) {
  return Boolean(volume) && forgetVolumeTexture(volume);
}

/**
 * The DICOM files `imageIds` are read from, by address: several frames can be
 * read from one file. None for NIfTI.
 *
 * @param {string[]} imageIds
 * @returns {Set<string>}
 */
export function fileUrlsOf(imageIds) {
  if (!keepsFiles(imageIds)) return new Set();
  return new Set(imageIds.map((imageId) => parseImageId(imageId).url));
}

function fileBytesOf(imageIds) {
  let bytes = 0;
  fileUrlsOf(imageIds).forEach((url) => {
    bytes += cornerstoneFiles()?.get(url)?.byteArray?.length ?? 0;
    bytes += headerBytesOf(url);
  });
  return bytes;
}

// More holds than a file can have: ends the loop below if a count went wrong.
const MAX_FILE_HOLDS = 100_000;

/**
 * Drop the files at `urls` from memory, whatever still holds them.
 *
 * The loader frees a file when its last holder lets go, and one never does:
 * creating a volume reads its first, middle and last frame ahead of the rest,
 * and that read's hold is never given back. So those files outlived their
 * exam, with nothing left that could free them.
 *
 * @param {Iterable<string>} urls files no cached exam is read from
 */
export function releaseFiles(urls) {
  const dataSetCacheManager = cornerstoneFiles();
  if (!dataSetCacheManager) return;
  for (const url of urls) {
    for (
      let holds = 0;
      holds < MAX_FILE_HOLDS && dataSetCacheManager.isLoaded(url);
      holds += 1
    ) {
      dataSetCacheManager.unload(url);
    }
  }
}

/**
 * The memory one cached exam holds.
 *
 * @param {object} exam
 * @param {string[]} exam.imageIds its source images
 * @param {object | null} [exam.volume] its volume, for a volume exam
 * @param {object[]} [exam.labelmaps] the labelmap volumes made from it
 * @returns {number} bytes
 */
export function examBytes({ imageIds, volume = null, labelmaps = [] }) {
  const labelmapImageIds = labelmaps.flatMap(
    (labelmap) => labelmap.imageIds ?? [],
  );
  return (
    decodedBytesOf(imageIds) +
    decodedBytesOf(labelmapImageIds) +
    fileBytesOf(imageIds) +
    [volume, ...labelmaps].reduce((sum, each) => sum + textureBytes(each), 0) +
    nativeTextureBytes(volume)
  );
}

/**
 * The memory every cached exam holds, by what holds it.
 *
 * @returns {{ pixels: number, files: number, graphics: number, total: number }}
 *   bytes
 */
export function examMemoryInUse() {
  const pixels = (cornerstoneCache()?.getCacheSize() ?? 0) + heldPixelBytes();
  const files =
    (cornerstoneFiles()?.getInfo().cacheSizeInBytes ?? 0) + heldHeaderBytes();
  const cornerstoneVolumes = cornerstoneCache()?.getVolumes() ?? [];
  // The native 3D pane's textures: the exam's on screen, and those it keeps.
  const graphics =
    cornerstoneVolumes.reduce((sum, volume) => sum + textureBytes(volume), 0) +
    volumeTextureBytes();
  return { pixels, files, graphics, total: pixels + files + graphics };
}

// Every Cornerstone pane. Since Cornerstone 4 an engine lists them together
// only, so the two kinds are told apart here.
const cornerstoneViewports = () =>
  cornerstoneEngines().flatMap((engine) => engine.getViewports());

function volumeViewports() {
  return cornerstoneViewports().filter(
    (viewport) => typeof viewport.hasVolumeId === "function",
  );
}

function stackViewports() {
  return cornerstoneViewports().filter(
    (viewport) => viewport.type === STACK_PANE,
  );
}

// Mirabelle's own 2D panes say which volume they show. They are on the page
// whenever its 3D pane is.
function isNativeVolumeShown(volumeId) {
  return nativePanes().some((pane) => pane.getVolumeId?.() === volumeId);
}

/** Whether a pane is showing this volume now. */
export function isVolumeShown(volumeId) {
  return (
    volumeViewports().some((viewport) => viewport.hasVolumeId(volumeId)) ||
    isNativeVolumeShown(volumeId)
  );
}

// Mirabelle's own stack panes say which images they show.
function isNativeStackShown(imageIds) {
  return nativePanes().some(
    (pane) => pane.type === STACK_PANE && pane.hasImageId(imageIds[0]),
  );
}

/** Whether a pane is showing this stack now. */
export function isStackShown(imageIds) {
  return (
    stackViewports().some((viewport) =>
      viewport.getImageIds().includes(imageIds[0]),
    ) || isNativeStackShown(imageIds)
  );
}
