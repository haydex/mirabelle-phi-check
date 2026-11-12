/**
 * Turns the text boxes found on each slice into a few regions for the curator.
 *
 * A label stays in one place through a series, so the same box on 57 slices is
 * one thing to look at, not 57. Text that stays put is also far more likely to
 * be real than a chance arrangement on one slice.
 */

// Boxes this much alike belong to one region.
const MIN_OVERLAP = 0.5;
// Seen on this many slices, a region counts as much more likely.
const STEADY_SLICES = 3;
const STEADY_BONUS = 0.1;
export const LIKELY_SCORE = 0.85;
// A steady region's boxes fill at least this much of their union.
const MIN_STEADY_FILL = 0.6;
const MIN_STEADY_PRESENCE = 0.6;
// Series at least this long can afford to drop one-off hits.
const MIN_SERIES_FOR_OUTLIERS = 6;
const MIN_LONE_HIT_SCORE = 0.8;
// A burned-in label is on at least this share of its series.
const MIN_SERIES_SHARE_OF_LABEL = 0.5;
// More regions than this and the rest are noise: they share one row in the list.
const MAX_LISTED_REGIONS = 12;
const ID_CELL = 32;
// Regions closer than this many text heights are read as one block.
const NEIGHBOUR_MARGIN_HEIGHTS = 1.5;
// Pieces of one label show within this many slices of each other, and the box
// round both regions is at most this many times the two boxes seen there.
const MAX_SLICES_APART = 1;
const MAX_JOINED_GROWTH = 2.2;

const THIRDS = [
  ["top", "middle", "bottom"],
  ["left", "center", "right"],
];

// How alike two boxes are. Measured against the smaller, so a slice where only
// part of a label was picked up still joins the label's region.
function overlapRatio(a, b) {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  if (width <= 0 || height <= 0) return 0;
  const smaller = Math.min(a.width * a.height, b.width * b.height);
  return (width * height) / smaller;
}

function unionBox(a, b) {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}

const areaOf = (box) => box.width * box.height;

// Where a region's label is, for a new box to be held against. A label's region
// is hardly bigger than the largest box any one slice gave of it, and then it's
// the whole region: a slice that caught one line of a block still belongs. A
// region that has spread past that isn't one label, and only the box of its
// latest slice counts (slices are taken in order), or it would grow with each
// box it took until it took any box at all.
function placeOf(region) {
  const isOneLabel =
    areaOf(region.box) <= MAX_JOINED_GROWTH * region.largestArea;
  return isOneLabel ? region.box : region.latestBox;
}

// What only a soft-lettering look found (softLettering.js) is kept to regions
// of its own, since each has to be read before it counts: joined to a region
// the ordinary looks found, it would pass unread, or change what that one reads
// as.
const isSoft = ({ softRadius }) => softRadius !== undefined;

function bestRegionFor(box, regions) {
  let best = null;
  let bestOverlap = MIN_OVERLAP;
  for (const region of regions) {
    if (isSoft(region.latestBox) !== isSoft(box)) continue;
    const overlap = overlapRatio(box, placeOf(region));
    if (overlap >= bestOverlap) {
      best = region;
      bestOverlap = overlap;
    }
  }
  return best;
}

function addToRegion(region, sliceIndex, imageId, box) {
  region.box = unionBox(region.box, box);
  const onSameSlice = region.sliceBoxes.get(sliceIndex);
  region.sliceBoxes.set(
    sliceIndex,
    onSameSlice ? unionBoxWithScore(onSameSlice, box) : box,
  );
  region.imageIdBySlice.set(sliceIndex, imageId);
  region.latestBox = region.sliceBoxes.get(sliceIndex);
  region.largestArea = Math.max(region.largestArea, areaOf(region.latestBox));
  if (box.score > region.topScore) {
    region.topScore = box.score;
    region.bestSlice = sliceIndex;
  }
}

function newRegion(sliceIndex, imageId, box) {
  return {
    box: { x: box.x, y: box.y, width: box.width, height: box.height },
    latestBox: box,
    largestArea: areaOf(box),
    sliceBoxes: new Map([[sliceIndex, box]]),
    imageIdBySlice: new Map([[sliceIndex, imageId]]),
    topScore: box.score,
    bestSlice: sliceIndex,
  };
}

