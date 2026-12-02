/**
 * Which exams are wholly in the image cache this session, so reopening them
 * is instant: the IEC Explorer marks their tiles.
 *
 * The explorer checks the exam on screen until it's complete
 * (checkExamLoaded). "Loaded" is not a latch: the exam cache
 * evicts whole exams, least recently viewed first (makeRoom in utilities.js),
 * so pruneLoadedExams drops those whose data has gone.
 *
 * An exam is found in the cache by the names the routes give it: a volume
 * `<route>-<iec>-decimate-<n>`, or a stack's frames as utilities.getIECInfo
 * lists them. A route that names them otherwise just never shows the mark.
 */
import { cornerstoneIfStarted } from "@/engine/cornerstoneLink";

import {
  getVolume as getNativeVolume,
  heldVolumes as nativeVolumes,
} from "@/engine/nativeStore";
import { fileImageIds, getFrameList } from "@/lib/iecExplorerData";

// Cornerstone's image cache while Cornerstone is started. With the Mirabelle
// engine it may never be, and then it holds nothing.
const cornerstoneCache = () => cornerstoneIfStarted()?.core.cache;

// The volume id prefix each route gives an exam (see the routes' initialize).
// NIfTI files are left out: their volumes have no load status, and one that
// failed part-way can't be told from one that loaded.
const VOLUME_PREFIX = {
  "dicom-review": "dicom-review",
  mask: "mask",
  "mask-review": "mask-review",
};

const loaded = new Map(); // id -> { volumeId?, imageIds?, sizeBytes }
// Replaced only when membership changes, so useSyncExternalStore's snapshot
// stays the same object between changes.
let idsSnapshot = new Set();
const listeners = new Set();

function publishIfChanged() {
  const ids = [...loaded.keys()];
  if (
    ids.length === idsSnapshot.size &&
    ids.every((id) => idsSnapshot.has(id))
  ) {
    return;
  }
  idsSnapshot = new Set(ids);
  listeners.forEach((listener) => listener());
}

/** Subscribe to changes in the set of loaded exams; returns an unsubscribe. */
export function subscribeLoadedExams(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The ids (as strings) of the exams wholly in the cache. */
export function getLoadedExamIds() {
  return idsSnapshot;
}

/** Decoded size of a loaded exam in bytes, or null. */
export function getLoadedExamSizeBytes(id) {
  return loaded.get(String(id))?.sizeBytes ?? null;
}

const BYTES_PER_DATA_TYPE = {
  Int8: 1,
  Uint8: 1,
  Int16: 2,
  Uint16: 2,
  Float32: 4,
};

// From the volume's geometry. Not volume.sizeInBytes: for image-backed
// volumes that derives the bytes per voxel from a voxel's value and gives NaN.
function volumeSizeBytes(volume) {
  const [x, y, z] = volume?.dimensions ?? [];
  const voxels = x * y * z;
  if (!Number.isFinite(voxels) || voxels <= 0) return null;
  return voxels * (BYTES_PER_DATA_TYPE[volume.dataType] ?? 2);
}

function stackSizeBytes(imageIds) {
  const total = imageIds.reduce(
    (sum, imageId) =>
      sum + (cornerstoneCache()?.getImage(imageId)?.sizeInBytes ?? 0),
    0,
  );
  return total > 0 ? total : null;
}

// A streaming volume is in the cache from its first frame, and stays there
// after a failed load, so only its load status says every frame arrived. A
// volume still being created is listed with no volume yet.
function loadedVolumeOf(kind, id) {
  const prefix = VOLUME_PREFIX[kind];
  if (!prefix) return null;
  const escapedId = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const name = new RegExp(`^${prefix}-${escapedId}-decimate-\\d+$`);
  // In either engine's memory.
  return (
    [...(cornerstoneCache()?.getVolumes() ?? []), ...nativeVolumes()].find(
      (volume) =>
        volume &&
        name.test(volume.volumeId) &&
        volume.loadStatus?.loaded === true,
    ) ?? null
  );
}

async function loadedStackImageIds(kind, id) {
  const { files } = await getFrameList(kind, id);
  const imageIds = files.flatMap(fileImageIds);
  if (imageIds.length === 0) return null;
  // A frame whose download failed is missing, so this is all or nothing.
  return imageIds.every((imageId) => cornerstoneCache()?.getImage(imageId))
    ? imageIds
    : null;
}

/**
 * Check whether the exam `id` is now wholly in the cache, and mark it if so.
 * Resolves to whether it is, or null for a route whose exams aren't tracked.
 */
export async function checkExamLoaded(kind, id) {
  if (!VOLUME_PREFIX[kind]) return null;
  const key = String(id);
  if (loaded.has(key)) return true;
  const volume = loadedVolumeOf(kind, key);
  if (volume) {
    loaded.set(key, {
      volumeId: volume.volumeId,
      sizeBytes: volumeSizeBytes(volume),
    });
    publishIfChanged();
    return true;
  }
  const imageIds = await loadedStackImageIds(kind, key).catch(() => null);
  if (!imageIds) return false;
  loaded.set(key, { imageIds, sizeBytes: stackSizeBytes(imageIds) });
  publishIfChanged();
  return true;
}

// Exams are evicted whole, so one lookup each is enough.
function stillCached({ volumeId, imageIds }) {
  if (volumeId) {
    return Boolean(
      getNativeVolume(volumeId) ?? cornerstoneCache()?.getVolume(volumeId),
    );
  }
  return Boolean(imageIds?.length && cornerstoneCache()?.getImage(imageIds[0]));
}

/** Drop the exams whose data the cache has since evicted. */
export function pruneLoadedExams() {
  let removed = false;
  loaded.forEach((entry, id) => {
    if (!stillCached(entry)) {
      loaded.delete(id);
      removed = true;
    }
  });
  if (removed) publishIfChanged();
}
