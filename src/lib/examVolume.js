/**
 * Loading a plain exam (one a page only shows, with no selection or
 * segmentation of its own) with the viewer chosen in Settings > Viewing: a
 * volume, or a stack.
 */
import { usesNativeEngine } from "@/features/settings/settingsStore";
import { messages } from "@/lib/messages";
import {
  loadStackNatively,
  loadVolume,
  loadVolumeNatively,
  makeRoomForStackExam,
  streamStackImages,
} from "@/utilities";

// Why Cornerstone is opening an exam, for the version card: it is the
// viewer chosen in Settings, or the curator asked for it for this exam.
function reasonForCornerstone() {
  const { neededFor } = messages.engine;
  return usesNativeEngine() ? neededFor.askedForExam : neededFor.chosenEngine;
}

/**
 * With the Native renderer, Mirabelle's own loader reads the exam and
 * Cornerstone isn't touched. An exam that loader can't read yet (compressed,
 * colour, several slices in one file) rejects with ExamNotReadError
 * (engine/dicom/volumeLoader): the page then says why and offers to open
 * that exam with Cornerstone, which comes back here with `withCornerstone`.
 *
 * @param {object} exam
 * @param {string[]} exam.imageIds
 * @param {string} exam.volumeId
 * @param {string} [exam.segmentationId] Kept clear of the cache's eviction
 *   beside the volume, for a page that has one.
 * @param {() => void} [exam.onLoaded] Called once every slice is in.
 * @param {boolean} [exam.withCornerstone] The curator asked for Cornerstone
 *   to open this exam.
 * @param {(reason: string) => Promise<void>} exam.cornerstoneFor Gets
 *   Cornerstone ready (features/tools/useCornerstoneToolGroups).
 * @returns {Promise<boolean>} Whether the Native renderer has the exam.
 * @throws {ExamNotReadError}
 */
export async function loadPlainVolume({
  imageIds,
  volumeId,
  segmentationId,
  onLoaded,
  withCornerstone = false,
  cornerstoneFor,
}) {
  if (usesNativeEngine() && !withCornerstone) {
    await loadVolumeNatively(imageIds, volumeId, onLoaded);
    return true;
  }
  await cornerstoneFor(reasonForCornerstone());
  await loadVolume(imageIds, volumeId, segmentationId, onLoaded);
  return false;
}

/**
 * The same for a stack exam: every image, in the background, with the first
 * one in before this resolves when the Native renderer loads it.
 *
 * @param {object} exam
 * @param {string[]} exam.imageIds
 * @param {() => void} [exam.onLoaded] Called once every image has arrived
 *   or failed.
 * @param {boolean} [exam.withCornerstone] The curator asked for Cornerstone
 *   to open this exam.
 * @param {(reason: string) => Promise<void>} exam.cornerstoneFor Gets
 *   Cornerstone ready.
 * @returns {Promise<boolean>} Whether the Native renderer has the exam.
 * @throws {ExamNotReadError}
 */
export async function loadPlainStack({
  imageIds,
  onLoaded,
  withCornerstone = false,
  cornerstoneFor,
}) {
  if (usesNativeEngine() && !withCornerstone) {
    await loadStackNatively(imageIds, onLoaded);
    return true;
  }
  await cornerstoneFor(reasonForCornerstone());
  // The frames are registered (pinned wadouri images) so the exam cache can
  // free them, then streamed in the background: the first shows as soon as
  // it lands, and scrolling doesn't wait on each one.
  makeRoomForStackExam(imageIds);
  streamStackImages(imageIds).then(() => onLoaded?.());
  return false;
}
