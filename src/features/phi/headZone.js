/**
 * Finds where a face could be in a volume, for "this scan could show a face".
 *
 * A 3D rendering of a head scan can reconstruct the patient's face, so it needs
 * a look even if every slice looks clean. There's no reading of the face here,
 * only geometry: going down from the top of the body, the first stretch whose
 * cross-section is the width and depth of a head. The front of that stretch,
 * below the forehead, is where a face would be. On CT, bone closed round brain in
 * that stretch also says it's a head, whatever the header calls it. A PET with no
 * such stretch is looked at again, its body cut at its typical uptake, and then a
 * stretch has to show a hot brain near its top. A CT whose stretch shows no head
 * (or that has none) is looked at for a skull across the whole top of its body: a
 * head bent far forward is cut with the shoulders or the chest.
 */

// A head's outline in millimetres, generously, children included.
const HEAD_WIDTH_MM = [90, 230];
const HEAD_DEPTH_MM = [100, 280];
// Shorter than this isn't enough head to show a face.
const MIN_RUN_MM = 60;
const MAX_RUN_MM = 280;
// Smaller than this is a hand or stray signal, not the top of a head.
const MIN_AREA_MM2 = 2000;
// A body's cross-section fills about three quarters of its bounding box. A
// cradle's shell, a mask's mesh or a ring of padding fills far less of its own.
const MIN_FILL = 0.35;
// Arms raised against a head, as for PET: where an arm meets the head the outline
// is at most this share of the head's depth, and an arm is this share at most.
const MAX_DIP_SHARE = 0.5;
const MAX_ARM_SHARE = 0.7;
// The outline has to rise again by this much past a dip for an arm to be there.
const MIN_ARM_RISE_MM = 10;
// Raised arms or hands are no deeper than this, front to back. Arms lying round
// the top of a head, about as deep as it is there, leave few of the body's columns
// deeper than an arm: at most this share. Most of a chest's are.
const MAX_ARM_DEPTH_MM = 120;
const MAX_DEEP_COLUMN_SHARE = 0.4;
// A head between arms is no more than this wider on a side than the head level
// above it, counting columns at least SOLID_SHARE as deep as its deepest (a sliver
// of arm left on its side doesn't count).
const MAX_WIDENING_MM = 15;
const SOLID_SHARE = 0.25;
// Seen past raised arms, the top of a head is at most this share of the area of
// a head level within DOME_MM below it: a head grows below its top, even one that
// arms lying on it hide. A body cut off flat is widest at its top.
const MAX_CROWN_SHARE = 0.95;
const DOME_MM = 50;
// Raised arms or hands reach at least this far above the top of a head.
const MIN_ARMS_ABOVE_MM = 40;
// A scan from the crown that stops short of this can't reach the eyes.
const MIN_REACH_BELOW_CROWN_MM = 90;
// How far below the crown a face starts and ends.
const FACE_TOP_BELOW_CROWN_MM = 60;
const FACE_BOTTOM_BELOW_CROWN_MM = 240;
// Sampled at about this many points across the volume's longest side.
const GRID_SIDE = 96;
const CT_AIR_CUTOFF = -300;
// A PET is looked at again when that finds no head, cut at the body's typical
// uptake (see petUptake). A volume with no modality (a NIfTI's) is looked at again
// too when it's at least this wide each way, as a PET is across the scanner's
// bore: an MR rarely is, and a CT shows its air.
const MIN_PET_FIELD_MM = 500;
// The typical uptake is read from about this many of the grid's cells, spread
// evenly, so a fine grid costs no more than a coarse one.
const UPTAKE_SAMPLES = 16384;
// A head on FDG PET shows its brain near its top: within BRAIN_MM of the run's
// first level, a level with at least this share of the head's cells over HOT_UPTAKE
// times the typical uptake. Raised arms, legs and a body without its head show no
// such level.
const HOT_UPTAKE = 3;
const MIN_HOT_SHARE = 0.6;
const BRAIN_MM = 60;
// On a PET whose brain is faint, hot organs (a liver, the kidneys) can be the only
// thing the first search sees, and they're the size of a head. With this much trunk
// above it, a stretch isn't a head.
const MIN_TRUNK_ABOVE_MM = 60;
// To see the trunk beside organs that hot, the body is looked for from this share of
// the hottest uptake up, not petUptake's usual one. Only when the PET says it's
// attenuation-corrected: otherwise the haze round the body is as bright.
const FAINT_BODY_SHARE = 0.01;
// Where the body, cut low, is wider than a head, a stretch starts only where it
// spans at least this share of that body's depth.
const MIN_HEAD_DEPTH_IN_BODY = 0.6;
// Nor does it start where the body, cut low, is two bodies alike in size, the
// second at least this share of the first: two thighs. Arms beside a head are
// far smaller than it.
const MIN_TWIN_SHARE = 0.5;
// Nor where that body is wider than a head and the stretch's middle is further
// than this share of its width from the body's middle: a head is in the middle,
// between raised arms, and a thigh joined to the other is to one side.
const MAX_OFF_MIDDLE_SHARE = 0.25;
// When that finds no head, a PET that isn't attenuation-corrected (NAC), whose
// raised arms and haze join its head, is looked at from its brain (an
// attenuation-corrected one isn't: there a hot liver, lesion or bladder below
// the scan's top can pass for a brain): within BRAIN_MM of the top of the body, a blob over
// BRAIN_UPTAKE times the typical uptake, at least MIN_BRAIN_MM2 large and the
// size of a head. The head is then read only within HEAD_ROUND_BRAIN_MM of the
// brain each side, where the arms are left out, and the body has to go on for
// a head's length below the brain: a bed over a hot heart doesn't.
const BRAIN_UPTAKE = 4;
const MIN_BRAIN_MM2 = 8000;
const HEAD_ROUND_BRAIN_MM = 40;
// There, the brain spans at least this share of the head's depth: a bladder
// spans less of its pelvis's.
const MIN_BRAIN_DEPTH_IN_HEAD = 0.6;
// A skull on CT: bone closed round brain, as large as the inside of a head. Low
// in the skull, where the skull base splits it, the brain's compartments are less
// deep than that, but still wider and larger than a knee's bone or a pelvis. A
// chest closes round air.
const CT_BONE_CUTOFF = 300;
const MIN_SKULL_INSIDE_MM2 = 6000;
const MIN_SKULL_INSIDE_WIDTH_MM = 85;
const MIN_SKULL_INSIDE_DEPTH_MM = 70;
const BRAIN_HU = [-30, 100];
const MIN_BRAIN_SHARE = 0.6;
// A skull lies under the scalp. A cast closed round a limb or a child's hips is
// the body's surface instead, with air just outside it nearly all round. Of the
// cells just outside the bone, at most this share can be air: a thin scalp read
// about 2 mm apart is missed here and there.
const MAX_BARE_SHARE = 0.5;
// Past the bone, closed-in soft tissue up to this value counts as covered: a
// scalp under a head holder or mask that reads as bone.
const SOFT_MAX_HU = 150;
// Gaps in the bone up to about this wide (two cells, at least) are bridged
// before looking: a child's sutures, say, or a thin vault that reads 2 mm apart
// miss here and there. A rib cage's gaps are wider.
const SKULL_GAP_MM = 4;
// Skull on this much of the head, in one stretch, so an odd level or two of a
// knee or a pelvis doesn't make a head. A stretch carries on over up to 10 mm
// of levels without a ring (runHasSkull says why).
const MIN_SKULL_MM = 40;
const MIN_SKULL_LEVELS = 3;
// The skull check reads the volume itself, about this finely: the grid's cells
// grow with the slice count, and step over a skull a few millimetres thick.
const SKULL_CELL_MM = 2;
const SKULL_LEVEL_MM = 5;
const MAX_SKULL_SAMPLES = 2e6;
// A face on CT without the skull above it (a scan that starts below the vault): the
// maxillary sinuses, read as the skull check reads the run. Two pockets of air the
// head closes in, one each side of the nose, at the front, matched in size and
// depth. Their thin walls are often stepped over, but not the air.
const SINUS_AIR_HU = -500;
const SINUS_MM2 = [60, 3000];
const SINUS_FRONT_SHARE = 0.4;
const SINUS_BACK_SHARE = 0.5;
const SINUS_GAP_MM = [30, 90];
const SINUS_DEPTH_SHARE = 0.08;
const MIN_SINUS_RATIO = 0.3;
// A sinus is walled by bone and bowel gas isn't: at least this share of the cells
// round a pocket have bone within one cell of them.
const MIN_SINUS_BONE_SHARE = 0.3;
// And on both sides of it, front and back: gas over contrast or barium has its
// dense layer on one side only.
const MIN_SINUS_SIDE_SHARE = 0.15;
// Centred on the middle of the face's front, with the nose's air between them, no
// further forward than they are (a larynx sits in front of its pockets).
const MAX_SINUS_OFF_MM = 10;
const MIN_NOSE_MM2 = 20;
const NOSE_OFF_SHARE = 0.25;
const NOSE_FORWARD_SHARE = 0.05;
// On two levels at least, at most one level between, the pair about where it was.
// Bowel gas and lungs go on for longer.
const MIN_SINUS_LEVELS = 2;
const MAX_SINUS_STRETCH_MM = 60;
const SINUS_SHIFT_MM = 10;
const SINUS_GAP_CHANGE_MM = 20;
// Teeth: denser than any bone, an arch across the front of the mouth.
const TOOTH_HU = 2000;
const TEETH_FRONT_SHARE = 0.45;
const MIN_TEETH_MM2 = 16;
const TEETH_SPAN_MM = [20, 70];
const MAX_TEETH_DEPTH_MM = 60;
const MAX_TEETH_FROM_FRONT_MM = 35;
const MAX_TEETH_OFF_MM = 20;
// An arch, not a line, a band or a blob: at least this deep for its span, and filling
// at most this share of its box. Barium in a loop, a coin on edge or contrast in the
// bladder is one of those.
const MIN_ARCH_DEPTH_SHARE = 0.4;
const MAX_ARCH_FILL = 0.6;
// Sinuses alone could be gas in a child's bowel, so they count with teeth below them
// or a skull ring (a level the skull check passes) above them.
const TEETH_BELOW_SINUS_MM = 60;
const RING_ABOVE_SINUS_MM = 100;
// Between a maxillary sinus and the teeth below it lie the palate and the bone the
// teeth are set in: on a level between the two, at least this much bone at the
// front, within this far of the middle. Barium below gas in a child's bowel has
// soft tissue between.
const MIN_PALATE_MM2 = 300;
const PALATE_HALF_WIDTH_MM = 30;
// A head bent far forward, as an elderly or kyphotic patient's can lie, leaves no
// stretch from the top shaped like a head: it's cut with the shoulders or the
// chest, or lies below them. On CT, when the search from the top finds no head
// (no stretch, or one with no skull or face in it), the skull is looked for
// across everything on the levels within this far of the top of the body, where a
// head lies however it's bent.
const BENT_HEAD_SEARCH_MM = 300;
// Read from the front or the side, a head more than that: a skull low in the search
// mustn't be cut open by the end of what's read.
const TURNED_SEARCH_MM = BENT_HEAD_SEARCH_MM + 150;
// Those reads cover the whole body, so they take levels further apart to keep
// their cells fine: a skull's ring is lost between coarse cells.
const TURNED_LEVEL_MM = 10;
const MAX_TURNED_SAMPLES = 4e6;
// A scan can cut the skull off altogether, above the jaw of a head bent forward, and
// still show a face. Teeth are the one part of a face that's unmistakable without
// the rest. Thin dense bone (a rib's or a collarbone's edge) reads as dense as a
// tooth, so what counts is solid: dense all the way across, SOLID_REACH_MM each way.
const TEETH_READ = { levelMm: 2.5, cellMm: 2, maxSamples: 8e6 };
// A stack cut left to right or front to back can have its slices this far apart
// across the body.
const MAX_TEETH_PIXEL_MM = 3;
// Across the body coarser than this, a thin plate of bone can read as solid: lumps as
// long and thin as these aren't teeth. And a scan cutting off the skull has its
// teeth near its top, so the search there goes less deep.
const COARSE_TEETH_PIXEL_MM = 2;
const COARSE_THIN_LONGEST_MM = 15;
const COARSE_THIN_SECOND_MM = 6;
const COARSE_TEETH_SEARCH_MM = 160;
// Teeth count where the body is no wider than this, a head or a neck: at its top, as
// when a scan cuts a head off, or across the teeth themselves, for a head bent down
// between shoulders that reach the top of the scan. A chest holds rib and collarbone
// that can pass for an arch. Across the teeth, the body is read over rows this far
// either way, and goes on over gaps of air up to a mouth's width.
const MAX_TEETH_TOP_WIDTH_MM = 240;
const TEETH_WIDTH_ROWS_MM = 35;
const TEETH_MOUTH_GAP_MM = 30;
// A tooth's density, tried from the highest: enamel reads lower on a smooth low-dose
// CT, and at the lower limits more of the bones nearby pass for teeth and can hide
// them in a larger group.
const TOOTH_PEAKS_HU = [TOOTH_HU, 1500, 1300];
// Under a top wider than a head the bones nearby are more of a risk: not the lowest.
const WIDE_TOP_TOOTH_PEAKS_HU = [TOOTH_HU, 1500];
const SOLID_HU = 1000;
const SOLID_REACH_MM = 2;
// A lump counts when it reaches a tooth's density and is no bigger than a tooth or
// a row of them under a bridge (longest, then the next two sides). Larger is a
// pacemaker, a joint or a clump of contrast.
const TOOTH_LUMP_MAX_MM = [70, 30, 25];
// Larger than this in all is a joint or a large implant, even when it fits those
// sides. Long and thin is the edge of a bone or a shell of metal.
const MAX_TOOTH_LUMP_MM3 = 8000;
const MAX_THIN_LUMP_LONGEST_MM = 30;
const MIN_LONG_LUMP_SECOND_MM = 10;
// At least this many lumps of at least this many solid cells on the read's lattice:
// real teeth. A few specks round one big piece of metal aren't.
const MIN_TOOTH_LUMPS = 4;
const MIN_LUMP_CORES = 4;
// Lumps belong together across this gap: a jaw's two sides, with the front gone.
const TEETH_LINK_MM = 45;
// A lump's place in the arch: one point for each cell of this size it fills.
const TEETH_POINT_MM = 10;
const MIN_TEETH_POINTS = 4;
// The points' spread along their three main directions, standard deviations in mm:
// long, some width, thin.
const TEETH_LONGEST_MM = [12, 40];
const TEETH_MIDDLE_MM = [6, 30];
const MAX_TEETH_SHORTEST_MM = 16;
// An arch is hollow: its centre is the mouth, this far from any of its points.
const MIN_TEETH_HOLLOW_MM = 8;
// A face is within this far of a skull's inside each way across, however the
// head is bent, and from this far above its top ring down to
// FACE_BOTTOM_BELOW_CROWN_MM below it.
const FACE_ROUND_BRAIN_MM = 60;
// Wider when the skull was found read from the front or the side: the head could
// be lying any way round.
const FACE_ROUND_TURNED_BRAIN_MM = 130;

