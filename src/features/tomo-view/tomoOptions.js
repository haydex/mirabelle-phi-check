/**
 * The tomosynthesis viewer's choices. No Cornerstone in here, because the option
 * slice reads the defaults.
 */

export const TomoLayout = Object.freeze({
  SINGLE: "single",
  MONTAGE: "montage",
  LINKED: "linked",
});

export const SlabMode = Object.freeze({
  OFF: "off",
  MIP: "mip",
  MINIP: "minip",
  AVERAGE: "average",
});

export const SLAB_MODE_LABELS = Object.freeze({
  [SlabMode.MIP]: "MIP",
  [SlabMode.MINIP]: "MinIP",
  [SlabMode.AVERAGE]: "Average",
});

export const DEFAULT_TOMO_SETTINGS = Object.freeze({
  layout: TomoLayout.SINGLE,
  slabMode: SlabMode.OFF,
  slabSlices: 5,
  overview: false,
  montageTiles: 9,
  linkedScroll: true,
});

const isWholeNumberFrom = (min) => (value) =>
  Number.isInteger(value) && value >= min;
const isBoolean = (value) => typeof value === "boolean";

const IS_VALID_TOMO_CHOICE = Object.freeze({
  layout: (value) => Object.values(TomoLayout).includes(value),
  slabMode: (value) => Object.values(SlabMode).includes(value),
  slabSlices: isWholeNumberFrom(2),
  overview: isBoolean,
  montageTiles: isWholeNumberFrom(1),
  linkedScroll: isBoolean,
});

/** Tomo choices as saved, with the default for any that is missing or odd. */
export function readTomoSettings(saved) {
  return Object.freeze(
    Object.fromEntries(
      Object.entries(DEFAULT_TOMO_SETTINGS).map(([key, fallback]) => [
        key,
        IS_VALID_TOMO_CHOICE[key](saved?.[key]) ? saved[key] : fallback,
      ]),
    ),
  );
}

/**
 * Whether an exam gets the Tomo view: a DICOM stack of mammography slices. A
 * single-slice MG is a plain mammogram, and DBT's own storage classes also use
 * the MG modality.
 *
 * @param {?string} modality
 * @param {number} sliceCount
 * @returns {boolean}
 */
export function isTomoStack(modality, sliceCount) {
  return modality === "MG" && sliceCount > 1;
}