function boxesAdjoin(a, b) {
  const margin = NEIGHBOUR_MARGIN_HEIGHTS * Math.min(a.height, b.height);
  return (
    a.x - margin <= b.x + b.width &&
    b.x - margin <= a.x + a.width &&
    a.y - margin <= b.y + b.height &&
    b.y - margin <= a.y + a.height
  );
}

// Two regions are pieces of one label when, on one slice or on two next to each
// other, their boxes adjoin and between them fill most of the box round both
// regions: two words on a row, or two lines of a block. Look-alikes scattered
// through a long series lie near each other only once they're all laid on one
// plane, and joining those up, each to the next, ends in a region the size of
// the patient.
function regionsAdjoin(a, b) {
  if (isSoft(a.latestBox) || isSoft(b.latestBox)) return false;
  const joinedArea = areaOf(unionBox(a.box, b.box));
  for (const [slice, boxA] of a.sliceBoxes) {
    for (
      let near = slice - MAX_SLICES_APART;
      near <= slice + MAX_SLICES_APART;
      near += 1
    ) {
      const boxB = b.sliceBoxes.get(near);
      if (
        boxB &&
        boxesAdjoin(boxA, boxB) &&
        joinedArea <= MAX_JOINED_GROWTH * (areaOf(boxA) + areaOf(boxB))
      ) {
        return true;
      }
    }
  }
  return false;
}

function absorbRegion(region, other) {
  region.box = unionBox(region.box, other.box);
  other.sliceBoxes.forEach((box, slice) => {
    const current = region.sliceBoxes.get(slice);
    region.sliceBoxes.set(
      slice,
      current ? unionBoxWithScore(current, box) : box,
    );
    region.imageIdBySlice.set(slice, other.imageIdBySlice.get(slice));
  });
  if (other.topScore > region.topScore) {
    region.topScore = other.topScore;
    region.bestSlice = other.bestSlice;
  }
}

// Two boxes of one region on one slice. Soft boxes only ever meet soft ones.
function unionBoxWithScore(a, b) {
  return {
    ...unionBox(a, b),
    score: Math.max(a.score, b.score),
    isDrawn: a.isDrawn || b.isDrawn,
    onAnatomy: a.onAnatomy && b.onAnatomy,
    softRadius: isSoft(a) ? Math.max(a.softRadius, b.softRadius) : undefined,
  };
}

// One slice can catch the first word of a label and the next its second, which
// leaves two regions for the one thing the curator has to look at.
function mergeAdjoining(regions) {
  const merged = [];
  for (const region of regions) {
    const neighbour = merged.find((other) => regionsAdjoin(other, region));
    if (neighbour) absorbRegion(neighbour, region);
    else merged.push(region);
  }
  return merged.length < regions.length ? mergeAdjoining(merged) : merged;
}

const boxesOf = (region) => [...region.sliceBoxes.values()];

// A label stays put, so its slices' boxes nearly fill their union. Anatomy that
// looks like text on several slices drifts from slice to slice.
function staysInPlace(region) {
  const boxes = boxesOf(region);
  if (boxes.length < STEADY_SLICES) return false;
  const area = (box) => box.width * box.height;
  const typicalArea =
    boxes.reduce((sum, box) => sum + area(box), 0) / boxes.length;
  return typicalArea / area(region.box) >= MIN_STEADY_FILL;
}

// It also shows on nearly every slice it spans. A chance look-alike comes and goes.
function showsOnMostSlices(region) {
  const slices = [...region.sliceBoxes.keys()];
  const span = Math.max(...slices) - Math.min(...slices) + 1;
  return (
    slices.length >= STEADY_SLICES &&
    slices.length / span >= MIN_STEADY_PRESENCE
  );
}

function isSteady(region) {
  return staysInPlace(region) && showsOnMostSlices(region);
}

function regionScore(region) {
  return Math.min(region.topScore + (isSteady(region) ? STEADY_BONUS : 0), 1);
}