// DICOM body parts that can't include a face. Anything else, or nothing, stays
// open: this field is often wrong or empty.
const NOT_A_HEAD =
  /\b(knee|ankle|foot|hand|wrist|elbow|shoulder|hip|femur|tibia|leg|arm|breast|abdomen|pelvis|chest|lung|heart|lumbar|l-?spine|thoracic|t-?spine|liver|kidney|prostate)\b/i;
// Head words match from the start of a word with no end to it, because DICOM's
// defined terms run words together (HEADNECK, SKULLBASE, CIRCLEOFWILLIS), plurals
// are common (ORBITS, SINUSES), and \b doesn't split HEAD_NECK: "_" is a word
// character to it. Short words keep an end, plurals allowed, so EAR or EYE
// doesn't match inside a longer word. FACE leaves out FACET, a joint of the spine.
const IS_A_HEAD =
  /(?<![a-z])(?:head|brain|skull|face(?!t)|facial|orbit|sinus|neck|cervical|vertex|temporal|mandib|maxill|dental|zygom|sella|pituitar|(?:naso|oro)?pharyn|laryn|parotid|carotid|mouth|scalp|cheek|c[-_ ]?spine|whole[-_ ]?body)|willis|eyelid|(?<![a-z])(?:hn|h&n|wb|iac|tmj|jaw|nose|ear|eye)(?:s|es)?(?![a-z])/i;

function dominantAxis(direction, worldAxis) {
  let best = 0;
  let bestSize = -1;
  for (let axis = 0; axis < 3; axis += 1) {
    const size = Math.abs(direction[axis * 3 + worldAxis]);
    if (size > bestSize) {
      best = axis;
      bestSize = size;
    }
  }
  return { axis: best, sign: Math.sign(direction[best * 3 + worldAxis]) || 1 };
}

// Which voxel axis runs along each patient axis, and which way. Patient space is
// LPS: +x left, +y posterior, +z superior.
export function patientAxes(direction) {
  const superior = dominantAxis(direction, 2);
  const posterior = dominantAxis(direction, 1);
  const left = dominantAxis(direction, 0);
  const taken = new Set([superior.axis, posterior.axis, left.axis]);
  return taken.size === 3 ? { superior, posterior, left } : null;
}

function otsuThreshold(values) {
  let low = Infinity;
  let high = -Infinity;
  for (let i = 0; i < values.length; i += 1) {
    if (values[i] < low) low = values[i];
    if (values[i] > high) high = values[i];
  }
  if (!(high > low)) return null;
  const bins = new Float64Array(256);
  const scale = 255 / (high - low);
  for (let i = 0; i < values.length; i += 1) {
    bins[Math.floor((values[i] - low) * scale)] += 1;
  }
  let sum = 0;
  for (let i = 0; i < 256; i += 1) sum += i * bins[i];
  let sumBelow = 0;
  let weightBelow = 0;
  let bestVariance = -1;
  let bestBin = 0;
  for (let i = 0; i < 256; i += 1) {
    weightBelow += bins[i];
    if (weightBelow === 0) continue;
    const weightAbove = values.length - weightBelow;
    if (weightAbove === 0) break;
    sumBelow += i * bins[i];
    const meanBelow = sumBelow / weightBelow;
    const meanAbove = (sum - sumBelow) / weightAbove;
    const variance = weightBelow * weightAbove * (meanBelow - meanAbove) ** 2;
    if (variance > bestVariance) {
      bestVariance = variance;
      bestBin = i;
    }
  }
  return low + bestBin / scale;
}

// Air is about -1000 on CT, so a fixed cutoff finds the skin. On anything else
// tissue has no fixed value, and Otsu's split is halved to take in dim tissue
// around bright organs (a brain on PET, say).
function bodyThreshold(values) {
  let lowest = Infinity;
  for (let i = 0; i < values.length; i += 1) {
    if (values[i] < lowest) lowest = values[i];
  }
  if (lowest < -500) return CT_AIR_CUTOFF;
  const split = otsuThreshold(values);
  return split === null ? null : lowest + (split - lowest) / 2;
}

// The middle of the values in `sorted` (ascending) above `cut`, or null.
function medianAbove(sorted, cut) {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sorted[middle] > cut) high = middle;
    else low = middle + 1;
  }
  if (low === sorted.length) return null;
  return sorted[low + Math.floor((sorted.length - 1 - low) / 2)];
}

// A PET's typical uptake and its body: the typical uptake is the median of the
// cells above a quarter of the median of those above 5% of the 99.9th percentile,
// and the body is the cells above a quarter of the lower of the two medians (a hot
// heart or brain can lift the first above the rest of the body). Air, scatter and
// noise sit far below either, and the few hot organs barely move a median. Half of
// Otsu's split can't be trusted on PET: the haze round a body that isn't
// attenuation-corrected pulls it down into the haze, negative values put it below
// zero, and a hot brain or bladder lifts it above the rest of the body. Cells that
// aren't finite numbers are left out. Null when there's no body. `floorShare` is
// that 5%.
function petUptake(grid, floorShare = 0.05) {
  const { values, size } = grid;
  const step = Math.max(
    1,
    Math.ceil(Math.cbrt(values.length / UPTAKE_SAMPLES)),
  );
  const counts = size.map((length) => Math.ceil(length / step));
  const sample = new Float32Array(counts[0] * counts[1] * counts[2]);
  let n = 0;
  for (let k = 0; k < size[2]; k += step) {
    for (let j = 0; j < size[1]; j += step) {
      for (let i = 0; i < size[0]; i += step) {
        const value = values[(k * size[1] + j) * size[0] + i];
        if (Number.isFinite(value)) {
          sample[n] = value;
          n += 1;
        }
      }
    }
  }
  if (n === 0) return null;
  const finite = sample.subarray(0, n).sort();
  const top = finite[Math.floor(0.999 * (n - 1))];
  if (!(top > 0)) return null;
  const bright = medianAbove(finite, floorShare * top);
  if (bright === null) return null;
  const typical = medianAbove(finite, 0.25 * bright);
  const body = 0.25 * Math.min(bright, typical);
  if (!(typical > 0 && Number.isFinite(typical) && body > 0)) return null;
  return { body, typical };
}

// Whether a volume off the CT path is a PET: its header says so, or it names no
// modality and its field of view is a PET's across both of its axes in the
// patient's cross-section. A PET cut front to back can be shallower than that.
function isPet(modality, dimensions, spacing, axes) {
  if (modality === "PT") return true;
  if (modality) return false;
  const fieldMm = (axis) => dimensions[axis] * spacing[axis];
  return (
    fieldMm(axes.left.axis) >= MIN_PET_FIELD_MM &&
    fieldMm(axes.posterior.axis) >= MIN_PET_FIELD_MM
  );
}

// The mask with one cell taken off its outline and put back (an opening). Shells,
// mesh and walls one or two cells thick, such as a cradle, a mask or a couch's
// skin, are gone, so they no longer join the head to what it lies in. Anything
// thicker keeps its shape.
function openMask(mask, width, height) {
  const opened = new Uint8Array(mask.length);
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const at = y * width + x;
      if (
        mask[at] &&
        mask[at - 1] &&
        mask[at + 1] &&
        mask[at - width] &&
        mask[at + width]
      ) {
        opened[at] = 1;
        opened[at - 1] = 1;
        opened[at + 1] = 1;
        opened[at - width] = 1;
        opened[at + width] = 1;
      }
    }
  }
  return opened;
}

// Numbers the connected blobs of a mask from 1, cell by cell.
function labelBlobs(mask, width, height) {
  const labels = new Int32Array(mask.length);
  const stack = new Int32Array(mask.length);
  let count = 0;
  for (let start = 0; start < mask.length; start += 1) {
    if (!mask[start] || labels[start]) continue;
    count += 1;
    labels[start] = count;
    stack[0] = start;
    let size = 1;
    while (size > 0) {
      size -= 1;
      const at = stack[size];
      const x = at % width;
      const y = (at - x) / width;
      const neighbours = [
        x > 0 ? at - 1 : -1,
        x < width - 1 ? at + 1 : -1,
        y > 0 ? at - width : -1,
        y < height - 1 ? at + width : -1,
      ];
      for (const next of neighbours) {
        if (next >= 0 && mask[next] && !labels[next]) {
          labels[next] = count;
          stack[size] = next;
          size += 1;
        }
      }
    }
  }
  return { labels, count };
}

function addCell(blob, x, y) {
  blob.area += 1;
  if (x < blob.x0) blob.x0 = x;
  if (x > blob.x1) blob.x1 = x;
  if (y < blob.y0) blob.y0 = y;
  if (y > blob.y1) blob.y1 = y;
}

// The opened mask's blobs, each measured on the mask's own cells within one cell
// of it. The opening rounds off a head's outline and can take its nose, which
// would shrink the face box; this puts them back, along with at most one cell of
// whatever touched the head.
function blobsOf(mask, width, height) {
  const { labels, count } = labelBlobs(
    openMask(mask, width, height),
    width,
    height,
  );
  const blobs = Array.from({ length: count }, () => ({
    area: 0,
    x0: width,
    x1: 0,
    y0: height,
    y1: 0,
  }));
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = y * width + x;
      if (!mask[at]) continue;
      if (labels[at]) {
        addCell(blobs[labels[at] - 1], x, y);
        continue;
      }
      // A cell the opening took goes to each blob beside it, once.
      const left = x > 0 ? labels[at - 1] : 0;
      const right = x < width - 1 ? labels[at + 1] : 0;
      const up = y > 0 ? labels[at - width] : 0;
      const down = y < height - 1 ? labels[at + width] : 0;
      if (left) addCell(blobs[left - 1], x, y);
      if (right && right !== left) addCell(blobs[right - 1], x, y);
      if (up && up !== left && up !== right) addCell(blobs[up - 1], x, y);
      if (down && down !== left && down !== right && down !== up) {
        addCell(blobs[down - 1], x, y);
      }
    }
  }
  return blobs;
}

const inRange = (value, [low, high]) => value >= low && value <= high;

function strideFor(dimensions) {
  return Math.max(1, Math.round(Math.max(...dimensions) / GRID_SIDE));
}

/**
 * Samples a volume on a coarse grid into one flat array.
 *
 * @param {(i: number, j: number, k: number) => number} valueAt
 * @param {number[]} dimensions
 * @returns {{values: Float32Array, size: number[], stride: number}}
 */
export function sampleVolume(valueAt, dimensions) {
  const stride = strideFor(dimensions);
  const size = dimensions.map((length) => Math.ceil(length / stride));
  const values = new Float32Array(size[0] * size[1] * size[2]);
  let out = 0;
  for (let k = 0; k < size[2]; k += 1) {
    for (let j = 0; j < size[1]; j += 1) {
      for (let i = 0; i < size[0]; i += 1) {
        values[out] = valueAt(i * stride, j * stride, k * stride);
        out += 1;
      }
    }
  }
  return { values, size, stride };
}

// One cross-section's foreground, read across the left and posterior axes, as a
// mask `width` cells wide.
function crossSectionMask(grid, axes, level, threshold) {
  const { values, size } = grid;
  const { superior, posterior, left } = axes;
  const width = size[left.axis];
  const height = size[posterior.axis];
  const strides = [1, size[0], size[0] * size[1]];
  const mask = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at =
        level * strides[superior.axis] +
        y * strides[posterior.axis] +
        x * strides[left.axis];
      if (values[at] > threshold) mask[y * width + x] = 1;
    }
  }
  return { mask, width, height };
}

const widerThanHead = (reading) =>
  reading.widthMm > HEAD_WIDTH_MM[1] || reading.depthMm > HEAD_DEPTH_MM[1];

const fillOf = (blob) =>
  blob.area / ((blob.x1 - blob.x0 + 1) * (blob.y1 - blob.y0 + 1));

// A cross-section of a body is solid, and has depth when it's wider than a head.
// A cradle's shell is mostly empty, and a couch or a baseplate is wide and flat:
// neither is the top of a body, however big.
const isBody = (reading) =>
  fillOf(reading) >= MIN_FILL &&
  !(widerThanHead(reading) && reading.depthMm < HEAD_DEPTH_MM[0]);

const measure = (blob, cellWidth, cellDepth) => ({
  ...blob,
  widthMm: (blob.x1 - blob.x0 + 1) * cellWidth,
  depthMm: (blob.y1 - blob.y0 + 1) * cellDepth,
  areaMm2: blob.area * cellWidth * cellDepth,
});

// How many of a blob's cells each of its columns holds, left to right.
function columnDepths(blob, label, labels, width) {
  const depths = new Int32Array(blob.x1 - blob.x0 + 1);
  for (let y = blob.y0; y <= blob.y1; y += 1) {
    for (let x = blob.x0; x <= blob.x1; x += 1) {
      if (labels[y * width + x] === label) depths[x - blob.x0] += 1;
    }
  }
  return depths;
}

// From the deepest column toward one side: once the outline is down to
// MAX_DIP_SHARE of that column, its shallowest column before it rises again into
// an arm no deeper than MAX_ARM_SHARE of it. -1 when it doesn't rise (the side of
// a chest, say) or rises into something as deep as a head.
function dipToward(depths, peak, step, minRise) {
  let dip = -1;
  for (let x = peak + step; x >= 0 && x < depths.length; x += step) {
    if (dip < 0) {
      if (depths[x] <= MAX_DIP_SHARE * depths[peak]) dip = x;
    } else if (depths[x] < depths[dip]) {
      dip = x;
    } else if (depths[x] >= depths[dip] + minRise) {
      let arm = 0;
      for (let a = x; a >= 0 && a < depths.length; a += step) {
        arm = Math.max(arm, depths[a]);
      }
      return arm <= MAX_ARM_SHARE * depths[peak] ? dip : -1;
    }
  }
  return -1;
}

