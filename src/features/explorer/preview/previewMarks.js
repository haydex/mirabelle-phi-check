/**
 * What the Explorer's preview outlines over the exam: the mask already
 * submitted for it (the amber "Previous mask" of the mask pages), a
 * selection drawn in this tab and not yet submitted, and what the viewer's
 * PHI check found on it in this tab.
 *
 * Each is a box in shares of the preview copy's extent along its voxel axes
 * (see planeGeometry.js), with a `kind`, a `label` and its colours: `color`
 * for its edges, `fill` for its inside in the flat views.
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

import {
  getExamFlagPlaces,
  getPhiSnapshot,
  subscribe as subscribePhi,
} from "@/features/phi/phiStore";
import { describeError } from "@/lib/describeError";
import { PREVIOUS_EDGE_COLOR, SELECTION_EDGE_COLOR } from "@/lib/maskBox";
import {
  getMaskDraft,
  getMaskDraftIds,
  subscribeMaskDrafts,
} from "@/lib/maskDrafts";
import { maskingParametersToBounds } from "@/lib/maskingParameters";
import { phiExamKey } from "@/lib/tilePhi";
import { getMaskingDetails } from "@/masking";

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const asHex = (color) =>
  `#${color
    .map((channel) =>
      Math.round(channel * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
const asRgba = (color, alpha) =>
  `rgba(${color.map((channel) => Math.round(channel * 255)).join(", ")}, ${alpha})`;

export const MARK_LOOKS = Object.freeze({
  previous: {
    label: "Previous mask",
    color: asHex(PREVIOUS_EDGE_COLOR),
    fill: asRgba(PREVIOUS_EDGE_COLOR, 0.18),
  },
  draft: {
    label: "Unsaved mask",
    color: asHex(SELECTION_EDGE_COLOR),
    fill: asRgba(SELECTION_EDGE_COLOR, 0.12),
    dashed: true,
  },
  phi: {
    label: "PHI found",
    color: "#fb7185",
    fill: "rgba(251, 113, 133, 0.1)",
  },
  // A SEG's segments (previewSegments.js): a legend entry only, coloured
  // as the segments are.
  segments: {
    label: "Segments",
    color: "#c084fc",
  },
});

// The PHI marks' tones in the viewer (phi-tone-* in phiMarks.css).
const PHI_TONES = {
  likely: { color: "#fb7185", fill: "rgba(251, 113, 133, 0.1)" },
  possible: { color: "#fdba74", fill: "rgba(253, 186, 116, 0.1)" },
};

/**
 * The exam's grid as the viewer loads it: slices sorted along the normal,
 * the first at the back. It is what a stored mask is measured on (see
 * maskingParametersToBounds). `ascending` says whether the exam lists its
 * frames that way round too.
 */
function examGeometry(source) {
  const { columns, rows, frames, step, normal, firstPosition } = source;
  const ascending = step > 0;
  const origin = ascending
    ? firstPosition
    : firstPosition.map(
        (value, axis) => value + normal[axis] * step * (frames - 1),
      );
  const spacing = [source.columnSpacing, source.rowSpacing, Math.abs(step)];
  const dimensions = [columns, rows, frames];
  const axes = [source.rowCosines, source.columnCosines, normal];
  const worldBoundsMin = [0, 1, 2].map((patientAxis) => {
    let least = Infinity;
    for (let corner = 0; corner < 8; corner += 1) {
      let value = origin[patientAxis];
      axes.forEach((axis, index) => {
        if (corner & (1 << index)) {
          value += axis[patientAxis] * (dimensions[index] - 1) * spacing[index];
        }
      });
      least = Math.min(least, value);
    }
    return least;
  });
  return {
    ascending,
    geometry: {
      spacing,
      dimensions,
      worldBoundsMin,
      worldToIndex: (world) => {
        const from = world.map((value, axis) => value - origin[axis]);
        return axes.map((axis, index) => dot(from, axis) / spacing[index]);
      },
    },
  };
}

/**
 * The copy's shares along its slices that frames `first` to `last` of the
 * exam's list cover. The copy keeps `depth` of the exam's `frames`, spread
 * evenly with both ends kept.
 */
function frameShares(frames, depth, [first, last]) {
  const perFrame = frames > 1 ? (depth - 1) / (frames - 1) : 1;
  return [
    (first * perFrame + 0.5 - perFrame / 2) / depth,
    (last * perFrame + 0.5 + perFrame / 2) / depth,
  ];
}