// In a long series, a hit at a low score on a slice or two, or one that comes and
// goes and moves about, is the detector's chance error: on hundreds of slices, even
// rare arrangements happen. Real text on one slice scores well, whether it's over
// the patient or not, so the score alone decides. Text that keeps its place, or
// shows on most of its slices, stays, whatever was merged into its region. On the
// validation slices all the false boxes were under this bar, and 97% of found text
// over it; on the held-out test set, 3 of the 13 false boxes on CT weren't.
function isOutlier(region, sliceTotal) {
  if (
    sliceTotal < MIN_SERIES_FOR_OUTLIERS ||
    staysInPlace(region) ||
    showsOnMostSlices(region)
  ) {
    return false;
  }
  const isProven = boxesOf(region).some((box) => box.isDrawn);
  return !isProven && region.topScore < MIN_LONE_HIT_SCORE;
}

/**
 * Whether a region is a look-alike rather than text: part of the patient or the
 * scanner table that the detector took for a line of characters, as it does the
 * table on many CTs. The reader's verdict decides only when nothing else speaks
 * for it as text: its pixels aren't drawn, it lies on the patient, where
 * burned-in text seldom goes, and it's missing from most of the series, unlike
 * a label.
 *
 * @param {object} finding from textFindings
 * @param {string} [kind] what textReading made of it
 * @param {number} sliceTotal
 * @returns {boolean}
 */
export function isUnreadableLookAlike(finding, kind, sliceTotal) {
  if (kind !== "unreadable" || sliceTotal < MIN_SERIES_FOR_OUTLIERS) {
    return false;
  }
  const isOnFewSlices =
    finding.sliceIndices.length < MIN_SERIES_SHARE_OF_LABEL * sliceTotal;
  return (
    isOnFewSlices &&
    [...finding.sliceBoxes.values()].every(
      (box) => box.onAnatomy && !box.isDrawn,
    )
  );
}

/**
 * Whether a region is one that only the soft-lettering looks found and the
 * reader hasn't made out. Those looks take noise and fine anatomy for lettering
 * on one picture in three, so what they find is text only once it's been read
 * as a word (softLettering.js).
 *
 * @param {object} finding from textFindings
 * @param {string} [kind] what textReading made of it, if it's been read
 * @returns {boolean}
 */
export function isUnreadSoftText(finding, kind) {
  return (
    finding.softRadius !== undefined && kind !== "everyday" && kind !== "other"
  );
}

/**
 * Where a box sits, in words: "top left".
 *
 * @param {{x: number, y: number, width: number, height: number}} box
 * @param {{width: number, height: number}} size the image's size
 * @returns {string}
 */
export function describeLocation(box, size) {
  const third = (center, length) =>
    Math.min(Math.floor((center / length) * 3), 2);
  const row = THIRDS[0][third(box.y + box.height / 2, size.height)];
  const column = THIRDS[1][third(box.x + box.width / 2, size.width)];
  if (row === "middle" && column === "center") return "center";
  if (row === "middle") return column;
  if (column === "center") return row;
  return `${row} ${column}`;
}

// "1–3, 7, 9–12", from slice indices counted from 0.
function describeSliceRuns(sliceIndices) {
  const runs = [];
  for (const index of sliceIndices) {
    const number = index + 1;
    const run = runs[runs.length - 1];
    if (run && run[1] === number - 1) run[1] = number;
    else runs.push([number, number]);
  }
  const shown = runs
    .slice(0, 4)
    .map(([from, to]) => (from === to ? `${from}` : `${from}–${to}`));
  return runs.length > 4 ? `${shown.join(", ")}…` : shown.join(", ");
}

/**
 * Words for a set of slices: "Slices 1–57" or "All 57 slices".
 *
 * @param {number[]} sliceIndices sorted, counted from 0
 * @param {number} sliceTotal
 * @returns {string}
 */
export function describeSlices(sliceIndices, sliceTotal) {
  if (sliceIndices.length === sliceTotal && sliceTotal > 1) {
    return `All ${sliceTotal.toLocaleString()} slices`;
  }
  const noun = sliceIndices.length === 1 ? "Slice" : "Slices";
  return `${noun} ${describeSliceRuns(sliceIndices)}`;
}

// From where the region is, coarsely, so it keeps its id as more slices are
// scanned and its box grows a little. Saved decisions match on the box instead:
// see phiDecisions.
function regionId({ box }, usedIds) {
  const column = Math.round((box.x + box.width / 2) / ID_CELL);
  const row = Math.round((box.y + box.height / 2) / ID_CELL);
  const base = `text:${column}:${row}`;
  const count = usedIds.get(base) ?? 0;
  usedIds.set(base, count + 1);
  return count === 0 ? base : `${base}:${count}`;
}