// A body wider than a head can be a head with the arms raised against it, as for
// PET: deepest in the middle, it dips where each arm meets it. Its middle, cut at
// the dips, or null when it doesn't dip. `label` is the body's in `labels`, and
// `depths` its column depths.
function headBetweenArms(body, label, labels, width, depths, cell) {
  const [cellWidth, cellDepth] = cell;
  let peak = 0;
  const middle = (depths.length - 1) / 2;
  for (let x = 1; x < depths.length; x += 1) {
    const deeper = depths[x] > depths[peak];
    const asDeepNearer =
      depths[x] === depths[peak] &&
      Math.abs(x - middle) < Math.abs(peak - middle);
    if (deeper || asDeepNearer) peak = x;
  }
  const minRise = Math.ceil(MIN_ARM_RISE_MM / cellDepth);
  const left = dipToward(depths, peak, -1, minRise);
  const right = dipToward(depths, peak, 1, minRise);
  if (left < 0 && right < 0) return null;
  const head = { area: 0, x0: width, x1: 0, y0: Infinity, y1: 0 };
  const from = left < 0 ? 0 : left + 1;
  const to = right < 0 ? depths.length - 1 : right - 1;
  for (let y = body.y0; y <= body.y1; y += 1) {
    for (let x = body.x0 + from; x <= body.x0 + to; x += 1) {
      if (labels[y * width + x] === label) addCell(head, x, y);
    }
  }
  if (head.area === 0) return null;
  let solidFrom = peak;
  let solidTo = peak;
  for (let x = from; x <= to; x += 1) {
    if (depths[x] >= SOLID_SHARE * depths[peak]) {
      solidFrom = Math.min(solidFrom, x);
      solidTo = Math.max(solidTo, x);
    }
  }
  return {
    ...measure(head, cellWidth, cellDepth),
    solidX0: body.x0 + solidFrom,
    solidX1: body.x0 + solidTo,
    betweenArms: true,
  };
}

// One level's body: its largest blob that's shaped like one, or null. When that's
// wider than a head and `isHead` is given (on CT), the head between raised arms in
// it if `isHead` takes it, or else the body, marked `ofArms` when raised arms could
// make it that wide: it's no deeper than arms are, or it's arms round the top of a
// head.
function readLevel(grid, axes, level, threshold, spacing, isHead = null) {
  const { mask, width, height } = crossSectionMask(
    grid,
    axes,
    level,
    threshold,
  );
  const cellWidth = spacing[axes.left.axis] * grid.stride;
  const cellDepth = spacing[axes.posterior.axis] * grid.stride;
  let body = null;
  let label = 0;
  blobsOf(mask, width, height).forEach((blob, index) => {
    const reading = measure(blob, cellWidth, cellDepth);
    if (isBody(reading) && (!body || reading.area > body.area)) {
      body = reading;
      label = index + 1;
    }
  });
  if (!body || !isHead || !widerThanHead(body)) return body;
  // The opened mask's blobs, numbered as blobsOf numbered them.
  const { labels } = labelBlobs(openMask(mask, width, height), width, height);
  const depths = columnDepths(body, label, labels, width);
  const cell = [cellWidth, cellDepth];
  const head = headBetweenArms(body, label, labels, width, depths, cell);
  if (head && isHead(head)) return head;
  const deepest = Math.max(...depths);
  const deep = depths.filter((depth) => depth >= MAX_ARM_SHARE * deepest);
  const ofArms =
    deepest * cellDepth <= MAX_ARM_DEPTH_MM ||
    deep.length <= MAX_DEEP_COLUMN_SHARE * depths.length;
  return { ...body, ofArms };
}

const looksLikeHead = (reading) =>
  reading &&
  inRange(reading.widthMm, HEAD_WIDTH_MM) &&
  inRange(reading.depthMm, HEAD_DEPTH_MM);

// Whether a level's body holds the one above it, give or take a cell: the top of
// a head widens downward. Hands or arms above a head don't fit in it.
const holds = (reading, above) =>
  reading.x0 <= above.x0 + 1 &&
  reading.x1 >= above.x1 - 1 &&
  reading.y0 <= above.y0 + 1 &&
  reading.y1 >= above.y1 - 1;

// When the middle of a body between arms is a head. In a run of head levels it has
// to carry on the level above it, widening by MAX_WIDENING_MM a side at most.
// Before the run it has to be as deep as it's wide, as the top of a head is (a
// child's chest isn't), below a crown in view: what's cut off at the top of a scan
// is too often a chest between its shoulders.
function headCheck(above, crownInView, cellWidth) {
  if (above) {
    const slack = Math.max(1, Math.round(MAX_WIDENING_MM / cellWidth));
    return (head) =>
      head.solidX0 >= above.x0 - slack && head.solidX1 <= above.x1 + slack;
  }
  return (head) => crownInView && head.depthMm >= head.widthMm;
}

// The run as seen from a crown: no further than MAX_RUN_MM below it, long enough,
// and reaching the eyes when the crown is in view. Null when it isn't a head.
function runBelow(found, crownStep, levelMm) {
  const readings = [];
  for (const reading of found) {
    const belowCrownMm = (reading.step - crownStep) * levelMm;
    if (belowCrownMm >= MAX_RUN_MM) break;
    readings.push({ ...reading, belowCrownMm });
  }
  // No readings at all is no run, even where a spacing that isn't a number
  // leaves the length unknown.
  if (readings.length === 0 || readings.length * levelMm < MIN_RUN_MM) {
    return null;
  }
  const crownInView = crownStep > 0;
  const reachMm = readings[readings.length - 1].belowCrownMm;
  if (crownInView && reachMm < MIN_REACH_BELOW_CROWN_MM) return null;
  return { readings, crownInView };
}

// Levels from the top of the body downward. Near the crown the skull is still
// too narrow to pass for a head, so the run starts at the first level that does,
// and goes on as far as levels keep looking like one. A body wider than a head
// at the top is a chest or the like, not a head with a cut-off crown, unless, on
// CT, raised arms explain its width.
// The crown is the first level with body, unless, on CT, arms or hands are raised
// above the head: then it's where the levels above the run start holding each
// other, if the head grows below it, as it does from its top. A run reached only
// past raised arms needs that crown: under a top cut flat it's no head.
// Arms are looked for on CT only, where the body is all that's denser than air.
// Elsewhere it's what's above half of Otsu's split, and on PET that's often only
// the hot organs, or the arms and the brain: there the arms search found few more
// heads, and took children's chests for heads. findPetRun asks for it on a PET
// whose body is cut low enough to show whole.
function findHeadRun(
  grid,
  axes,
  threshold,
  spacing,
  armsUp = threshold === CT_AIR_CUTOFF,
) {
  const levelCount = grid.size[axes.superior.axis];
  const levelFromTop = (n) => (axes.superior.sign > 0 ? levelCount - 1 - n : n);
  const levelMm = spacing[axes.superior.axis] * grid.stride;
  const cellWidth = spacing[axes.left.axis] * grid.stride;

  let topStep = null;
  let crown = null;
  let above = null;
  let pastArms = false;
  const readings = [];
  for (let step = 0; step < levelCount; step += 1) {
    const crownInView = (crown?.step ?? step) > 0;
    const reading = readLevel(
      grid,
      axes,
      levelFromTop(step),
      threshold,
      spacing,
      armsUp ? headCheck(readings.at(-1), crownInView, cellWidth) : null,
    );
    const hasBody = reading && reading.areaMm2 >= MIN_AREA_MM2;
    if (!hasBody) {
      if (readings.length > 0) break;
      continue;
    }
    if (topStep === null) topStep = step;
    const newTop =
      armsUp &&
      crown &&
      readings.length === 0 &&
      (step - topStep) * levelMm >= MIN_ARMS_ABOVE_MM &&
      !holds(reading, above);
    if (!crown || newTop) crown = { step, area: reading.area };
    above = reading;
    if ((step - crown.step) * levelMm >= MAX_RUN_MM) break;
    if (readings.length === 0 && reading.betweenArms) pastArms = true;
    if (!looksLikeHead(reading)) {
      if (readings.length > 0) break;
      if (widerThanHead(reading)) {
        // Above a head in view, raised arms can be wider than one too.
        if (!(armsUp && crownInView && reading.ofArms)) break;
        pastArms = true;
      }
      continue;
    }
    // A run reached past raised arms starts as deep as it is wide, as the top of a
    // head does: a child's chest below its raised arms is wider than it is deep.
    if (pastArms && readings.length === 0 && reading.depthMm < reading.widthMm)
      break;
    readings.push({ ...reading, level: levelFromTop(step), step });
  }
  // Off CT the crown is the first level with body.
  if (!armsUp) return runBelow(readings, topStep, levelMm);
  const grows = readings.some(
    (r) =>
      (r.step - crown.step) * levelMm <= DOME_MM &&
      crown.area <= MAX_CROWN_SHARE * r.area,
  );
  if (pastArms) return grows ? runBelow(readings, crown.step, levelMm) : null;
  const crownStep = grows ? crown.step : topStep;
  return (
    runBelow(readings, crownStep, levelMm) ??
    runBelow(readings, topStep, levelMm)
  );
}

// Whether a trunk lies above a run on PET: MIN_TRUNK_ABOVE_MM or more of levels where
// the body, cut at `bodyCut`, is wider than a head and raised arms don't make it so.
function hasTrunkAbove(run, grid, axes, spacing, bodyCut) {
  const levelCount = grid.size[axes.superior.axis];
  const levelFromTop = (n) => (axes.superior.sign > 0 ? levelCount - 1 - n : n);
  const levelMm = spacing[axes.superior.axis] * grid.stride;
  const takesNoHead = () => false;
  let trunkLevels = 0;
  for (let step = 0; step < run.readings[0].step; step += 1) {
    const level = levelFromTop(step);
    const body = readLevel(grid, axes, level, bodyCut, spacing, takesNoHead);
    if (body && widerThanHead(body) && !body.ofArms) trunkLevels += 1;
  }
  return trunkLevels * levelMm >= MIN_TRUNK_ABOVE_MM;
}

// A PET's head: what the first search finds, unless a trunk lies above it. Then the
// body is searched again, cut low enough to show a faint head and the arms too, and
// after that like a PET the first search found nothing in.
function findPetRun(grid, axes, threshold, spacing, attenuationCorrected) {
  const searchFromBrain = () =>
    findPetHeadRun(grid, axes, spacing, attenuationCorrected === false);
  const first = findHeadRun(grid, axes, threshold, spacing);
  if (!first) return searchFromBrain();
  const floorShare = attenuationCorrected ? FAINT_BODY_SHARE : undefined;
  const bodyCut = petUptake(grid, floorShare)?.body;
  if (!bodyCut) return first;
  const isUnderTrunk = (run) =>
    hasTrunkAbove(run, grid, axes, spacing, bodyCut);
  if (!isUnderTrunk(first)) return first;
  const whole = findHeadRun(grid, axes, bodyCut, spacing, true);
  return whole && !isUnderTrunk(whole) ? whole : searchFromBrain();
}

// How far, in cells, the middle of `reading` is from the middle of `body`, across.
const offMiddle = (reading, body) =>
  Math.abs(reading.x0 + reading.x1 - body.x0 - body.x1) / 2;

// Whether a level, cut at `threshold`, holds two bodies alike in size.
function holdsTwoBodies(grid, axes, level, threshold) {
  const { mask, width, height } = crossSectionMask(
    grid,
    axes,
    level,
    threshold,
  );
  const areas = blobsOf(mask, width, height)
    .map((blob) => blob.area)
    .sort((a, b) => b - a);
  return areas.length > 1 && areas[1] >= MIN_TWIN_SHARE * areas[0];
}

// Whether a level of a head on PET, as `reading` found it at the typical
// uptake, shows a brain: enough of it is hot.
function showsBrain(grid, axes, level, reading, uptake) {
  const { values, size } = grid;
  const strides = [1, size[0], size[0] * size[1]];
  let body = 0;
  let hot = 0;
  for (let y = reading.y0; y <= reading.y1; y += 1) {
    for (let x = reading.x0; x <= reading.x1; x += 1) {
      const value =
        values[
          level * strides[axes.superior.axis] +
            y * strides[axes.posterior.axis] +
            x * strides[axes.left.axis]
        ];
      if (value > uptake) body += 1;
      if (value > HOT_UPTAKE * uptake) hot += 1;
    }
  }
  return hot >= MIN_HOT_SHARE * body;
}

// A PET the first search found no head in, searched again with its body cut at
// its typical uptake: from the top of the body down, the first stretch of levels
// shaped like a head, which has to show a brain near its top. Once it has
// started, raised arms against it are cut away as on CT. Above it, the body
// (the whole of it, cut low) can't be wider than a head unless raised arms make
// it so: that's a chest, and what's hot below it a heart. Raised hands or arms
// above it put its crown at its first level.
function walkPetHead(grid, axes, spacing, uptake) {
  const levelCount = grid.size[axes.superior.axis];
  const levelFromTop = (n) => (axes.superior.sign > 0 ? levelCount - 1 - n : n);
  const levelMm = spacing[axes.superior.axis] * grid.stride;
  const cellWidth = spacing[axes.left.axis] * grid.stride;
  // Taking no head out of a body wider than one, readLevel says whether raised
  // arms could make it that wide.
  const takesNoHead = () => false;
  let topStep = null;
  let brainSeen = false;
  const readings = [];
  for (let step = 0; step < levelCount; step += 1) {
    const above = readings.at(-1);
    const level = levelFromTop(step);
    const reading = readLevel(
      grid,
      axes,
      level,
      uptake.typical,
      spacing,
      above ? headCheck(above, true, cellWidth) : null,
    );
    const isHead =
      reading && reading.areaMm2 >= MIN_AREA_MM2 && looksLikeHead(reading);
    if (above) {
      const belowStartMm = (step - readings[0].step) * levelMm;
      if (!isHead || belowStartMm >= MAX_RUN_MM) break;
      // No brain near its top: not a head, however far it goes on.
      if (belowStartMm >= BRAIN_MM && !brainSeen) return null;
      if (belowStartMm < BRAIN_MM && !brainSeen) {
        brainSeen = showsBrain(grid, axes, level, reading, uptake.typical);
      }
      readings.push({ ...reading, level, step });
      continue;
    }
    const body = readLevel(
      grid,
      axes,
      level,
      uptake.body,
      spacing,
      takesNoHead,
    );
    if (topStep === null && (isHead || body?.areaMm2 >= MIN_AREA_MM2)) {
      topStep = step;
    }
    // A stretch can't start inside a trunk: in a body (cut low) wider than a
    // head, a head is most of its depth. A hot heart is less of its chest's.
    const inTrunk =
      isHead &&
      body &&
      widerThanHead(body) &&
      reading.depthMm < MIN_HEAD_DEPTH_IN_BODY * body.depthMm;
    if (inTrunk) break;
    const toOneSide =
      isHead &&
      body &&
      widerThanHead(body) &&
      offMiddle(reading, body) * cellWidth >
        MAX_OFF_MIDDLE_SHARE * body.widthMm;
    if (
      isHead &&
      !toOneSide &&
      !holdsTwoBodies(grid, axes, level, uptake.body)
    ) {
      brainSeen = showsBrain(grid, axes, level, reading, uptake.typical);
      readings.push({ ...reading, level, step });
      continue;
    }
    if (reading && reading.areaMm2 >= MIN_AREA_MM2 && widerThanHead(reading)) {
      break;
    }
    if (body && widerThanHead(body) && !body.ofArms) break;
  }
  if (!brainSeen) return null;
  const startStep = readings[0].step;
  const armsAbove = (startStep - topStep) * levelMm >= MIN_ARMS_ABOVE_MM;
  return runBelow(readings, armsAbove ? startStep : topStep, levelMm);
}

