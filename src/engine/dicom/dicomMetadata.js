/**
 * A DICOM header as the "modules" the app asks for by name, with the fields
 * and the fallbacks Cornerstone's DICOM loader gives them, so code that reads
 * metadata gets the same answer from either engine.
 */
import * as dicomParser from "dicom-parser";

import { frameDataSet } from "./frameDataSet";

// A tag's numbers ("1\\0\\0"), or undefined when there are fewer than
// `atLeast` of them.
function numbersOf(dataSet, tag, atLeast) {
  const text = dataSet.string(tag);
  if (!text) return undefined;
  const parts = text.split("\\");
  if (atLeast && parts.length < atLeast) return undefined;
  return parts.map(parseFloat);
}

// The groups a file of many frames keeps a frame's facts in, each a list of
// one item. `dataSet` is the header as that frame sees it (frameDataSet.js),
// where the frame's groups stand beside the file's own tags.
const PLANE_POSITION = "x00209113";
const PLANE_ORIENTATION = "x00209116";
const PIXEL_MEASURES = "x00289110";
const VALUE_TRANSFORMATION = "x00289145";
const FRAME_WINDOW = "x00289132";
// Where a nuclear medicine file of rebuilt slices says its first one lies.
const DETECTOR_INFORMATION = "x00540022";
const REBUILT_SLICES = new Set(["RECON TOMO", "RECON GATED TOMO"]);

const groupOf = (dataSet, group) =>
  dataSet.elements[group]?.items?.[0]?.dataSet;

// A tag's numbers from one of those groups.
function groupNumbers(dataSet, group, tag, atLeast) {
  const item = groupOf(dataSet, group);
  return item ? numbersOf(item, tag, atLeast) : undefined;
}

// The same for a nuclear medicine file of rebuilt slices, which keeps one
// place and direction for the whole file with its detector. Its slices are
// then set apart by their thickness (volume/volumeGeometry.js), as
// Cornerstone sets them.
function detectorNumbers(dataSet, tag, atLeast) {
  if (!dataSet.string("x00080060")?.includes("NM")) return undefined;
  const kind = dataSet.string("x00080008")?.split("\\")[2];
  if (!REBUILT_SLICES.has(kind)) return undefined;
  return groupNumbers(dataSet, DETECTOR_INFORMATION, tag, atLeast);
}

const orientationOf = (dataSet) =>
  numbersOf(dataSet, "x00200037", 6) ??
  groupNumbers(dataSet, PLANE_ORIENTATION, "x00200037", 6) ??
  detectorNumbers(dataSet, "x00200037", 6);

const positionOf = (dataSet) =>
  numbersOf(dataSet, "x00200032", 3) ??
  groupNumbers(dataSet, PLANE_POSITION, "x00200032", 3) ??
  detectorNumbers(dataSet, "x00200032", 3);

const pixelSpacingOf = (dataSet) =>
  numbersOf(dataSet, "x00280030", 2) ??
  groupNumbers(dataSet, PIXEL_MEASURES, "x00280030", 2);

const sliceThicknessOf = (dataSet) =>
  dataSet.floatString("x00180050") ??
  groupOf(dataSet, PIXEL_MEASURES)?.floatString("x00180050");

function imagePlaneModule(dataSet) {
  const imageOrientationPatient = orientationOf(dataSet);
  const pixelSpacing = pixelSpacingOf(dataSet);
  return {
    frameOfReferenceUID: dataSet.string("x00200052"),
    rows: dataSet.uint16("x00280010"),
    columns: dataSet.uint16("x00280011"),
    imageOrientationPatient,
    rowCosines: imageOrientationPatient?.slice(0, 3) ?? null,
    columnCosines: imageOrientationPatient?.slice(3, 6) ?? null,
    imagePositionPatient: positionOf(dataSet),
    sliceThickness: sliceThicknessOf(dataSet),
    sliceLocation: dataSet.floatString("x00201041"),
    pixelSpacing,
    rowPixelSpacing: pixelSpacing ? pixelSpacing[0] : null,
    columnPixelSpacing: pixelSpacing ? pixelSpacing[1] : null,
  };
}

