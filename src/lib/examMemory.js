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
 */
import { cache, getRenderingEngines } from "@cornerstonejs/core";
import { wadouri } from "@cornerstonejs/dicom-image-loader";

const WADOURI_SCHEME = "wadouri:";

/** Whether `imageIds` are read from DICOM files, which stay in memory. */
export function keepsFiles(imageIds) {
  return Boolean(imageIds[0]?.startsWith(WADOURI_SCHEME));
}

// A volume's 3D texture, once it has been drawn. vtk.js counts its bytes.
function textureBytes(volume) {
  return volume?.vtkOpenGLTexture?.getAllocatedGPUMemoryInBytes?.() ?? 0;
}

function decodedBytesOf(imageIds) {
  return imageIds.reduce(
    (sum, imageId) => sum + (cache.getImage(imageId)?.sizeInBytes ?? 0),
    0,
  );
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
  return new Set(imageIds.map((imageId) => wadouri.parseImageId(imageId).url));
}

function fileBytesOf(imageIds) {
  let bytes = 0;
  fileUrlsOf(imageIds).forEach((url) => {
    bytes += wadouri.dataSetCacheManager.get(url)?.byteArray?.length ?? 0;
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
  const { dataSetCacheManager } = wadouri;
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
    [volume, ...labelmaps].reduce((sum, each) => sum + textureBytes(each), 0)
  );
}

/**
 * The memory every cached exam holds, by what holds it.
 *
 * @returns {{ pixels: number, files: number, graphics: number, total: number }}
 *   bytes
 */
export function examMemoryInUse() {
  const pixels = cache.getCacheSize();
  const files = wadouri.dataSetCacheManager.getInfo().cacheSizeInBytes;
  const graphics = cache
    .getVolumes()
    .reduce((sum, volume) => sum + textureBytes(volume), 0);
  return { pixels, files, graphics, total: pixels + files + graphics };
}

function volumeViewports() {
  return getRenderingEngines().flatMap((engine) => engine.getVolumeViewports());
}

function stackViewports() {
  return getRenderingEngines().flatMap((engine) => engine.getStackViewports());
}

/** Whether a pane is showing this volume now. */
export function isVolumeShown(volumeId) {
  return volumeViewports().some((viewport) => viewport.hasVolumeId(volumeId));
}

/** Whether a pane is showing this stack now. */
export function isStackShown(imageIds) {
  return stackViewports().some((viewport) =>
    viewport.getImageIds().includes(imageIds[0]),
  );
}