// The largest blob of a level's cells over `threshold`, between columns
// `from` and `to` when they're given, measured; or null.
function largestBlob(grid, axes, level, threshold, cell, [from, to] = []) {
  const { mask, width, height } = crossSectionMask(
    grid,
    axes,
    level,
    threshold,
  );
  if (from !== undefined) {
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (x < from || x > to) mask[y * width + x] = 0;
      }
    }
  }
  let largest = null;
  for (const blob of blobsOf(mask, width, height)) {
    if (!largest || blob.area > largest.area) largest = blob;
  }
  return largest && measure(largest, cell[0], cell[1]);
}

// A PET's head found from its brain, when the walk from the top finds none
// (see BRAIN_UPTAKE). Going down from the top of the body, the first blob that
// hot and large has to be shaped like a head: wider, it's the bright outline of
// a trunk. At its level the body, cut at the typical uptake, has to be as wide
// as a head round the brain, or hold one between raised arms (as on CT), or be
// wider only as raised arms make it (see readLevel); a pelvis round a hot
// bladder is wider, and deep across. The head's levels are then read within a window round
// the brain, from the brain down, as far as a head can reach or the head goes
// on (the haze round a head that isn't attenuation-corrected can make it look
// deeper than one), and the body has to reach that far: a bed over a hot heart
// doesn't.
function findHeadRoundBrain(grid, axes, spacing, uptake) {
  const levelCount = grid.size[axes.superior.axis];
  const levelFromTop = (n) => (axes.superior.sign > 0 ? levelCount - 1 - n : n);
  const levelMm = spacing[axes.superior.axis] * grid.stride;
  const cell = [
    spacing[axes.left.axis] * grid.stride,
    spacing[axes.posterior.axis] * grid.stride,
  ];
  let topStep = null;
  let brain = null;
  for (let step = 0; step < levelCount && !brain; step += 1) {
    const level = levelFromTop(step);
    if (topStep === null) {
      const body = readLevel(grid, axes, level, uptake.body, spacing);
      if (!body || body.areaMm2 < MIN_AREA_MM2) continue;
      topStep = step;
    }
    if ((step - topStep) * levelMm > BRAIN_MM) return null;
    const core = largestBlob(
      grid,
      axes,
      level,
      BRAIN_UPTAKE * uptake.typical,
      cell,
    );
    if (!core || core.areaMm2 < MIN_BRAIN_MM2) continue;
    if (widerThanHead(core)) return null;
    if (looksLikeHead(core) && isBody(core)) brain = { ...core, step };
  }
  if (!brain) return null;
  const level = levelFromTop(brain.step);
  // As wide as a head, that is: its haze can make it look deeper than one.
  const headWide = (reading) => inRange(reading.widthMm, HEAD_WIDTH_MM);
  const atBrain = readLevel(
    grid,
    axes,
    level,
    uptake.typical,
    spacing,
    headWide,
  );
  const roundBrain =
    atBrain &&
    (headWide(atBrain) || atBrain.ofArms) &&
    atBrain.x0 <= brain.x0 &&
    atBrain.x1 >= brain.x1;
  if (!roundBrain) return null;
  const body = readLevel(grid, axes, level, uptake.body, spacing);
  if (
    body &&
    widerThanHead(body) &&
    offMiddle(brain, body) * cell[0] > MAX_OFF_MIDDLE_SHARE * body.widthMm
  ) {
    return null;
  }
  // The last level the body has to reach, a head's length below the brain.
  const endStep = brain.step + Math.ceil(MAX_RUN_MM / levelMm);
  if (endStep >= levelCount) return null;
  const end = readLevel(
    grid,
    axes,
    levelFromTop(endStep),
    uptake.body,
    spacing,
  );
  if (!end || end.areaMm2 < MIN_AREA_MM2) return null;
  const margin = Math.round(HEAD_ROUND_BRAIN_MM / cell[0]);
  const window = [brain.x0 - margin, brain.x1 + margin];
  const readings = [];
  for (let step = brain.step; step < endStep; step += 1) {
    const at = levelFromTop(step);
    const head = largestBlob(grid, axes, at, uptake.typical, cell, window);
    if (!head || head.areaMm2 < MIN_AREA_MM2) break;
    if (
      step === brain.step &&
      brain.depthMm < MIN_BRAIN_DEPTH_IN_HEAD * head.depthMm
    ) {
      return null;
    }
    readings.push({ ...head, level: at, step });
  }
  return runBelow(readings, topStep, levelMm);
}

// A PET the first search found no head in, searched again with its body cut at
// its typical uptake (see walkPetHead), and then, when it says it isn't
// attenuation-corrected, from its brain.
function findPetHeadRun(grid, axes, spacing, uncorrected) {
  const uptake = petUptake(grid);
  if (uptake === null) return null;
  return (
    walkPetHead(grid, axes, spacing, uptake) ??
    (uncorrected ? findHeadRoundBrain(grid, axes, spacing, uptake) : null)
  );
}

const clampTo = (value, length) => Math.min(Math.max(value, 0), length - 1);

// Every `step` from `from` toward `to`, `to` included when a step lands on it.
function stepsBetween(from, to, step) {
  const sign = to >= from ? 1 : -1;
  const count = Math.floor(Math.abs(to - from) / step) + 1;
  return Array.from({ length: count }, (_, n) => from + sign * n * step);
}

// Where the skull check reads without the voxels: the grid itself, on the run's
// levels, over the head's outline and a cell more.
function gridSkullPlan(run, grid, axes, spacing) {
  const { superior, posterior, left } = axes;
  const { x0, x1, y0, y1 } = runBounds(run.readings);
  const { values, size, stride } = grid;
  return {
    valueAt: (i, j, k) => values[(k * size[1] + j) * size[0] + i],
    levels: run.readings.map((reading) => reading.level),
    ys: stepsBetween(
      clampTo(y0 - 1, size[posterior.axis]),
      clampTo(y1 + 1, size[posterior.axis]),
      1,
    ),
    xs: stepsBetween(
      clampTo(x0 - 1, size[left.axis]),
      clampTo(x1 + 1, size[left.axis]),
      1,
    ),
    cellWidthMm: spacing[left.axis] * stride,
    cellDepthMm: spacing[posterior.axis] * stride,
    levelMm: spacing[superior.axis] * stride,
  };
}

// The same box in voxels, read about SKULL_CELL_MM apart and every SKULL_LEVEL_MM
// down the run (never further apart than the grid's levels), whatever the grid's
// stride. A very large box is read a little more coarsely, to bound the time.
function voxelSkullPlan(
  run,
  grid,
  axes,
  spacing,
  dimensions,
  valueAt,
  {
    levelMm = null,
    cellMm = SKULL_CELL_MM,
    maxSamples = MAX_SKULL_SAMPLES,
  } = {},
) {
  const { superior, posterior, left } = axes;
  const { x0, x1, y0, y1 } = runBounds(run.readings);
  const { stride } = grid;
  const stepFor = (mm, axis) => Math.max(1, Math.round(mm / spacing[axis]));
  const levelStep = levelMm
    ? stepFor(levelMm, superior.axis)
    : Math.min(stride, stepFor(SKULL_LEVEL_MM, superior.axis));
  const levels = stepsBetween(
    run.readings[0].level * stride,
    run.readings[run.readings.length - 1].level * stride,
    levelStep,
  );
  const yFrom = clampTo((y0 - 1) * stride, dimensions[posterior.axis]);
  const yTo = clampTo((y1 + 1) * stride, dimensions[posterior.axis]);
  const xFrom = clampTo((x0 - 1) * stride, dimensions[left.axis]);
  const xTo = clampTo((x1 + 1) * stride, dimensions[left.axis]);
  let yStep = stepFor(cellMm, posterior.axis);
  let xStep = stepFor(cellMm, left.axis);
  const samples = () =>
    levels.length *
    (Math.floor((yTo - yFrom) / yStep) + 1) *
    (Math.floor((xTo - xFrom) / xStep) + 1);
  while (samples() > maxSamples) {
    yStep += 1;
    xStep += 1;
  }
  return {
    valueAt,
    levels,
    ys: stepsBetween(yFrom, yTo, yStep),
    xs: stepsBetween(xFrom, xTo, xStep),
    cellWidthMm: spacing[left.axis] * xStep,
    cellDepthMm: spacing[posterior.axis] * yStep,
    levelMm: spacing[superior.axis] * levelStep,
  };
}

// A plan's values, level by level, each level `ys` rows of `xs`. Read so the
// third voxel axis changes as rarely as it can: a volume's reader holds one slice.
function readSkullLevels(plan, axes) {
  const { levels, ys, xs } = plan;
  const values = new Float32Array(levels.length * ys.length * xs.length);
  const byVoxelAxis = [];
  byVoxelAxis[axes.superior.axis] = { at: levels, step: ys.length * xs.length };
  byVoxelAxis[axes.posterior.axis] = { at: ys, step: xs.length };
  byVoxelAxis[axes.left.axis] = { at: xs, step: 1 };
  const [alongI, alongJ, alongK] = byVoxelAxis;
  for (let c = 0; c < alongK.at.length; c += 1) {
    for (let b = 0; b < alongJ.at.length; b += 1) {
      const start = c * alongK.step + b * alongJ.step;
      for (let a = 0; a < alongI.at.length; a += 1) {
        values[start + a * alongI.step] = plan.valueAt(
          alongI.at[a],
          alongJ.at[b],
          alongK.at[c],
        );
      }
    }
  }
  return values;
}

// Each cell set when any of the cells within one of it is set or, with `every`,
// when all nine are. Cells past the edge count as unset. Rows, then columns.
function withinOneCell(mask, width, height, every, out, rows) {
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = y * width + x;
      const before = x > 0 ? mask[at - 1] : 0;
      const after = x < width - 1 ? mask[at + 1] : 0;
      rows[at] = every ? before & mask[at] & after : before | mask[at] | after;
    }
  }
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = y * width + x;
      const before = y > 0 ? rows[at - width] : 0;
      const after = y < height - 1 ? rows[at + width] : 0;
      out[at] = every ? before & rows[at] & after : before | rows[at] | after;
    }
  }
  return out;
}

// Puts a cell on the stack, marked, unless it's bone or marked already. The
// stack's new size.
function pushIfOpen(level, at, mark, size) {
  if (level.bone[at] || level.region[at]) return size;
  level.region[at] = mark;
  level.stack[size] = at;
  return size + 1;
}

// Marks every cell that isn't bone and isn't marked yet, from the cells on the
// stack outward (they're marked already). How many it marked, their extent and
// how many have the values of brain.
function fillRegion(level, stackSize, mark) {
  const { stack, values, width, height } = level;
  let size = stackSize;
  let area = 0;
  let brain = 0;
  let [x0, x1, y0, y1] = [width, -1, height, -1];
  while (size > 0) {
    size -= 1;
    const at = stack[size];
    const x = at % width;
    const y = (at - x) / width;
    area += 1;
    if (inRange(values[at], BRAIN_HU)) brain += 1;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
    if (x > 0) size = pushIfOpen(level, at - 1, mark, size);
    if (x < width - 1) size = pushIfOpen(level, at + 1, mark, size);
    if (y > 0) size = pushIfOpen(level, at - width, mark, size);
    if (y < height - 1) size = pushIfOpen(level, at + width, mark, size);
  }
  return { area, brain, x0, x1, y0, y1 };
}

const OUTSIDE = 1;
const INSIDE = 2;

// From (x, y), steps by (dx, dy) over bone and over what's closed in, to the
// first cell of the outside or of closed-in soft tissue past the bone, and
// counts that cell into `tally`, as air when it is, when the steps crossed bone
// (not when they went out through a gap).
function tallyPastBone(level, x, y, dx, dy, tally) {
  let crossed = false;
  for (;;) {
    x += dx;
    y += dy;
    if (x < 0 || y < 0 || x >= level.width || y >= level.height) return;
    const at = y * level.width + x;
    if (level.bone[at]) {
      crossed = true;
      continue;
    }
    const outside = level.region[at] === OUTSIDE;
    if (!crossed) {
      if (outside) return;
      continue;
    }
    // Soft tissue closed in past the bone (a scalp under a shell that reads as
    // bone) counts as covered; closed-in air (a sinus) is stepped over.
    const air = level.values[at] < CT_AIR_CUTOFF;
    if (outside || (!air && level.values[at] <= SOFT_MAX_HU)) {
      tally.cells += 1;
      if (air) tally.air += 1;
      return;
    }
  }
}

// The share of air just outside the bone round a closed-in stretch (marked
// `mark`, within its box): going out from it along each of its rows and
// columns, over the bone, to the outside. Over a skull that's scalp; round a
// cast, the air outside it. A holder or a couch past the scalp isn't reached.
function bareShareRound(level, mark, { x0, x1, y0, y1 }) {
  const { region, width } = level;
  const tally = { cells: 0, air: 0 };
  for (let y = y0; y <= y1; y += 1) {
    let from = x0;
    while (from <= x1 && region[y * width + from] !== mark) from += 1;
    if (from > x1) continue;
    let to = x1;
    while (region[y * width + to] !== mark) to -= 1;
    tallyPastBone(level, from, y, -1, 0, tally);
    tallyPastBone(level, to, y, 1, 0, tally);
  }
  for (let x = x0; x <= x1; x += 1) {
    let from = y0;
    while (from <= y1 && region[from * width + x] !== mark) from += 1;
    if (from > y1) continue;
    let to = y1;
    while (region[to * width + x] !== mark) to -= 1;
    tallyPastBone(level, x, from, 0, -1, tally);
    tallyPastBone(level, x, to, 0, 1, tally);
  }
  return tally.cells > 0 ? tally.air / tally.cells : 0;
}

// One stretch the bone closes in, as the skull check reads it.
function readInside(inside, mark, plan, walls) {
  const areaMm2 = inside.area * plan.cellWidthMm * plan.cellDepthMm;
  return {
    x0: inside.x0,
    x1: inside.x1,
    y0: inside.y0,
    y1: inside.y1,
    areaMm2,
    widthMm: (inside.x1 - inside.x0 + 1) * plan.cellWidthMm,
    depthMm: (inside.y1 - inside.y0 + 1) * plan.cellDepthMm,
    brainShare: inside.brain / inside.area,
    // Read only round what's as large as a skull's inside.
    bareShare:
      areaMm2 >= MIN_SKULL_INSIDE_MM2 ? bareShareRound(walls, mark, inside) : 1,
  };
}

