/**
 * DICOM SEG segments over the Explorer's preview: which SEG goes with the
 * chosen exam, and its segments painted into the preview copy's grid, a
 * label a voxel, for the flat views and the 3D to colour.
 *
 * A SEG exam is previewed over the image series it was drawn on (as the
 * viewer shows it), and an image exam with the first SEG drawn on its frame
 * of reference. Segments are placed by where each frame lies in the patient,
 * so a copy that keeps only some slices still gets them on the right ones.
 *
 * Only the usual SEG is read: uncompressed, a bit or a byte a voxel. Any
 * other kind leaves the preview without segments, and the viewer still
 * shows them.
 */
import dcmjs from "dcmjs";
import { useEffect, useMemo, useState } from "react";

import { describeError } from "@/lib/describeError";
import { requestJSON } from "@/lib/http";
import { fetchFileAsArrayBuffer, getFiles } from "@/utilities";

import { setUnlisted } from "./previewVolume";

const { DicomMessage, DicomMetaDictionary } = dcmjs.data;
const { Normalizer } = dcmjs.normalizers;

const UNPACKED_SYNTAXES = new Set(["1.2.840.10008.1.2", "1.2.840.10008.1.2.1"]);
// Colours for segments whose SEG names none.
const FALLBACK_COLORS = [
  [0.96, 0.42, 0.42],
  [0.4, 0.78, 0.45],
  [0.38, 0.6, 1],
  [0.98, 0.78, 0.3],
  [0.75, 0.5, 0.95],
  [0.3, 0.85, 0.85],
];
// Labels are a byte a voxel; more segments than this aren't shown.
const MOST_SEGMENTS = 255;