// What a reading of a region is filed under: the very box that was read. An id
// says only roughly where a region is, and two regions close together can
// swap ids as more slices come in, which mustn't hand one's reading to the
// other.
function readingKeyOf(imageId, { x, y, width, height }) {
  return `${imageId}#${[x, y, width, height].map(Math.round).join(",")}`;
}

function regionFinding(region, imageSize, sliceTotal, usedIds) {
  const bestImageId = region.imageIdBySlice.get(region.bestSlice);
  const bestBox = region.sliceBoxes.get(region.bestSlice);
  const sliceIndices = [...region.sliceBoxes.keys()].sort((a, b) => a - b);
  const score = regionScore(region);
  const location = imageSize ? describeLocation(region.box, imageSize) : "";
  const slices = describeSlices(sliceIndices, sliceTotal);
  return {
    id: regionId(region, usedIds),
    source: "image",
    kind: "burned-in-text",
    severity: score >= LIKELY_SCORE ? "likely" : "possible",
    title: "Burned-in text",
    detail: location ? `${slices} · ${location}` : slices,
    score,
    box: region.box,
    sliceIndices,
    sliceBoxes: region.sliceBoxes,
    bestSlice: region.bestSlice,
    bestImageId,
    bestBox,
    readingKey: readingKeyOf(bestImageId, bestBox),
    // Set on what only a soft-lettering look found: the radius it was found at.
    softRadius: bestBox.softRadius,
  };
}

// Regions past the listed ones are lumped into one row, which still jumps to and
// marks each of them.
function restFinding(regions, sliceTotal) {
  const sliceIndices = [
    ...new Set(regions.flatMap((r) => [...r.sliceIndices])),
  ].sort((a, b) => a - b);
  const sliceBoxes = new Map();
  regions.forEach((region) => {
    region.sliceBoxes.forEach((box, slice) => {
      if (!sliceBoxes.has(slice)) sliceBoxes.set(slice, box);
    });
  });
  const best = regions[0];
  return {
    ...best,
    id: "text:rest",
    severity: "possible",
    title: `${regions.length} more possible text spots`,
    detail: describeSlices(sliceIndices, sliceTotal),
    sliceIndices,
    sliceBoxes,
    // The auto-mask mode needs a box for each of them, not one for the row.
    restRegions: regions,
  };
}

/**
 * Regions of burned-in text across an exam.
 *
 * @param {Iterable<{imageId: string, sliceIndex: number, boxes: object[]}>} slices
 *   in any order
 * @param {{width: number, height: number} | null} imageSize
 * @param {number} sliceTotal
 * @returns {object[]} a finding for every region, the likeliest first
 */
export function textFindings(slices, imageSize, sliceTotal) {
  const ordered = [...slices].sort((a, b) => a.sliceIndex - b.sliceIndex);
  const regions = [];
  for (const { imageId, sliceIndex, boxes } of ordered) {
    for (const box of boxes) {
      const region = bestRegionFor(box, regions);
      if (region) addToRegion(region, sliceIndex, imageId, box);
      else regions.push(newRegion(sliceIndex, imageId, box));
    }
  }
  const usedIds = new Map();
  return mergeAdjoining(regions)
    .filter((region) => !isOutlier(region, sliceTotal))
    .sort((a, b) => regionScore(b) - regionScore(a))
    .map((region) => regionFinding(region, imageSize, sliceTotal, usedIds));
}

/**
 * The regions as the curator's list has them: the likeliest, and one row for
 * the rest when there are more than a list can usefully hold. It's done after
 * the reader has had its say (isUnreadableLookAlike), so the row holds only
 * what's still standing.
 *
 * @param {object[]} findings from textFindings, the likeliest first
 * @param {number} sliceTotal
 * @returns {object[]}
 */
export function withRestLumped(findings, sliceTotal) {
  if (findings.length <= MAX_LISTED_REGIONS) return findings;
  const listed = findings.slice(0, MAX_LISTED_REGIONS - 1);
  return [
    ...listed,
    restFinding(findings.slice(MAX_LISTED_REGIONS - 1), sliceTotal),
  ];
}