// What the bone closes in at one level: the largest stretch, its area, width
// and depth, and the share of it with the values of brain. Gaps in the bone up
// to about SKULL_GAP_MM don't let the outside in: the outside is flooded with
// the bone grown by `reach` cells as its barrier, then grown back as far, never
// onto bone, so what's closed in is measured up to the bone itself. A closing
// (the bone grown, then shrunk back) can't bridge a gap of one cell in bone one
// cell thick running on a slant, as a young child's vault is at reads 2 mm
// apart; the barrier does. Also the share of air just outside the bone round
// the largest stretch, read when it's as large as a skull's inside (else 1).
// With `plan.testEveryStretch` the largest is the largest that reads as a skull's
// inside: over a whole cross-section, a closed table or rib cage can be larger
// than the skull lying beside it.
function closedInAt(values, plan, scratch) {
  const width = plan.xs.length;
  const height = plan.ys.length;
  const cells = width * height;
  const { seen, bone, rows, grown, region } = scratch;
  for (let at = 0; at < cells; at += 1) {
    seen[at] = values[at] > CT_BONE_CUTOFF ? 1 : 0;
  }
  const cellMm = Math.max(plan.cellWidthMm, plan.cellDepthMm);
  const reach = Math.max(1, Math.round(SKULL_GAP_MM / (2 * cellMm)));
  withinOneCell(seen, width, height, false, bone, rows);
  for (let n = 1; n < reach; n += 1) {
    withinOneCell(bone, width, height, false, bone, rows);
  }
  // The outside: every cell the edges of the box reach without crossing the
  // grown bone. A skull cut by the edge of the scan is open there, as a body
  // cut by it would be.
  const barrier = { ...scratch, bone, values, width, height };
  region.fill(0);
  let edgeCells = 0;
  for (let x = 0; x < width; x += 1) {
    edgeCells = pushIfOpen(barrier, x, OUTSIDE, edgeCells);
    edgeCells = pushIfOpen(
      barrier,
      (height - 1) * width + x,
      OUTSIDE,
      edgeCells,
    );
  }
  for (let y = 0; y < height; y += 1) {
    edgeCells = pushIfOpen(barrier, y * width, OUTSIDE, edgeCells);
    edgeCells = pushIfOpen(barrier, y * width + width - 1, OUTSIDE, edgeCells);
  }
  fillRegion(barrier, edgeCells, OUTSIDE);
  // The outside grown back by reach cells, never onto bone: up to the bone
  // again, but not through a gap the grown bone shut.
  for (let at = 0; at < cells; at += 1)
    grown[at] = region[at] === OUTSIDE ? 1 : 0;
  for (let n = 0; n < reach; n += 1) {
    withinOneCell(grown, width, height, false, grown, rows);
    for (let at = 0; at < cells; at += 1) if (seen[at]) grown[at] = 0;
  }
  for (let at = 0; at < cells; at += 1) region[at] = grown[at] ? OUTSIDE : 0;
  // What's left but the bone, walled in by the bone and the outside: the
  // stretches the bone closes in, each marked apart, the largest kept.
  const walls = { ...scratch, bone: seen, values, width, height };
  let inside = { area: 0 };
  let insideMark = INSIDE;
  let mark = INSIDE;
  for (let at = 0; at < cells; at += 1) {
    if (seen[at] || region[at]) continue;
    const found = fillRegion(walls, pushIfOpen(walls, at, mark, 0), mark);
    const counts =
      found.area > inside.area &&
      (!plan.testEveryStretch ||
        isSkullLevel(readInside(found, mark, plan, walls)));
    if (counts) {
      inside = found;
      insideMark = mark;
    }
    mark += 1;
  }
  if (inside.area === 0) {
    return { areaMm2: 0, widthMm: 0, depthMm: 0, brainShare: 0, bareShare: 1 };
  }
  return readInside(inside, insideMark, plan, walls);
}

// Whether the bone at one level spans enough for a skull's inside to fit within
// it, a cell in from each side: what bone closes in lies inside the bone's own
// extent, and a cell in from it but where a gap is bridged at its very edge. A
// quick look, before the floods.
function boneCouldCloseRoundSkull(values, plan) {
  const width = plan.xs.length;
  let [x0, x1, y0, y1] = [width, -1, plan.ys.length, -1];
  for (let at = 0; at < values.length; at += 1) {
    if (values[at] <= CT_BONE_CUTOFF) continue;
    const x = at % width;
    const y = (at - x) / width;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return (
    (x1 - x0 - 1) * plan.cellWidthMm >= MIN_SKULL_INSIDE_WIDTH_MM &&
    (y1 - y0 - 1) * plan.cellDepthMm >= MIN_SKULL_INSIDE_DEPTH_MM
  );
}

// Whether that's a skull's: as large, wide and deep as the inside of a head,
// mostly brain, and under scalp rather than bare.
const isSkullLevel = (inside) =>
  inside.areaMm2 >= MIN_SKULL_INSIDE_MM2 &&
  inside.widthMm >= MIN_SKULL_INSIDE_WIDTH_MM &&
  inside.depthMm >= MIN_SKULL_INSIDE_DEPTH_MM &&
  inside.brainShare >= MIN_BRAIN_SHARE &&
  inside.bareShare <= MAX_BARE_SHARE;

// Whether each level of the plan is a skull ring, read and worked out when first
// asked. When the levels are the volume's slices, each is read on its own; when
// they cut across the slices, all are read at once, in slice order. What a ring
// closes in, in the plan's cells, stays known as `insides`.
function skullRingTester(plan, axes, insides = new Map()) {
  const cells = plan.xs.length * plan.ys.length;
  const all = axes.superior.axis === 2 ? null : readSkullLevels(plan, axes);
  const levelValues = (n) =>
    all
      ? all.subarray(n * cells, (n + 1) * cells)
      : readSkullLevels({ ...plan, levels: [plan.levels[n]] }, axes);
  const scratch = {
    seen: new Uint8Array(cells),
    bone: new Uint8Array(cells),
    rows: new Uint8Array(cells),
    grown: new Uint8Array(cells),
    region: new Int32Array(cells),
    stack: new Int32Array(cells),
  };
  const known = new Map();
  return (n) => {
    if (!known.has(n)) {
      const values = levelValues(n);
      const inside = boneCouldCloseRoundSkull(values, plan)
        ? closedInAt(values, plan, scratch)
        : null;
      const isRing = Boolean(inside) && isSkullLevel(inside);
      known.set(n, isRing);
      if (isRing) insides.set(n, inside);
    }
    return known.get(n);
  };
}

// Whether the run's levels hold a skull: rings in one stretch at least
// MIN_SKULL_MM high, MIN_SKULL_LEVELS of them at least, with at most 10 mm of
// levels without a ring between two rings (one level, when levels are further
// apart). A young child's thin vault can lose its ring on several levels in a
// row, the more of them the closer the levels, so the allowance is in
// millimetres rather than levels. A level stands for the levelMm round it.
// The first such stretch from the top, as far as it's needed, with what each of
// its rings closes in; null when there's none.
function skullStretch(plan, axes) {
  const lastLevel = plan.levels.length - 1;
  // To a tenth of a millimetre, so a spacing stored as 2.4999 still adds up.
  const heightMm = (from, to) =>
    Math.round((to - from + 1) * plan.levelMm * 10) / 10;
  if (heightMm(0, lastLevel) < MIN_SKULL_MM) return null;
  const insides = new Map();
  const isRing = skullRingTester(plan, axes, insides);
  // Levels without a ring that a stretch carries on over: as many as fit in
  // 10 mm, one at least. Two rings more than `window` levels apart are in
  // different stretches.
  const maxMissing = Math.max(1, Math.floor(10 / plan.levelMm + 1e-6));
  const window = maxMissing + 1;
  // Such a stretch spans `span` levels at least, and any `window` levels in a
  // row within it hold a ring, so when it's at least a window long it holds one
  // of these windows, `step` apart, whole. With no ring in any of them there's
  // no skull, and most levels needn't be looked at. When a stretch can be
  // shorter than a window, every level is looked at.
  let span = 1;
  while (heightMm(0, span - 1) < MIN_SKULL_MM) span += 1;
  let ringInWindow = false;
  const step = Math.max(1, span - window + 1);
  for (let n = 0; n + window - 1 <= lastLevel && !ringInWindow; n += step) {
    for (let m = n; m < n + window && !ringInWindow; m += 1)
      ringInWindow = isRing(m);
  }
  if (span <= window - 1 && !ringInWindow) {
    for (let m = 0; m <= lastLevel && !ringInWindow; m += 1)
      ringInWindow = isRing(m);
  }
  if (!ringInWindow) return null;
  // From the top down, until the rings make it or the levels left can't.
  let first = -1;
  let last = -Infinity;
  let rings = 0;
  for (let n = 0; n <= lastLevel; n += 1) {
    const stretchFrom = n - last <= window ? first : n;
    if (heightMm(stretchFrom, lastLevel) < MIN_SKULL_MM) return null;
    if (!isRing(n)) continue;
    if (n - last > window) {
      first = n;
      rings = 0;
    }
    last = n;
    rings += 1;
    if (rings >= MIN_SKULL_LEVELS && heightMm(first, last) >= MIN_SKULL_MM) {
      return { first, last, insides };
    }
  }
  return null;
}

const runHasSkull = (plan, axes) => skullStretch(plan, axes) !== null;

const OUTSIDE_MARK = -1;

// Marks every cell that's `from` and no more than `limit` with `mark`, from the
// cells on the stack (marked already) outward. How many, their extent and the
// sums of their columns and rows.
function floodFrom(values, level, stackSize, from, limit, mark) {
  const { region, stack, width, height } = level;
  let size = stackSize;
  const take = (at) => {
    if (region[at] === from && values[at] <= limit) {
      region[at] = mark;
      stack[size] = at;
      size += 1;
    }
  };
  let [area, x0, x1, y0, y1, sumX, sumY] = [0, width, -1, height, -1, 0, 0];
  while (size > 0) {
    size -= 1;
    const at = stack[size];
    const x = at % width;
    const y = (at - x) / width;
    area += 1;
    sumX += x;
    sumY += y;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
    if (x > 0) take(at - 1);
    if (x < width - 1) take(at + 1);
    if (y > 0) take(at - width);
    if (y < height - 1) take(at + width);
  }
  return { area, x0, x1, y0, y1, sumX, sumY };
}

// Whether a level could hold sinuses or teeth: anything denser than bone, or
// enough air with something that isn't air on all four sides of it, in its row and
// its column (air the body closes in has), within the body's own extent. A quick
// look before the body is worked out: the top of a head, a knee or a thigh has
// neither, and a table's hollow core isn't the body's.
function couldHoldFace(values, plan, level) {
  const { rowMin, rowMax, columnMin, columnMax, width, height } = level;
  const { x0, x1, y0, y1 } = plan.body;
  rowMin.fill(width, 0, height);
  rowMax.fill(-1, 0, height);
  columnMin.fill(height, 0, width);
  columnMax.fill(-1, 0, width);
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const value = values[y * width + x];
      if (value > TOOTH_HU) return true;
      if (value <= CT_AIR_CUTOFF) continue;
      if (x < rowMin[y]) rowMin[y] = x;
      rowMax[y] = x;
      if (y < columnMin[x]) columnMin[x] = y;
      columnMax[x] = y;
    }
  }
  const cellMm2 = plan.cellWidthMm * plan.cellDepthMm;
  const needed = (2 * SINUS_MM2[0] + MIN_NOSE_MM2) / cellMm2;
  let air = 0;
  for (let y = y0; y <= y1; y += 1) {
    for (let x = rowMin[y] + 1; x < rowMax[y]; x += 1) {
      const closedIn = y > columnMin[x] && y < columnMax[x];
      if (closedIn && values[y * width + x] <= SINUS_AIR_HU) air += 1;
    }
    if (air >= needed) return true;
  }
  return false;
}

// The body at one level: what isn't reached from the box's edge through air, its
// largest blob, with the air it closes in. A table or a cradle apart from it is
// left out.
function bodyAt(values, level) {
  const { region, stack, width, height } = level;
  region.fill(0);
  let size = 0;
  const seed = (at) => {
    if (region[at] !== 0 || values[at] > CT_AIR_CUTOFF) return;
    region[at] = OUTSIDE_MARK;
    stack[size] = at;
    size += 1;
  };
  for (let x = 0; x < width; x += 1) {
    seed(x);
    seed((height - 1) * width + x);
  }
  for (let y = 0; y < height; y += 1) {
    seed(y * width);
    seed(y * width + width - 1);
  }
  floodFrom(values, level, size, 0, CT_AIR_CUTOFF, OUTSIDE_MARK);
  let body = null;
  let mark = 0;
  for (let at = 0; at < width * height; at += 1) {
    if (region[at] !== 0) continue;
    mark += 1;
    region[at] = mark;
    stack[0] = at;
    const blob = floodFrom(values, level, 1, 0, Infinity, mark);
    if (!body || blob.area > body.area) body = { ...blob, mark };
  }
  return body;
}

// The middle of the face's front: the median of the body's row centres over the
// front of its depth, where the sinuses are, which a cut-off side or something
// behind the head can't move. With what's denser than any bone there: its extent
// and centre.
function frontOf(values, level, body, fromFront) {
  const { region, rowMin, rowMax, width, height } = level;
  rowMin.fill(width, 0, height);
  rowMax.fill(-1, 0, height);
  const dense = { area: 0, x0: width, x1: -1, y0: height, y1: -1 };
  let denseSumX = 0;
  for (let y = body.y0; y <= body.y1; y += 1) {
    const isFront = fromFront(y) <= TEETH_FRONT_SHARE;
    for (let x = body.x0; x <= body.x1; x += 1) {
      const at = y * width + x;
      if (region[at] !== body.mark) continue;
      if (x < rowMin[y]) rowMin[y] = x;
      rowMax[y] = x;
      if (isFront && values[at] > TOOTH_HU) {
        addCell(dense, x, y);
        denseSumX += x;
      }
    }
  }
  const centres = [];
  for (let y = body.y0; y <= body.y1; y += 1) {
    if (rowMax[y] >= 0 && fromFront(y) <= SINUS_FRONT_SHARE) {
      centres.push((rowMin[y] + rowMax[y] + 1) / 2);
    }
  }
  centres.sort((a, b) => a - b);
  return {
    middle: centres[Math.floor(centres.length / 2)],
    dense: { ...dense, sumX: denseSumX },
  };
}

// Whether any cell within one cell of (x, y), itself included, passes `test`.
function anyWithinOneCell(level, x, y, test) {
  const { width, height } = level;
  const [x0, x1] = [Math.max(0, x - 1), Math.min(width - 1, x + 1)];
  const [y0, y1] = [Math.max(0, y - 1), Math.min(height - 1, y + 1)];
  for (let yy = y0; yy <= y1; yy += 1) {
    for (let xx = x0; xx <= x1; xx += 1) {
      if (test(yy * width + xx)) return true;
    }
  }
  return false;
}

