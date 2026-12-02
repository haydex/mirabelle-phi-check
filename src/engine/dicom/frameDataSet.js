/**
 * A file's header as one of its frames sees it.
 *
 * A file of many frames (an "enhanced" CT or MR, say) keeps what differs
 * from frame to frame, such as where each lies in the patient, in a group
 * of its own for every frame, and what they all share in one more group.
 * Looked at for one frame, the header is the file's own tags with the
 * shared group's laid over them and that frame's group over those: the way
 * Cornerstone's loader puts them together, so a frame's facts are found in
 * the same places with either viewer.
 *
 * A file with no such groups is its own header for every frame.
 */

const SHARED_GROUPS = "x52009229";
const GROUPS_OF_EACH_FRAME = "x52009230";

// Each file's headers as its frames see them, made once and kept as long as
// the file's own header is.
const viewsOfFile = new WeakMap();

const tagsOf = (group) => group?.dataSet?.elements ?? {};

function madeView(dataSet, frame) {
  const {
    [SHARED_GROUPS]: shared,
    [GROUPS_OF_EACH_FRAME]: ofEachFrame,
    ...ownTags
  } = dataSet.elements;
  // The file's own way of reading values (dicom-parser's), over other tags.
  const view = Object.create(dataSet);
  view.elements = {
    ...ownTags,
    ...tagsOf(shared?.items?.[0]),
    ...tagsOf(ofEachFrame?.items?.[frame]),
  };
  return view;
}

/**
 * @param {object} dataSet The file's dicom-parser data set (or its header
 *   alone).
 * @param {number} [frame] Which frame, counting from 0.
 * @returns {object} A data set read the same way, holding that frame's tags.
 */
export function frameDataSet(dataSet, frame = 0) {
  const hasGroups =
    dataSet.elements[SHARED_GROUPS] || dataSet.elements[GROUPS_OF_EACH_FRAME];
  if (!hasGroups) return dataSet;
  let views = viewsOfFile.get(dataSet);
  if (!views) {
    views = new Map();
    viewsOfFile.set(dataSet, views);
  }
  if (!views.has(frame)) views.set(frame, madeView(dataSet, frame));
  return views.get(frame);
}