// A box of the exam's voxels (`i`, `j` inclusive) over frames of its list.
function boxMark(volume, bounds, frames, kind) {
  const { columns, rows } = volume.source;
  const [low, high] = frameShares(volume.source.frames, volume.size[2], frames);
  return {
    kind,
    ...MARK_LOOKS[kind],
    min: [bounds.i.min / columns, bounds.j.min / rows, low],
    max: [(bounds.i.max + 1) / columns, (bounds.j.max + 1) / rows, high],
  };
}

/** The submitted mask's box on the copy, or null. */
export function previousMaskMark(volume, parameters) {
  if (!volume?.source || !parameters) return null;
  const { geometry, ascending } = examGeometry(volume.source);
  const bounds = maskingParametersToBounds(parameters, geometry);
  if (!bounds) return null;
  // The viewer's slices count from the back; the exam's list may not.
  const listed = (k) => (ascending ? k : volume.source.frames - 1 - k);
  const frames = [listed(bounds.k.min), listed(bounds.k.max)].sort(
    (a, b) => a - b,
  );
  return boxMark(volume, bounds, frames, "previous");
}

/** A selection drawn in this tab and not submitted, on the copy, or null. */
export function draftMark(volume, draft) {
  if (!volume?.source || !draft) return null;
  return boxMark(volume, draft, [draft.k.min, draft.k.max], "draft");
}

/**
 * What the viewer's PHI check found on the exam, in this tab, as boxes on
 * the copy: each flag not ruled out that has a place on the image. An exam
 * not opened in the viewer since the page loaded has none.
 *
 * @param {object | null} volume
 * @param {object[] | null} places getExamFlagPlaces's answer
 */
export function phiFlagMarks(volume, places) {
  if (!volume?.source || !volume.frameIds || !places?.length) return [];
  const frameOf = new Map(volume.frameIds.map((id, index) => [id, index]));
  return places.flatMap((place) => {
    const first = frameOf.get(place.firstImageId);
    const last = frameOf.get(place.lastImageId);
    if (first === undefined || last === undefined) return [];
    const { x, y, width, height } = place.box;
    const bounds = {
      i: { min: x, max: x + width - 1 },
      j: { min: y, max: y + height - 1 },
    };
    const frames = [Math.min(first, last), Math.max(first, last)];
    return [
      {
        ...boxMark(volume, bounds, frames, "phi"),
        ...(PHI_TONES[place.severity] ?? PHI_TONES.possible),
        title: place.title,
      },
    ];
  });
}

/**
 * The stored masking parameters of a DICOM exam, or null when it has none
 * or they can't be read (the preview then shows no mask).
 */
async function previousMaskParameters(iec) {
  try {
    const details = await getMaskingDetails(iec);
    return details?.masking_parameters ?? null;
  } catch (error) {
    console.warn(
      `[previewMarks] no masking details for ${iec}:`,
      describeError(error),
    );
    return null;
  }
}

/**
 * The boxes to outline over the chosen exam's preview, as its copy fills
 * in. NIfTI files have no masks.
 *
 * @param {string} kind the list's name in lib/iecExplorerData
 * @param {string | null} id
 * @param {object | null} volume the preview copy
 * @param {number} version changes as the copy fills in
 * @param {number} delay how long to wait before asking Posda, so passing
 *   over an exam asks nothing
 */
export function usePreviewMarks(kind, id, volume, version, delay) {
  const [parameters, setParameters] = useState(null);
  const isDicom = kind !== "nifti";
  useEffect(() => {
    setParameters(null);
    if (!id || !isDicom) return undefined;
    let current = true;
    const timer = setTimeout(() => {
      previousMaskParameters(id).then((found) => {
        if (current) setParameters(found);
      });
    }, delay);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [id, isDicom, delay]);

  const draftIds = useSyncExternalStore(subscribeMaskDrafts, getMaskDraftIds);
  const hasDraft = isDicom && Boolean(id) && draftIds.has(String(id));
  // Read again whenever the check's store changes.
  const phiSnapshot = useSyncExternalStore(subscribePhi, getPhiSnapshot);
  const phiKey = id && isDicom ? phiExamKey(kind, id) : null;

  return useMemo(
    () =>
      [
        previousMaskMark(volume, parameters),
        hasDraft ? draftMark(volume, getMaskDraft(id)) : null,
        ...phiFlagMarks(volume, phiKey ? getExamFlagPlaces(phiKey) : null),
      ].filter(Boolean),
    // `version`: the copy's geometry settles as its slices arrive.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [volume, version, parameters, hasDraft, id, phiKey, phiSnapshot],
  );
}