// The share of the cells round a pocket of air (marked `mark`: the cells beside
// or diagonal to it) that have bone within one cell of them.
function boneRoundShare(values, level, air, mark) {
  const { region, width, height } = level;
  const inPocket = (at) => region[at] === mark;
  const isBone = (at) => values[at] > CT_BONE_CUTOFF;
  const [x0, x1] = [Math.max(0, air.x0 - 1), Math.min(width - 1, air.x1 + 1)];
  const [y0, y1] = [Math.max(0, air.y0 - 1), Math.min(height - 1, air.y1 + 1)];
  const midY = air.sumY / air.area;
  const halves = [
    { round: 0, bony: 0 },
    { round: 0, bony: 0 },
  ];
  let round = 0;
  let bony = 0;
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const isRound =
        !inPocket(y * width + x) && anyWithinOneCell(level, x, y, inPocket);
      if (!isRound) continue;
      const half = halves[y < midY ? 0 : 1];
      round += 1;
      half.round += 1;
      if (anyWithinOneCell(level, x, y, isBone)) {
        bony += 1;
        half.bony += 1;
      }
    }
  }
  const sideShare = Math.min(
    ...halves.map((half) => (half.round > 0 ? half.bony / half.round : 0)),
  );
  if (sideShare < MIN_SINUS_SIDE_SHARE) return 0;
  return round > 0 ? bony / round : 0;
}

// The pockets of air the body closes in, in mm, their depths as shares of the
// body's from its front, each marked `sinusLike` when it could be a maxillary
// sinus on its own: a sinus's size, at the front and walled by bone.
function pocketsIn(values, level, body, fromFront, plan) {
  const { region, stack, width } = level;
  const cellMm2 = plan.cellWidthMm * plan.cellDepthMm;
  const pockets = [];
  let mark = OUTSIDE_MARK;
  for (let y = body.y0; y <= body.y1; y += 1) {
    for (let x = body.x0; x <= body.x1; x += 1) {
      const at = y * width + x;
      if (region[at] !== body.mark || values[at] > SINUS_AIR_HU) continue;
      mark -= 1;
      region[at] = mark;
      stack[0] = at;
      const air = floodFrom(values, level, 1, body.mark, SINUS_AIR_HU, mark);
      if (air.area * cellMm2 < MIN_NOSE_MM2) continue;
      const pocket = {
        areaMm2: air.area * cellMm2,
        xMm: (air.sumX / air.area + 0.5) * plan.cellWidthMm,
        front: fromFront(air.sumY / air.area),
        back: Math.max(fromFront(air.y0), fromFront(air.y1)),
      };
      pocket.sinusLike =
        inRange(pocket.areaMm2, SINUS_MM2) &&
        pocket.front <= SINUS_FRONT_SHARE &&
        pocket.back <= SINUS_BACK_SHARE &&
        boneRoundShare(values, level, air, mark) >= MIN_SINUS_BONE_SHARE;
      pockets.push(pocket);
    }
  }
  return pockets;
}

// One level of the face check: the body's size, the middle of its front, the
// pockets of air it closes in and its teeth, in mm, or null when it can't hold
// either or isn't the size of a head. Depths are shares of the body's, from its
// front.
function readFaceLevel(values, plan, frontLow, level) {
  if (!couldHoldFace(values, plan, level)) return null;
  const body = bodyAt(values, level);
  if (!body) return null;
  const size = {
    widthMm: (body.x1 - body.x0 + 1) * plan.cellWidthMm,
    depthMm: (body.y1 - body.y0 + 1) * plan.cellDepthMm,
  };
  if (!looksLikeHead(size)) return null;
  const depthCells = body.y1 - body.y0 + 1;
  const fromFront = (y) =>
    (frontLow ? y - body.y0 + 0.5 : body.y1 - y + 0.5) / depthCells;
  const { middle, dense } = frontOf(values, level, body, fromFront);
  const cellWidth = plan.cellWidthMm;
  return {
    ...size,
    middleMm: (middle ?? (body.x0 + body.x1 + 1) / 2) * cellWidth,
    pockets: pocketsIn(values, level, body, fromFront, plan),
    teeth: {
      areaMm2: dense.area * cellWidth * plan.cellDepthMm,
      spanMm: (dense.x1 - dense.x0 + 1) * cellWidth,
      depthMm: (dense.y1 - dense.y0 + 1) * plan.cellDepthMm,
      fromFrontMm:
        Math.min(fromFront(dense.y0), fromFront(dense.y1)) * size.depthMm,
      xMm: (dense.sumX / dense.area + 0.5) * cellWidth,
    },
  };
}

const ratio = (a, b) => Math.min(a, b) / Math.max(a, b);

// Whether two pockets could be the maxillary sinuses: a sinus's distance apart,
// at about the same depth, matched in size, and centred on the face.
function couldBeSinuses(left, right, level) {
  const gapMm = right.xMm - left.xMm;
  return (
    inRange(gapMm, SINUS_GAP_MM) &&
    Math.abs(left.front - right.front) <= SINUS_DEPTH_SHARE &&
    ratio(left.areaMm2, right.areaMm2) >= MIN_SINUS_RATIO &&
    Math.abs((left.xMm + right.xMm) / 2 - level.middleMm) <= MAX_SINUS_OFF_MM
  );
}

// The nose's air: a pocket between the two, near the middle, no further forward.
function hasNoseBetween(left, right, level) {
  const centreMm = (left.xMm + right.xMm) / 2;
  const gapMm = right.xMm - left.xMm;
  return level.pockets.some(
    (pocket) =>
      pocket !== left &&
      pocket !== right &&
      Math.abs(pocket.xMm - centreMm) <= NOSE_OFF_SHARE * gapMm &&
      pocket.front >= Math.min(left.front, right.front) - NOSE_FORWARD_SHARE,
  );
}

// A level's maxillary sinuses, the pair best centred on the face, as their centre
// and the distance between them, or null.
function sinusesAt(level) {
  if (!level) return null;
  const sides = level.pockets.filter((pocket) => pocket.sinusLike);
  let best = null;
  for (const left of sides) {
    for (const right of sides) {
      const isPair =
        right.xMm > left.xMm &&
        couldBeSinuses(left, right, level) &&
        hasNoseBetween(left, right, level);
      if (!isPair) continue;
      const centreMm = (left.xMm + right.xMm) / 2;
      const offMm = Math.abs(centreMm - level.middleMm);
      if (!best || offMm < best.offMm) {
        best = { centreMm, gapMm: right.xMm - left.xMm, offMm };
      }
    }
  }
  return best;
}

// Teeth at a level: denser than bone, an arch's width and depth, near the front
// and centred on it.
const hasTeeth = (level) =>
  Boolean(level) &&
  level.teeth.areaMm2 >= MIN_TEETH_MM2 &&
  inRange(level.teeth.spanMm, TEETH_SPAN_MM) &&
  level.teeth.depthMm <= MAX_TEETH_DEPTH_MM &&
  level.teeth.fromFrontMm <= MAX_TEETH_FROM_FRONT_MM &&
  Math.abs(level.teeth.xMm - level.middleMm) <= MAX_TEETH_OFF_MM &&
  level.teeth.depthMm >= MIN_ARCH_DEPTH_SHARE * level.teeth.spanMm &&
  level.teeth.areaMm2 <=
    MAX_ARCH_FILL * level.teeth.spanMm * level.teeth.depthMm;

// The bone at the front of a level, in mm2: not as dense as teeth, within
// PALATE_HALF_WIDTH_MM of the middle of the body's front.
function frontBoneMm2(values, plan, frontLow, level) {
  const body = bodyAt(values, level);
  if (!body) return 0;
  const depthCells = body.y1 - body.y0 + 1;
  const fromFront = (y) =>
    (frontLow ? y - body.y0 + 0.5 : body.y1 - y + 0.5) / depthCells;
  const { middle } = frontOf(values, level, body, fromFront);
  const centre = middle ?? (body.x0 + body.x1 + 1) / 2;
  const halfCells = PALATE_HALF_WIDTH_MM / plan.cellWidthMm;
  const { region, width } = level;
  let cells = 0;
  for (let y = body.y0; y <= body.y1; y += 1) {
    if (fromFront(y) > TEETH_FRONT_SHARE) continue;
    for (let x = body.x0; x <= body.x1; x += 1) {
      const at = y * width + x;
      const value = values[at];
      const isBone = value > CT_BONE_CUTOFF && value <= TOOTH_HU;
      if (
        region[at] === body.mark &&
        isBone &&
        Math.abs(x + 0.5 - centre) <= halfCells
      ) {
        cells += 1;
      }
    }
  }
  return cells * plan.cellWidthMm * plan.cellDepthMm;
}

const sameSinuses = (a, b) =>
  Math.abs(a.centreMm - b.centreMm) <= SINUS_SHIFT_MM &&
  Math.abs(a.gapMm - b.gapMm) <= SINUS_GAP_CHANGE_MM;

// Stretches of levels with sinuses, from the top: at most one level between two,
// the pair about where it was; MIN_SINUS_LEVELS of them at least, no higher than
// a sinus.
function sinusStretches(pairs, levelMm) {
  const stretches = [];
  let current = null;
  pairs.forEach((pair, n) => {
    if (!pair) return;
    if (current && n - current.last <= 2 && sameSinuses(current.pair, pair)) {
      current.last = n;
      current.levels += 1;
      current.pair = pair;
      return;
    }
    current = { first: n, last: n, levels: 1, pair };
    stretches.push(current);
  });
  return stretches.filter(
    (stretch) =>
      stretch.levels >= MIN_SINUS_LEVELS &&
      (stretch.last - stretch.first) * levelMm <= MAX_SINUS_STRETCH_MM,
  );
}

// Where the body of a level is on a plan's cells: the extent of its grid reading
// and a grid cell more, as cell indices.
function bodyCells(reading, plan, grid) {
  const { stride } = grid;
  const toCells = (from, to, at) => {
    const first = at[0];
    const step = at.length > 1 ? at[1] - at[0] : 1;
    const clamp = (n) => Math.min(Math.max(n, 0), at.length - 1);
    return [
      clamp(Math.floor(((from - 1) * stride - first) / step)),
      clamp(Math.ceil(((to + 2) * stride - 1 - first) / step)),
    ];
  };
  const [x0, x1] = toCells(reading.x0, reading.x1, plan.xs);
  const [y0, y1] = toCells(reading.y0, reading.y1, plan.ys);
  return { x0, x1, y0, y1 };
}

// The face check's levels: every SKULL_LEVEL_MM down the run, read as the skull
// check reads the run (over its outline and a grid cell more, about SKULL_CELL_MM
// apart), each with where its own body is.
function faceLevelPlans(run, grid, axes, spacing, dimensions, valueAt) {
  const { readings } = run;
  const { stride } = grid;
  const plan = voxelSkullPlan(run, grid, axes, spacing, dimensions, valueAt);
  const step = Math.max(
    1,
    Math.round(SKULL_LEVEL_MM / spacing[axes.superior.axis]),
  );
  const first = readings[0].level;
  const voxels = stepsBetween(
    first * stride,
    readings[readings.length - 1].level * stride,
    step,
  );
  return voxels.map((voxel) => {
    const n = Math.round(Math.abs(voxel / stride - first));
    const reading = readings[Math.min(n, readings.length - 1)];
    return {
      ...plan,
      levels: [voxel],
      levelMm: spacing[axes.superior.axis] * step,
      body: bodyCells(reading, plan, grid),
    };
  });
}

// Whether the run's levels hold a face: the maxillary sinuses over a stretch,
// with teeth below them or a skull ring above them. CT only. Read from the top
// down, as far as it takes. A ring above settles it once there are sinuses on two
// levels (the levels above read again, and tested as the skull check tests them);
// teeth only below a finished stretch, one with two levels above it without
// sinuses, as the levels below come in.
function runHasFace(run, grid, axes, spacing, dimensions, valueAt) {
  const plans = faceLevelPlans(run, grid, axes, spacing, dimensions, valueAt);
  // A spacing that isn't a number down the run leaves no levels to read.
  if (plans.length === 0) return false;
  const width = plans[0].xs.length;
  const height = plans[0].ys.length;
  const cells = width * height;
  const level = {
    width,
    height,
    region: new Int32Array(cells),
    stack: new Int32Array(cells),
    rowMin: new Int32Array(height),
    rowMax: new Int32Array(height),
    columnMin: new Int32Array(width),
    columnMax: new Int32Array(width),
  };
  const ringTest = {
    seen: new Uint8Array(cells),
    bone: new Uint8Array(cells),
    rows: new Uint8Array(cells),
    grown: new Uint8Array(cells),
    region: new Int32Array(cells),
    stack: new Int32Array(cells),
  };
  const rings = new Map();
  const isRing = (n) => {
    if (!rings.has(n)) {
      const values = readSkullLevels(plans[n], axes);
      rings.set(
        n,
        boneCouldCloseRoundSkull(values, plans[n]) &&
          isSkullLevel(closedInAt(values, plans[n], ringTest)),
      );
    }
    return rings.get(n);
  };
  const { levelMm } = plans[0];
  const teethLevels = Math.floor(TEETH_BELOW_SINUS_MM / levelMm);
  const ringLevels = Math.floor(RING_ABOVE_SINUS_MM / levelMm);
  const ringAbove = ({ first, last }) => {
    for (let n = Math.max(0, first - ringLevels); n <= last; n += 1) {
      if (isRing(n)) return true;
    }
    return false;
  };
  const frontLow = axes.posterior.sign > 0;
  const palates = new Map();
  const isPalate = (n) => {
    if (!palates.has(n)) {
      const values = readSkullLevels(plans[n], axes);
      palates.set(
        n,
        frontBoneMm2(values, plans[n], frontLow, level) >= MIN_PALATE_MM2,
      );
    }
    return palates.get(n);
  };
  // Teeth below a stretch's last level, with the palate on a level between (read
  // only once there are teeth).
  const teethUnderPalate = (last) => {
    const end = Math.min(last + teethLevels, teeth.length - 1);
    for (let m = last + 2; m <= end; m += 1) {
      if (!teeth[m]) continue;
      for (let between = last + 1; between < m; between += 1) {
        if (isPalate(between)) return true;
      }
    }
    return false;
  };
  const teeth = [];
  const dense = [];
  const pairs = [];
  for (let n = 0; n < plans.length; n += 1) {
    const values = readSkullLevels(plans[n], axes);
    const reading = readFaceLevel(values, plans[n], frontLow, level);
    teeth.push(hasTeeth(reading));
    dense.push(Boolean(reading) && reading.teeth.areaMm2 > 0);
    pairs.push(sinusesAt(reading));
    const isLast = n === plans.length - 1;
    for (const stretch of sinusStretches(pairs, levelMm)) {
      if (ringAbove(stretch)) return true;
      if (stretch.last >= n - 2 && !isLast) continue;
      // Teeth lie below the sinuses, with nothing as dense beside them: gas over
      // barium in a child's bowel has barium at its own levels.
      if (dense.slice(stretch.first, stretch.last + 1).some(Boolean)) continue;
      if (teethUnderPalate(stretch.last)) return true;
    }
  }
  return false;
}