function imagePixelModule(dataSet) {
  const isSigned = dataSet.uint16("x00280103") === 1;
  const extreme = (tag) =>
    isSigned ? dataSet.int16(tag) : dataSet.uint16(tag);
  return {
    samplesPerPixel: dataSet.uint16("x00280002"),
    photometricInterpretation: dataSet.string("x00280004"),
    rows: dataSet.uint16("x00280010"),
    columns: dataSet.uint16("x00280011"),
    bitsAllocated: dataSet.uint16("x00280100"),
    bitsStored: dataSet.uint16("x00280101"),
    highBit: dataSet.uint16("x00280102"),
    pixelRepresentation: dataSet.uint16("x00280103"),
    planarConfiguration: dataSet.uint16("x00280006"),
    pixelAspectRatio: dataSet.string("x00280034"),
    smallestPixelValue: extreme("x00280106"),
    largestPixelValue: extreme("x00280107"),
  };
}

function generalSeriesModule(dataSet) {
  return {
    modality: dataSet.string("x00080060"),
    seriesInstanceUID: dataSet.string("x0020000e"),
    seriesDescription: dataSet.string("x0008103e"),
    seriesNumber: dataSet.intString("x00200011"),
    studyInstanceUID: dataSet.string("x0020000d"),
    seriesDate: dicomParser.parseDA(dataSet.string("x00080021")),
    seriesTime: dicomParser.parseTM(dataSet.string("x00080031") || ""),
    acquisitionDate: dicomParser.parseDA(dataSet.string("x00080022")),
    acquisitionTime: dicomParser.parseTM(dataSet.string("x00080032") || ""),
  };
}

// A file of many frames keeps its window and its rescale in a frame's
// groups, not among its own tags. Cornerstone's loader only looks among the
// file's own, so it shows such a file unscaled and with a window worked out
// from the picture. Here they are read where the file keeps them: a CT's
// numbers then are Hounsfield units, as in any other CT.
function voiLutModule(dataSet) {
  const hasOwn = dataSet.elements.x00281050 && dataSet.elements.x00281051;
  const from = hasOwn ? dataSet : (groupOf(dataSet, FRAME_WINDOW) ?? dataSet);
  return {
    windowCenter: numbersOf(from, "x00281050", 1),
    windowWidth: numbersOf(from, "x00281051", 1),
    voiLUTFunction: from.string("x00281056"),
  };
}

function modalityLutModule(dataSet) {
  const hasOwn = dataSet.elements.x00281052 || dataSet.elements.x00281053;
  const from = hasOwn
    ? dataSet
    : (groupOf(dataSet, VALUE_TRANSFORMATION) ?? dataSet);
  return {
    rescaleIntercept: from.floatString("x00281052"),
    rescaleSlope: from.floatString("x00281053"),
    rescaleType: from.string("x00281054"),
  };
}

const sopCommonModule = (dataSet) => ({
  sopClassUID: dataSet.string("x00080016"),
  sopInstanceUID: dataSet.string("x00080018"),
});

const generalImageModule = (dataSet) => ({
  sopInstanceUID: dataSet.string("x00080018"),
  instanceNumber: dataSet.intString("x00200013"),
});

const transferSyntax = (dataSet) => ({
  transferSyntaxUID: dataSet.string("x00020010"),
});

// What identifies an image and places it, under the names DICOM itself gives
// them: how dcmjs asks for it when it matches a SEG's frames to the images
// they were drawn over (labels/segReader.js).
const instance = (dataSet) => ({
  SOPInstanceUID: dataSet.string("x00080018"),
  SeriesInstanceUID: dataSet.string("x0020000e"),
  FrameOfReferenceUID: dataSet.string("x00200052"),
  ImagePositionPatient: positionOf(dataSet),
  ImageOrientationPatient: orientationOf(dataSet),
  Rows: dataSet.uint16("x00280010"),
  Columns: dataSet.uint16("x00280011"),
});

const petSeriesModule = (dataSet) => ({
  correctedImage: dataSet.string("x00280051"),
  units: dataSet.string("x00541001"),
  decayCorrection: dataSet.string("x00541102"),
});

const MODULES = Object.freeze({
  petSeriesModule,
  imagePlaneModule,
  imagePixelModule,
  generalSeriesModule,
  voiLutModule,
  modalityLutModule,
  sopCommonModule,
  generalImageModule,
  transferSyntax,
  instance,
});

/**
 * @param {string} type A module's name, as the app asks Cornerstone for it
 *   ("imagePlaneModule", "generalSeriesModule", ...).
 * @param {object} dataSet dicom-parser's data set for the file.
 * @param {number} [frame] Which of the file's frames the facts are for,
 *   counting from 0: a file of many frames places and scales each its own
 *   way.
 * @returns {object | undefined} Undefined for a module not read here.
 */
export function metadataOf(type, dataSet, frame = 0) {
  return MODULES[type]?.(frameDataSet(dataSet, frame));
}
