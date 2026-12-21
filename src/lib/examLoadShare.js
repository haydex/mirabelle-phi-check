/**
 * How much of an exam is in memory, as a share from 0 to 1: the bar on each
 * exam of the title bar's strip (ExamTrail).
 *
 * Read from what either engine holds, never asked of the server: a volume by
 * the name its route gives it and the slices it has taken in so far, a stack
 * by how many of its images are held. So an exam left part-way keeps its
 * share, and one the memory limit let go falls back to nothing.
 */
import { cornerstoneIfStarted } from "@/engine/cornerstoneLink";
import {
  getImage as getNativeImage,
  heldVolumes as nativeVolumes,
} from "@/engine/nativeStore";
import { fileImageIds, getFrameList } from "@/lib/iecExplorerData";

const cornerstoneCache = () => cornerstoneIfStarted()?.core.cache;

const escaped = (id) => id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// The names the routes give an exam's volume (see their initialize). On the
// mask pages one exam may be held under either step's name.
function volumeNameOf(kind, id) {
  if (kind === "nifti") return new RegExp(`^vol-${escaped(id)}$`);
  return new RegExp(
    `^(dicom-review|mask|mask-review)-${escaped(id)}-decimate-\\d+$`,
  );
}

function volumeShare(volume) {
  if (volume.loadStatus?.loaded === true) return 1;
  const total = volume.imageIds?.length;
  if (!total || volume.framesProcessed === undefined) return null;
  return Math.min(1, volume.framesProcessed / total);
}

function heldVolumeShare(kind, id) {
  const name = volumeNameOf(kind, id);
  const shares = [
    ...(cornerstoneCache()?.getVolumes() ?? []),
    ...nativeVolumes(),
  ]
    .filter((volume) => volume && name.test(volume.volumeId))
    .map(volumeShare)
    .filter((share) => share !== null);
  return shares.length > 0 ? Math.max(...shares) : null;
}

// Frame lists that have arrived: `${kind}:${id}` -> imageIds. Only kept from
// lists already asked for (thumbnails, hover cards, the open exam); the bar
// of an exam nobody has looked at asks for nothing.
const knownImageIds = new Map();

/**
 * Makes an exam's list of images known here, so its share can be counted
 * image by image. One request a session per exam, shared with the
 * thumbnails (lib/iecExplorerData).
 */
export function learnExamImages(kind, id) {
  const key = `${kind}:${id}`;
  if (kind === "nifti" || knownImageIds.has(key)) return;
  getFrameList(kind, id).then(
    ({ files }) => knownImageIds.set(key, files.flatMap(fileImageIds)),
    (error) =>
      console.warn(`[examLoadShare] no image list for ${id}:`, error?.message),
  );
}

const isHeld = (imageId) =>
  Boolean(getNativeImage(imageId) ?? cornerstoneCache()?.getImage(imageId));

function heldImagesShare(kind, id) {
  const imageIds = knownImageIds.get(`${kind}:${id}`);
  if (!imageIds?.length) return null;
  return imageIds.filter(isHeld).length / imageIds.length;
}

/**
 * @param {string} kind the list's kind (lib/iecExplorerData)
 * @param {string} id
 * @returns {number | null} 0 to 1, or null where nothing here can tell
 */
export function examLoadShare(kind, id) {
  return heldVolumeShare(kind, String(id)) ?? heldImagesShare(kind, String(id));
}