function runBounds(readings) {
  return readings.reduce(
    (bounds, r) => ({
      x0: Math.min(bounds.x0, r.x0),
      x1: Math.max(bounds.x1, r.x1),
      y0: Math.min(bounds.y0, r.y0),
      y1: Math.max(bounds.y1, r.y1),
    }),
    { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity },
  );
}

// The range along a voxel axis, from grid cells to voxels.
function toVoxelRange(a, b, stride, length) {
  const min = Math.min(a, b) * stride;
  const max = Math.min((Math.max(a, b) + 1) * stride - 1, length - 1);
  return { min, max };
}

// The front half of the head, below the forehead when the crown is in view (when
// it isn't, there's no telling how far down the scan starts, so all of it).
function faceBox(run, grid, axes, dimensions) {
  const { readings, crownInView } = run;
  const top = crownInView ? FACE_TOP_BELOW_CROWN_MM : 0;
  const inFace = readings.filter(
    ({ belowCrownMm }) =>
      belowCrownMm >= top && belowCrownMm <= FACE_BOTTOM_BELOW_CROWN_MM,
  );
  const face = inFace.length > 0 ? inFace : readings;
  const { x0, x1, y0, y1 } = runBounds(readings);
  // Posterior is +y here, so the front is the low half of the voxel's "y" when
  // the axis runs posterior, and the high half when it runs anterior.
  const middle = Math.floor((y0 + y1) / 2);
  const [frontStart, frontEnd] =
    axes.posterior.sign > 0 ? [y0, middle] : [middle, y1];

  const ranges = [null, null, null];
  ranges[axes.left.axis] = toVoxelRange(
    x0,
    x1,
    grid.stride,
    dimensions[axes.left.axis],
  );
  ranges[axes.posterior.axis] = toVoxelRange(
    frontStart,
    frontEnd,
    grid.stride,
    dimensions[axes.posterior.axis],
  );
  ranges[axes.superior.axis] = toVoxelRange(
    face[0].level,
    face[face.length - 1].level,
    grid.stride,
    dimensions[axes.superior.axis],
  );
  return { i: ranges[0], j: ranges[1], k: ranges[2] };
}

// The levels from the top of the body down BENT_HEAD_SEARCH_MM, as a run whose
// outline is everything denser than air on them (a head bent onto the chest is
// part of the chest's outline, or beside it): the skull plans read a run's first
// and last level and its outline. Null without a body.
function bentHeadSpan(grid, axes, threshold, spacing, searchMm) {
  const levelCount = grid.size[axes.superior.axis];
  const levelFromTop = (n) => (axes.superior.sign > 0 ? levelCount - 1 - n : n);
  const levelMm = spacing[axes.superior.axis] * grid.stride;
  if (!(levelMm > 0)) return null;
  let topStep = 0;
  while (topStep < levelCount) {
    const reading = readLevel(
      grid,
      axes,
      levelFromTop(topStep),
      threshold,
      spacing,
    );
    if (reading && reading.areaMm2 >= MIN_AREA_MM2) break;
    topStep += 1;
  }
  if (topStep === levelCount) return null;
  const lastStep = Math.min(
    levelCount - 1,
    topStep + Math.floor(searchMm / levelMm),
  );
  const outline = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
  for (let step = topStep; step <= lastStep; step += 1) {
    const level = levelFromTop(step);
    const { mask, width } = crossSectionMask(grid, axes, level, threshold);
    for (let at = 0; at < mask.length; at += 1) {
      if (!mask[at]) continue;
      const x = at % width;
      const y = (at - x) / width;
      outline.x0 = Math.min(outline.x0, x);
      outline.x1 = Math.max(outline.x1, x);
      outline.y0 = Math.min(outline.y0, y);
      outline.y1 = Math.max(outline.y1, y);
    }
  }
  return {
    readings: [
      { ...outline, level: levelFromTop(topStep) },
      { ...outline, level: levelFromTop(lastStep) },
    ],
  };
}

// Where a face could be round a skull the bent-head search found: the brain's
// extent on the stretch's rings, FACE_ROUND_BRAIN_MM larger each way across and
// above, down to FACE_BOTTOM_BELOW_CROWN_MM below its top ring, in voxels.
function boxRoundSkull(plan, stretch, axes, spacing, dimensions) {
  const brain = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
  for (let n = stretch.first; n <= stretch.last; n += 1) {
    const inside = stretch.insides.get(n);
    if (!inside) continue;
    brain.x0 = Math.min(brain.x0, inside.x0);
    brain.x1 = Math.max(brain.x1, inside.x1);
    brain.y0 = Math.min(brain.y0, inside.y0);
    brain.y1 = Math.max(brain.y1, inside.y1);
  }
  const voxelsFor = (mm, axis) => Math.round(mm / spacing[axis]);
  const around = (from, to, axis) => {
    const margin = voxelsFor(
      plan.faceEitherWay ? FACE_ROUND_TURNED_BRAIN_MM : FACE_ROUND_BRAIN_MM,
      axis,
    );
    return {
      min: clampTo(Math.min(from, to) - margin, dimensions[axis]),
      max: clampTo(Math.max(from, to) + margin, dimensions[axis]),
    };
  };
  const { superior, posterior, left } = axes;
  const top = plan.levels[stretch.first];
  const end = plan.levels[stretch.last];
  const up = superior.sign;
  const ranges = [null, null, null];
  ranges[left.axis] = around(plan.xs[brain.x0], plan.xs[brain.x1], left.axis);
  ranges[posterior.axis] = around(
    plan.ys[brain.y0],
    plan.ys[brain.y1],
    posterior.axis,
  );
  const faceReach = voxelsFor(FACE_BOTTOM_BELOW_CROWN_MM, superior.axis);
  // Read across the body, down is down. Read from the front or the side, the face
  // could lie either way along the levels.
  const above = plan.faceEitherWay
    ? Math.min(top, end) - faceReach
    : top + up * voxelsFor(FACE_ROUND_BRAIN_MM, superior.axis);
  const below = plan.faceEitherWay
    ? Math.max(top, end) + faceReach
    : top - up * faceReach;
  ranges[superior.axis] = {
    min: clampTo(Math.min(above, below), dimensions[superior.axis]),
    max: clampTo(Math.max(above, below), dimensions[superior.axis]),
  };
  return { i: ranges[0], j: ranges[1], k: ranges[2] };
}

// The search's span and axes as read from the front. A head bent so far over, or
// carried so far forward that it runs off the front of the image, shows no closed
// ring across the body: its ring is whole when it's cut this way or from the side.
function spanFromFront({ readings: [top, bottom] }, axes) {
  const sides = {
    x0: top.x0,
    x1: top.x1,
    y0: Math.min(top.level, bottom.level),
    y1: Math.max(top.level, bottom.level),
  };
  return {
    span: {
      readings: [
        { ...sides, level: top.y0 },
        { ...sides, level: top.y1 },
      ],
    },
    axes: {
      superior: axes.posterior,
      posterior: axes.superior,
      left: axes.left,
    },
  };
}

// The same, as read from the side: for a head lying over on its side.
function spanFromSide({ readings: [top, bottom] }, axes) {
  const sides = {
    x0: Math.min(top.level, bottom.level),
    x1: Math.max(top.level, bottom.level),
    y0: top.y0,
    y1: top.y1,
  };
  return {
    span: {
      readings: [
        { ...sides, level: top.x0 },
        { ...sides, level: top.x1 },
      ],
    },
    axes: {
      superior: axes.left,
      posterior: axes.posterior,
      left: axes.superior,
    },
  };
}

// The zone round a skull found in a span read along the given axes, or null.
function skullZoneIn(span, axes, volume, grid, faceEitherWay) {
  const { spacing, dimensions, valueAt } = volume;
  const plan = {
    ...voxelSkullPlan(
      span,
      grid,
      axes,
      spacing,
      dimensions,
      valueAt,
      faceEitherWay
        ? { levelMm: TURNED_LEVEL_MM, maxSamples: MAX_TURNED_SAMPLES }
        : {},
    ),
    testEveryStretch: true,
    faceEitherWay,
  };
  const stretch = skullStretch(plan, axes);
  if (!stretch) return null;
  return {
    box: boxRoundSkull(plan, stretch, axes, spacing, dimensions),
    crownInView: false,
    skullInView: true,
    faceInView: false,
  };
}

const CELL_KEY_BASE = 4096;
const cellKey = ([x, y, z]) => x + CELL_KEY_BASE * (y + CELL_KEY_BASE * z);

// The eight voxel steps round a voxel, within its slice, SOLID_REACH_MM away.
function solidOffsets(axes, spacing) {
  const leftSteps = Math.max(
    1,
    Math.round(SOLID_REACH_MM / spacing[axes.left.axis]),
  );
  const backSteps = Math.max(
    1,
    Math.round(SOLID_REACH_MM / spacing[axes.posterior.axis]),
  );
  const directions = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [0.7, 0.7],
    [0.7, -0.7],
    [-0.7, 0.7],
    [-0.7, -0.7],
  ];
  return directions.map(([across, back]) => {
    const offset = [0, 0, 0];
    offset[axes.left.axis] = Math.round(across * leftSteps);
    offset[axes.posterior.axis] = Math.round(back * backSteps);
    return offset;
  });
}

// Whether every voxel at the offsets round (i, j, k) is solid too, inside the volume.
function isSolidAround(plan, dimensions, offsets, i, j, k) {
  for (const [a, b, c] of offsets) {
    const [x, y, z] = [i + a, j + b, k + c];
    const inside =
      x >= 0 &&
      y >= 0 &&
      z >= 0 &&
      x < dimensions[0] &&
      y < dimensions[1] &&
      z < dimensions[2];
    if (!inside || !(plan.valueAt(x, y, z) > SOLID_HU)) return false;
  }
  return true;
}

// The plan's voxels that are solid all round, by their place on the read's lattice.
function solidCores(plan, axes, spacing, dimensions) {
  const along = [];
  along[axes.superior.axis] = plan.levels;
  along[axes.posterior.axis] = plan.ys;
  along[axes.left.axis] = plan.xs;
  const [is, js, ks] = along;
  const stepOf = (list) => (list.length > 1 ? Math.abs(list[1] - list[0]) : 1);
  const steps = [stepOf(is), stepOf(js), stepOf(ks)];
  const offsets = solidOffsets(axes, spacing);
  const cores = new Map();
  for (const k of ks) {
    for (const j of js) {
      for (const i of is) {
        const value = plan.valueAt(i, j, k);
        if (!(value > SOLID_HU)) continue;
        if (!isSolidAround(plan, dimensions, offsets, i, j, k)) continue;
        const voxel = [i, j, k];
        const at = voxel.map((v, axis) => Math.round(v / steps[axis]));
        cores.set(cellKey(at), {
          at,
          voxel,
          value,
          mm: voxel.map((v, axis) => v * spacing[axis]),
        });
      }
    }
  }
  return cores;
}

// The cells next to one (and itself), keys only.
function neighbourKeys([x, y, z]) {
  const keys = [];
  for (let dz = -1; dz <= 1; dz += 1) {
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        if (x + dx >= 0 && y + dy >= 0 && z + dz >= 0) {
          keys.push(cellKey([x + dx, y + dy, z + dz]));
        }
      }
    }
  }
  return keys;
}

// The cores in lumps, each joined to the next through touching cells of the lattice.
function lumpsOf(cores) {
  const seen = new Set();
  const lumps = [];
  for (const [key, start] of cores) {
    if (seen.has(key)) continue;
    seen.add(key);
    const lump = [];
    const queue = [start];
    while (queue.length > 0) {
      const next = queue.pop();
      lump.push(next);
      for (const near of neighbourKeys(next.at)) {
        if (cores.has(near) && !seen.has(near)) {
          seen.add(near);
          queue.push(cores.get(near));
        }
      }
    }
    lumps.push(lump);
  }
  return lumps;
}

// The lowest and highest of a value over a list.
function extentOf(list, valueOf) {
  let [low, high] = [Infinity, -Infinity];
  for (const item of list) {
    const value = valueOf(item);
    if (value < low) low = value;
    if (value > high) high = value;
  }
  return [low, high];
}

// A lump's sides in mm along the volume's axes, longest first.
function lumpSides(lump) {
  return [0, 1, 2]
    .map((axis) => {
      const [low, high] = extentOf(lump, (core) => core.mm[axis]);
      return high - low;
    })
    .sort((a, b) => b - a);
}

// Whether a lump reaches a density and has a size and shape that teeth can have.
function isToothLump(lump, peakHu, coreMm3) {
  if (lump.length * coreMm3 > MAX_TOOTH_LUMP_MM3) return false;
  if (!lump.some((core) => core.value > peakHu)) return false;
  const sides = lumpSides(lump);
  const isLongAndThin =
    sides[0] > MAX_THIN_LUMP_LONGEST_MM && sides[1] < MIN_LONG_LUMP_SECOND_MM;
  return (
    !isLongAndThin && sides.every((side, n) => side <= TOOTH_LUMP_MAX_MM[n])
  );
}

// A lump's mean position in each TEETH_POINT_MM cell it fills.
function lumpPoints(lump) {
  const cells = new Map();
  for (const { mm } of lump) {
    const key = cellKey(mm.map((v) => Math.floor(v / TEETH_POINT_MM)));
    if (!cells.has(key)) cells.set(key, { sum: [0, 0, 0], count: 0 });
    const cell = cells.get(key);
    mm.forEach((v, axis) => {
      cell.sum[axis] += v;
    });
    cell.count += 1;
  }
  return [...cells.values()].map(({ sum, count }) => ({
    mm: sum.map((v) => v / count),
  }));
}

const distanceMm = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// The lumps in groups, each within TEETH_LINK_MM of another in its group.
function linkedLumps(lumps) {
  const centres = lumps.map((lump) => shapeOfPoints(lump).centre);
  const seen = new Set();
  const groups = [];
  for (let first = 0; first < lumps.length; first += 1) {
    if (seen.has(first)) continue;
    seen.add(first);
    const members = [];
    const queue = [first];
    while (queue.length > 0) {
      const next = queue.pop();
      members.push(lumps[next]);
      for (let other = 0; other < lumps.length; other += 1) {
        if (
          !seen.has(other) &&
          distanceMm(centres[next], centres[other]) <= TEETH_LINK_MM
        ) {
          seen.add(other);
          queue.push(other);
        }
      }
    }
    groups.push(members);
  }
  return groups;
}