export class SegNotShown extends Error {
  constructor(reason) {
    super(reason);
    this.name = "SegNotShown";
  }
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const firstOf = (value) => (Array.isArray(value) ? value[0] : value);
const listOf = (value) => (value == null ? [] : [].concat(value));
const isTriple = (value) =>
  value?.length === 3 && Array.from(value).every(Number.isFinite);

/**
 * Which exam's images the preview shows, and which SEG it lays over them.
 *
 * @param {string} iec the chosen exam
 * @param {string | undefined} modality what its details say it is
 * @returns {Promise<{ imagesId: string, segId: string | null }>}
 */
export async function segPlanOf(iec, modality) {
  let others = [];
  try {
    const answer = await requestJSON(`/papi/v1/iecs/${iec}/other_iecs_in_for`);
    others = Array.isArray(answer) ? answer : [];
  } catch (error) {
    console.warn(
      `[previewSegments] no series beside ${iec}:`,
      describeError(error),
    );
  }
  const idOf = (item) => String(item.image_equivalence_class_id);
  if (modality === "SEG") {
    const base = others.find((item) => item.modality !== "SEG");
    // A SEG with no image series shows its own frames, without segments.
    return base
      ? { imagesId: idOf(base), segId: iec }
      : { imagesId: iec, segId: null };
  }
  const seg = others.find((item) => item.modality === "SEG");
  return { imagesId: iec, segId: seg ? idOf(seg) : null };
}

function colorOf(segment, index) {
  const lab = segment?.RecommendedDisplayCIELabValue;
  if (isTriple(lab)) return dcmjs.data.Colors.dicomlab2RGB(Array.from(lab));
  return FALLBACK_COLORS[index % FALLBACK_COLORS.length];
}

// Each frame's place, size and segment, wherever the file says them.
function framesOf(seg) {
  const shared = firstOf(seg.SharedFunctionalGroupsSequence) ?? {};
  const sharedOf = (name) => firstOf(shared[name]);
  return listOf(seg.PerFrameFunctionalGroupsSequence)
    .map((frame, index) => {
      const own = (name) => firstOf(frame[name]) ?? sharedOf(name);
      const orientation = own(
        "PlaneOrientationSequence",
      )?.ImageOrientationPatient;
      const measures = own("PixelMeasuresSequence");
      const spacing = measures?.PixelSpacing;
      return {
        index,
        position: own("PlanePositionSequence")?.ImagePositionPatient,
        rowCosines: orientation && Array.from(orientation).slice(0, 3),
        columnCosines: orientation && Array.from(orientation).slice(3, 6),
        // PixelSpacing is between rows, then between columns.
        rowSpacing: spacing && Number(spacing[0]),
        columnSpacing: spacing && Number(spacing[1]),
        // How deep a frame reaches, in mm: from one to the next, or else
        // its thickness.
        depth: Number(
          measures?.SpacingBetweenSlices ?? measures?.SliceThickness ?? NaN,
        ),
        segment: own("SegmentIdentificationSequence")?.ReferencedSegmentNumber,
      };
    })
    .filter(
      (frame) =>
        isTriple(frame.position) &&
        isTriple(frame.rowCosines) &&
        isTriple(frame.columnCosines) &&
        frame.rowSpacing > 0 &&
        frame.columnSpacing > 0 &&
        Number.isInteger(frame.segment),
    );
}

/** The SEG file, opened: its frames and bits, and its segments' colours. */
function parseSeg(buffer) {
  const file = DicomMessage.readFile(buffer);
  const syntax = file.meta["00020010"]?.Value?.[0];
  const dataset = DicomMetaDictionary.naturalizeDataset(file.dict);
  const seg = Normalizer.normalizeToDataset([dataset]);
  const bits = firstOf(seg.PixelData);
  if (!UNPACKED_SYNTAXES.has(syntax) || !(bits instanceof ArrayBuffer)) {
    throw new SegNotShown("its frames are compressed");
  }
  const bitsPerVoxel = seg.BitsAllocated === 1 ? 1 : 8;
  if (bitsPerVoxel === 8 && seg.BitsAllocated !== 8) {
    throw new SegNotShown("its voxels aren't a bit or a byte");
  }
  const segments = listOf(seg.SegmentSequence);
  const colors = new Map(
    segments.map((segment, index) => [
      segment.SegmentNumber ?? index + 1,
      colorOf(segment, index),
    ]),
  );
  return {
    rows: seg.Rows,
    columns: seg.Columns,
    bitsPerVoxel,
    bits: new Uint8Array(bits),
    frames: framesOf(seg),
    colors,
  };
}

/**
 * A SEG exam's file, read.
 *
 * @param {string} segIec
 * @throws {SegNotShown} for a SEG this preview doesn't read
 */
export async function readSegExam(segIec) {
  const fileIds = await getFiles(segIec);
  if (!fileIds?.length) throw new SegNotShown("it has no file");
  if (fileIds.length > 1) throw new SegNotShown("it has several files");
  return parseSeg(await fetchFileAsArrayBuffer(fileIds[0]));
}

/**
 * Calls `visit(column, row)` for each voxel of frame `index` that is in its
 * segment. Bytes with nothing set are passed over whole.
 */
function eachSetVoxel(seg, index, visit) {
  const { rows, columns, bits, bitsPerVoxel } = seg;
  const length = rows * columns;
  const first = index * length;
  if (bitsPerVoxel === 8) {
    for (let at = 0; at < length; at += 1) {
      if (bits[first + at]) visit(at % columns, Math.floor(at / columns));
    }
    return;
  }
  const lastBit = first + length - 1;
  for (let byte = first >> 3; byte <= lastBit >> 3; byte += 1) {
    const value = bits[byte];
    if (!value) continue;
    for (let bit = 0; bit < 8; bit += 1) {
      const place = byte * 8 + bit - first;
      if (value & (1 << bit) && place >= 0 && place < length) {
        visit(place % columns, Math.floor(place / columns));
      }
    }
  }
}

/**
 * The copy's voxels along one axis that a SEG voxel covers: those whose
 * middles lie from `low` to `high` (in exam pixels, a pixel's middle at its
 * number). A SEG voxel smaller than the copy's covers no middle, and takes
 * the voxel it lies in.
 */
function voxelSpan(low, high, scale, count) {
  let first = Math.ceil((low + 0.5) * scale - 0.5);
  let last = Math.ceil((high + 0.5) * scale - 0.5) - 1;
  if (last < first) {
    first = Math.floor(((low + high) / 2 + 0.5) * scale);
    last = first;
  }
  return [Math.max(0, first), Math.min(count - 1, last)];
}

/**
 * The SEG's segments in the copy's grid: `labels`, a label a voxel (0 for
 * none, N for the Nth segment), and `colors`, entry N-1 the Nth segment's
 * colour (0 to 1 a channel). Null for a copy whose place in the patient
 * isn't known.
 *
 * @param {object} volume a complete preview copy (previewVolume.js)
 * @param {object} seg readSegExam's answer
 */
export function segLabelsFor(volume, seg) {
  const { source, size, frameNumbers } = volume;
  if (!source) return null;
  const [width, height, depth] = size;
  const labels = new Uint8Array(width * height * depth);
  // The copy's slice that keeps each of the exam's frames.
  const sliceOfFrame = new Map();
  frameNumbers.forEach((number, slice) => {
    if (number) sliceOfFrame.set(number - 1, slice);
  });
  const numbers = [...new Set(seg.frames.map((frame) => frame.segment))]
    .sort((a, b) => a - b)
    .slice(0, MOST_SEGMENTS);
  const labelOf = new Map(numbers.map((number, index) => [number, index + 1]));
  const { columns, rows, rowCosines, columnCosines, normal, step } = source;
  const toX = width / columns;
  const toY = height / rows;

  for (const frame of seg.frames) {
    const label = labelOf.get(frame.segment);
    if (!label) continue;
    // The exam's frames the SEG frame's slab covers (half a frame each way
    // when the SEG doesn't say how deep it is): one each when it was drawn
    // on these images, more or fewer when on another series.
    const along = dot(sub(frame.position, source.firstPosition), normal) / step;
    const reach = frame.depth > 0 ? frame.depth / 2 / Math.abs(step) : 0.5;
    const slices = [];
    const lastFrame = Math.floor(along + reach + 1e-6);
    for (let f = Math.ceil(along - reach - 1e-6); f <= lastFrame; f += 1) {
      if (sliceOfFrame.has(f)) slices.push(sliceOfFrame.get(f));
    }
    if (slices.length === 0) continue;
    // From the frame's voxel (c, r) to the copy's (x, y): through the
    // patient, so a SEG of another size or lying turned still lands right.
    const corner = sub(frame.position, source.firstPosition);
    const across = (direction, spacing) => [
      (dot(direction, rowCosines) * spacing) / source.columnSpacing,
      (dot(direction, columnCosines) * spacing) / source.rowSpacing,
    ];
    const [c0x, c0y] = [
      dot(corner, rowCosines) / source.columnSpacing,
      dot(corner, columnCosines) / source.rowSpacing,
    ];
    const [cxPerColumn, cyPerColumn] = across(
      frame.rowCosines,
      frame.columnSpacing,
    );
    const [cxPerRow, cyPerRow] = across(frame.columnCosines, frame.rowSpacing);
    // Half a SEG voxel's width and height, in exam pixels.
    const halfX = (Math.abs(cxPerColumn) + Math.abs(cxPerRow)) / 2;
    const halfY = (Math.abs(cyPerColumn) + Math.abs(cyPerRow)) / 2;
    eachSetVoxel(seg, frame.index, (c, r) => {
      const x = c0x + cxPerColumn * c + cxPerRow * r;
      const y = c0y + cyPerColumn * c + cyPerRow * r;
      const [left, right] = voxelSpan(x - halfX, x + halfX, toX, width);
      const [top, bottom] = voxelSpan(y - halfY, y + halfY, toY, height);
      for (const slice of slices) {
        const sliceStart = slice * width * height;
        for (let row = top; row <= bottom; row += 1) {
          const rowStart = sliceStart + row * width;
          labels.fill(label, rowStart + left, rowStart + right + 1);
        }
      }
    });
  }
  return {
    labels,
    colors: numbers.map(
      (number, index) =>
        seg.colors.get(number) ??
        FALLBACK_COLORS[index % FALLBACK_COLORS.length],
    ),
  };
}

const NO_PLAN = { imagesId: null, segId: null, waiting: false };

/**
 * Which exam's images the preview loads, and the SEG over them:
 * `{ imagesId, segId, waiting }`. An image exam loads at once, its SEG
 * found beside it meanwhile; a SEG exam waits (`waiting`) to learn its
 * images. NIfTI has no SEG.
 *
 * @param {string} kind the list's name in lib/iecExplorerData
 * @param {string | null} id the chosen exam
 * @param {string | null | undefined} modality what its details say it is
 * @param {number} delay how long the exam has to stay chosen first (ms)
 */
export function useSegPlan(kind, id, modality, delay) {
  const isSeg = modality === "SEG";
  const searches = Boolean(id) && kind !== "nifti";
  const [found, setFound] = useState(null);

  useEffect(() => {
    setFound(null);
    if (!searches) return undefined;
    let current = true;
    const dwell = setTimeout(() => {
      segPlanOf(id, isSeg ? "SEG" : modality).then((plan) => {
        if (current) setFound({ id, ...plan });
      });
    }, delay);
    return () => {
      current = false;
      clearTimeout(dwell);
    };
    // `modality` matters only as far as it makes the exam a SEG or not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, searches, isSeg, delay]);

  return useMemo(() => {
    if (!id) return NO_PLAN;
    if (found?.id === id) {
      return { imagesId: found.imagesId, segId: found.segId, waiting: false };
    }
    if (isSeg && searches)
      return { imagesId: null, segId: null, waiting: true };
    return { imagesId: id, segId: null, waiting: false };
  }, [id, found, isSeg, searches]);
}

// The last SEG read, kept while the curator looks at its exam.
let lastSeg = { id: null, read: null };

function readSegOnce(segIec) {
  if (lastSeg.id !== segIec) {
    lastSeg = { id: segIec, read: readSegExam(segIec) };
    // A failed read is tried again next time the exam is chosen.
    lastSeg.read.catch(() => {
      if (lastSeg.id === segIec) lastSeg = { id: null, read: null };
    });
  }
  return lastSeg.read;
}

/** Lets go of the SEG last read, when the preview closes. */
export function releaseSegments() {
  lastSeg = { id: null, read: null };
}

/**
 * The SEG's segments on the copy, once the copy is complete:
 * `{ labels, colors, version, volume }` (segLabelsFor, and the copy they
 * were made for), or null while there are none to show.
 *
 * @param {string | null} segId the SEG exam (useSegPlan)
 * @param {object | null} volume the copy the views draw
 * @param {unknown} version changes when the copy has more in it
 */
export function useSegLabels(segId, volume, version) {
  const [state, setState] = useState(null);
  const ready = Boolean(segId && volume?.done && volume.source);

  useEffect(() => {
    setState(null);
    if (!ready) return undefined;
    let current = true;
    readSegOnce(segId)
      .then((seg) => {
        if (!current) return;
        const made = segLabelsFor(volume, seg);
        const anything = made?.labels.some((label) => label !== 0);
        // A label a voxel: kept out of React's listing of changed props.
        setState(
          anything
            ? setUnlisted({ ...made, version, volume }, "labels", made.labels)
            : null,
        );
      })
      .catch((error) => {
        if (!current) return;
        // Only SegNotShown's own words are the file's kind, not its content.
        console.warn(
          `[previewSegments] SEG ${segId} not shown:`,
          error instanceof SegNotShown ? error.message : describeError(error),
        );
      });
    return () => {
      current = false;
    };
  }, [segId, ready, volume, version]);

  // Never another copy's labels, in the render before the effect clears them.
  return state?.volume === volume ? state : null;
}

// How strongly a segment's colour lies over the picture in the flat views.
const LABEL_ALPHA = 140;

/**
 * The segments in one flat view's cut through voxel `index`, as a picture
 * the size of the view's own picture (planeGeometry's viewPicture): each
 * segment's colour where it is, clear elsewhere.
 */
export function labelPicture(volume, segments, view, index) {
  const { size } = volume;
  const columns = size[view.x.axis];
  const rows = size[view.y.axis];
  const picture = new ImageData(columns, rows);
  const stride = [1, size[0], size[0] * size[1]];
  const shades = segments.colors.map((color) =>
    color.map((channel) => Math.round(channel * 255)),
  );
  const position = [0, 0, 0];
  position[view.across] = index;
  for (let row = 0; row < rows; row += 1) {
    position[view.y.axis] = view.y.flip ? rows - 1 - row : row;
    for (let column = 0; column < columns; column += 1) {
      position[view.x.axis] = view.x.flip ? columns - 1 - column : column;
      const label =
        segments.labels[
          position[0] * stride[0] +
            position[1] * stride[1] +
            position[2] * stride[2]
        ];
      if (!label) continue;
      const at = (row * columns + column) * 4;
      const [red, green, blue] = shades[label - 1];
      picture.data[at] = red;
      picture.data[at + 1] = green;
      picture.data[at + 2] = blue;
      picture.data[at + 3] = LABEL_ALPHA;
    }
  }
  return picture;
}