// The eigenvalues of a symmetric 3x3 matrix, largest first.
function symmetricEigenvalues(a, b, c, d, e, f) {
  // [[a, b, c], [b, d, e], [c, e, f]]
  const off = b * b + c * c + e * e;
  const q = (a + d + f) / 3;
  const p = Math.sqrt(
    ((a - q) ** 2 + (d - q) ** 2 + (f - q) ** 2 + 2 * off) / 6,
  );
  if (p === 0) return [q, q, q];
  const [aa, dd, ff] = [(a - q) / p, (d - q) / p, (f - q) / p];
  const [bb, cc, ee] = [b / p, c / p, e / p];
  const det =
    aa * (dd * ff - ee * ee) -
    bb * (bb * ff - ee * cc) +
    cc * (bb * ee - dd * cc);
  const angle = Math.acos(Math.min(1, Math.max(-1, det / 2))) / 3;
  const largest = q + 2 * p * Math.cos(angle);
  const smallest = q + 2 * p * Math.cos(angle + (2 * Math.PI) / 3);
  return [largest, 3 * q - largest - smallest, smallest];
}

// A set of points' centre, and their spread in mm along their main directions.
function shapeOfPoints(points) {
  const centre = [0, 1, 2].map(
    (axis) =>
      points.reduce((sum, point) => sum + point.mm[axis], 0) / points.length,
  );
  const m = [0, 0, 0, 0, 0, 0];
  for (const { mm } of points) {
    const [x, y, z] = mm.map((v, axis) => v - centre[axis]);
    m[0] += x * x;
    m[1] += x * y;
    m[2] += x * z;
    m[3] += y * y;
    m[4] += y * z;
    m[5] += z * z;
  }
  const spreads = symmetricEigenvalues(...m.map((v) => v / points.length)).map(
    (value) => Math.sqrt(Math.max(0, value)),
  );
  return { centre, spreads };
}

const within = (value, [low, high]) => value >= low && value <= high;

// Whether points lie like the teeth of a dental arch: enough of them, long, with
// some width, thin, and with nothing at the centre, where the mouth is.
function liesLikeAnArch(points) {
  if (points.length < MIN_TEETH_POINTS) return false;
  const { centre, spreads } = shapeOfPoints(points);
  const [longest, middle, shortest] = spreads;
  return (
    within(longest, TEETH_LONGEST_MM) &&
    within(middle, TEETH_MIDDLE_MM) &&
    shortest <= MAX_TEETH_SHORTEST_MM &&
    points.every(({ mm }) => distanceMm(mm, centre) >= MIN_TEETH_HOLLOW_MM)
  );
}

// Whether a group of lumps has enough of a real tooth's size.
const hasEnoughTeeth = (group) =>
  group.filter((lump) => lump.length >= MIN_LUMP_CORES).length >=
  MIN_TOOTH_LUMPS;

// Where a face could be round teeth: their extent, as much larger each way as round
// a skull found with the head any way round.
function zoneRoundTeeth(group, spacing, dimensions) {
  const cores = group.flat();
  const rangeAlong = (axis) => {
    const [low, high] = extentOf(cores, (core) => core.voxel[axis]);
    const margin = Math.round(FACE_ROUND_TURNED_BRAIN_MM / spacing[axis]);
    return {
      min: clampTo(low - margin, dimensions[axis]),
      max: clampTo(high + margin, dimensions[axis]),
    };
  };
  return {
    box: { i: rangeAlong(0), j: rangeAlong(1), k: rangeAlong(2) },
    crownInView: false,
    skullInView: false,
    faceInView: true,
  };
}

// Whether the top of the body is no wider than a head or a neck. A body reaching
// both sides of the image is wider than it shows: a field of view set on the spine.
function topOfBodyIsNarrow(span, grid, axes, threshold, spacing) {
  const { level } = span.readings[0];
  const top = readLevel(grid, axes, level, threshold, spacing);
  if (!top) return false;
  const lastCell = grid.size[axes.left.axis] - 1;
  if (top.x0 === 0 && top.x1 === lastCell) return false;
  const cellMm = spacing[axes.left.axis] * grid.stride;
  return (top.x1 - top.x0 + 1) * cellMm <= MAX_TEETH_TOP_WIDTH_MM;
}

// How far the body reaches along a row of the grid from `from`, one way, going on
// over gaps of air up to `maxGap` cells.
function bodyEdgeFrom(isBody, from, direction, length, maxGap) {
  let edge = from;
  let gap = 0;
  for (let x = from + direction; x >= 0 && x < length; x += direction) {
    if (isBody(x)) {
      edge = x;
      gap = 0;
    } else {
      gap += 1;
      if (gap > maxGap) break;
    }
  }
  return edge;
}

// Whether the body is no wider than a head across some teeth, on every row near
// their middle: a head bent down between the shoulders is, and a chest or a hip isn't,
// even near its front or back edge, where one row alone would read short.
function isHeadSizedAcross(points, grid, axes, threshold, spacing) {
  const { centre } = shapeOfPoints(points);
  const cellOn = (axis) =>
    Math.round(centre[axis] / (spacing[axis] * grid.stride));
  const { mask, width, height } = crossSectionMask(
    grid,
    axes,
    cellOn(axes.superior.axis),
    threshold,
  );
  const cellMm = spacing[axes.left.axis] * grid.stride;
  const maxGap = Math.round(TEETH_MOUTH_GAP_MM / cellMm);
  const rowReach = Math.round(
    TEETH_WIDTH_ROWS_MM / (spacing[axes.posterior.axis] * grid.stride),
  );
  const middle = cellOn(axes.left.axis);
  const centreRow = cellOn(axes.posterior.axis);
  const lastRow = Math.min(height - 1, centreRow + rowReach);
  for (let row = Math.max(0, centreRow - rowReach); row <= lastRow; row += 1) {
    const isBody = (x) => mask[row * width + x] === 1;
    const low = bodyEdgeFrom(isBody, middle, -1, width, maxGap);
    const high = bodyEdgeFrom(isBody, middle, 1, width, maxGap);
    const reachesBothSides = low === 0 && high === width - 1;
    const tooWide = (high - low + 1) * cellMm > MAX_TEETH_TOP_WIDTH_MM;
    if (reachesBothSides || tooWide) return false;
  }
  return true;
}

// Whether a lump is too long and thin for a tooth, on a coarse read.
function isThinPlate(lump) {
  const [longest, second] = lumpSides(lump);
  return longest > COARSE_THIN_LONGEST_MM && second < COARSE_THIN_SECOND_MM;
}

// The group of lumps at a density limit that lies like an arch of teeth, in a place
// `fitsHead` allows, if any.
function teethAtPeak(lumps, peakHu, coreMm3, fitsHead) {
  const toothLumps = lumps.filter((lump) => isToothLump(lump, peakHu, coreMm3));
  return linkedLumps(toothLumps).find((group) => {
    if (!hasEnoughTeeth(group)) return false;
    const points = group.flatMap(lumpPoints);
    return liesLikeAnArch(points) && fitsHead(points);
  });
}

// Teeth near the top of a CT with no skull to be found, and the zone round them.
// Null when there are none, when the body is wider than a head or a neck both at its
// top and across them, or when its pixels are too coarse to tell.
function findLooseTeeth(span, axes, volume, grid, threshold) {
  const { spacing, dimensions, valueAt } = volume;
  const pixelOver = (mm) =>
    spacing[axes.left.axis] > mm || spacing[axes.posterior.axis] > mm;
  if (pixelOver(MAX_TEETH_PIXEL_MM)) return null;
  const coarse = pixelOver(COARSE_TEETH_PIXEL_MM);
  const searched = coarse
    ? bentHeadSpan(grid, axes, threshold, spacing, COARSE_TEETH_SEARCH_MM)
    : span;
  const plan = voxelSkullPlan(
    searched,
    grid,
    axes,
    spacing,
    dimensions,
    valueAt,
    TEETH_READ,
  );
  const solidLumps = lumpsOf(solidCores(plan, axes, spacing, dimensions));
  const lumps = coarse
    ? solidLumps.filter((lump) => !isThinPlate(lump))
    : solidLumps;
  const coreMm3 = plan.cellWidthMm * plan.cellDepthMm * plan.levelMm;
  const narrowTop = topOfBodyIsNarrow(span, grid, axes, threshold, spacing);
  const fitsHead = (points) =>
    narrowTop || isHeadSizedAcross(points, grid, axes, threshold, spacing);
  const peaks = narrowTop ? TOOTH_PEAKS_HU : WIDE_TOP_TOOTH_PEAKS_HU;
  for (const peakHu of peaks) {
    const teeth = teethAtPeak(lumps, peakHu, coreMm3, fitsHead);
    if (teeth) return zoneRoundTeeth(teeth, spacing, dimensions);
  }
  return null;
}

// A CT's skull anywhere near the top of its body, read from the voxels across the
// body, then from the front and from the side, or else its teeth, and the zone
// round them. Null when there's neither.
function findBentHead(volume, grid, axes, threshold) {
  const { spacing } = volume;
  const span = bentHeadSpan(
    grid,
    axes,
    threshold,
    spacing,
    BENT_HEAD_SEARCH_MM,
  );
  if (!span) return null;
  const across = skullZoneIn(span, axes, volume, grid, false);
  if (across) return across;
  const deeper = bentHeadSpan(grid, axes, threshold, spacing, TURNED_SEARCH_MM);
  for (const view of [
    spanFromFront(deeper, axes),
    spanFromSide(deeper, axes),
  ]) {
    const zone = skullZoneIn(view.span, view.axes, volume, grid, true);
    if (zone) return zone;
  }
  return findLooseTeeth(span, axes, volume, grid, threshold);
}

// A stack that isn't cut head to foot can have slices much closer together than its
// pixels, as PET reformats do. One stride over all three axes then gives long thin
// cells, which the head search's outlines aren't made for: its opening hardly thins
// them, so a head stays joined to the arms beside it. Its slices are read about a
// pixel apart instead. CT reads well as it is, and head-to-foot stacks aren't touched.
const MIN_UNEVEN_STACK = 1.5;

/**
 * The volume as the face check should read it.
 *
 * @param {object} volume
 * @param {number[]} volume.dimensions
 * @param {number[]} volume.spacing
 * @param {number[]} volume.direction nine numbers, rows are the voxel axes
 * @param {string} [volume.modality]
 * @returns {{dimensions: number[], spacing: number[],
 *   sliceAt: (k: number) => number, boxInVolume: (box: object) => object}}
 *   `sliceAt` turns a slice of the returned stack into one of the volume, and
 *   `boxInVolume` does that for a box findFaceZone found in the returned stack.
 */
export function evenedStack({ dimensions, spacing, direction, modality }) {
  const unchanged = {
    dimensions,
    spacing,
    sliceAt: (k) => k,
    boxInVolume: (box) => box,
  };
  const axes = patientAxes(direction);
  if (!axes || axes.superior.axis === 2 || modality === "CT") return unchanged;
  const ratio = Math.max(spacing[0], spacing[1]) / spacing[2];
  if (!(ratio >= MIN_UNEVEN_STACK)) return unchanged;
  const lastSlice = dimensions[2] - 1;
  const sliceAt = (k) => Math.min(lastSlice, Math.round(k * ratio));
  return {
    dimensions: [
      dimensions[0],
      dimensions[1],
      Math.floor(lastSlice / ratio) + 1,
    ],
    spacing: [spacing[0], spacing[1], spacing[2] * ratio],
    sliceAt,
    boxInVolume: (box) => ({
      ...box,
      k: { min: sliceAt(box.k.min), max: sliceAt(box.k.max) },
    }),
  };
}

/**
 * Whether a body part named in a header rules a face in, out, or says nothing.
 *
 * @param {string} [bodyPart]
 * @returns {"head" | "other" | "unknown"}
 */
export function headFromBodyPart(bodyPart) {
  if (!bodyPart) return "unknown";
  if (IS_A_HEAD.test(bodyPart)) return "head";
  return NOT_A_HEAD.test(bodyPart) ? "other" : "unknown";
}

/**
 * Where a face could be in a volume.
 *
 * @param {object} volume
 * @param {{values: Float32Array, size: number[], stride: number}} volume.grid
 *   from sampleVolume
 * @param {number[]} volume.dimensions
 * @param {number[]} volume.spacing
 * @param {number[]} volume.direction nine numbers, rows are the voxel axes
 * @param {(i: number, j: number, k: number) => number} [volume.valueAt] the
 *   voxels sampleVolume read, for the skull check to read finely. Without it the
 *   check reads the grid, whose cells can step over a skull.
 * @param {boolean} [volume.lookForSkull] false leaves the skull check out, when
 *   the header already says it's a head, and the face check with it
 * @param {string} [volume.modality] the series' DICOM modality, when known. A
 *   PET, or a volume with no modality whose field of view is a PET's, is searched
 *   again when the first search finds no head in it, or one with a trunk above
 *   it; anything named otherwise isn't.
 * @param {boolean} [volume.attenuationCorrected] false for a PET that says it
 *   isn't attenuation-corrected (NAC): only that one is also searched from its
 *   brain. True for one that says it is: its faint body can be told from the air.
 * @returns {{box: object, crownInView: boolean, skullInView: boolean,
 *   faceInView: boolean} | null}
 *   `box` is in voxels, as `{i, j, k}` each with `min` and `max`. `skullInView`
 *   says a skull was seen in the head, which only CT can show, or, with valueAt,
 *   anywhere near the top of the body (a head bent far forward). `faceInView`
 *   says a face's own anatomy was seen where the skull wasn't: CT, with valueAt
 *   only.
 */
export function findFaceZone({
  grid,
  dimensions,
  spacing,
  direction,
  valueAt,
  lookForSkull = true,
  modality,
  attenuationCorrected,
}) {
  const axes = patientAxes(direction);
  if (!axes) return null;
  const threshold = bodyThreshold(grid.values);
  if (threshold === null) return null;
  const isCt = threshold === CT_AIR_CUTOFF;
  // Only from the voxels: on the grid a skull's ring is too often stepped over.
  const bentHead = () =>
    lookForSkull && isCt && valueAt
      ? findBentHead({ spacing, dimensions, valueAt }, grid, axes, threshold)
      : null;
  const run =
    !isCt && isPet(modality, dimensions, spacing, axes)
      ? findPetRun(grid, axes, threshold, spacing, attenuationCorrected)
      : findHeadRun(grid, axes, threshold, spacing);
  if (!run) return bentHead();
  const skullPlan = () =>
    valueAt
      ? voxelSkullPlan(run, grid, axes, spacing, dimensions, valueAt)
      : gridSkullPlan(run, grid, axes, spacing);
  const skullInView = lookForSkull && isCt && runHasSkull(skullPlan(), axes);
  const faceInView =
    lookForSkull &&
    isCt &&
    !skullInView &&
    Boolean(valueAt) &&
    runHasFace(run, grid, axes, spacing, dimensions, valueAt);
  const zone = {
    box: faceBox(run, grid, axes, dimensions),
    crownInView: run.crownInView,
    skullInView,
    faceInView,
  };
  // A stretch with neither in it can be a neck or a chest below a bent head.
  return skullInView || faceInView ? zone : (bentHead() ?? zone);
}
