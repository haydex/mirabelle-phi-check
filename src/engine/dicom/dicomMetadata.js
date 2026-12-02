/**
 * A DICOM header as the "modules" the app asks for by name, with the fields
 * and the fallbacks Cornerstone's DICOM loader gives them, so code that reads
 * metadata gets the same answer from either engine.
 */
import * as dicomParser from "dicom-parser";

// A tag's numbers ("1\\0\\0"), or undefined when there are fewer than
// `atLeast` of them.
function numbersOf(dataSet, tag, atLeast) {
  const text = dataSet.string(tag);
  if (!text) return undefined;
  const parts = text.split("\\");
  if (atLeast && parts.length < atLeast) return undefined;
  return parts.map(parseFloat);
}

// A value a multi-frame file keeps once for all its frames, in the first item
// of one of its shared groups.
function sharedNumbers(dataSet, group, tag, atLeast) {
  const item = dataSet.elements[group]?.items?.[0]?.dataSet;
  return item ? numbersOf(item, tag, atLeast) : undefined;
}

const orientationOf = (dataSet) =>
  numbersOf(dataSet, "x00200037", 6) ??
  sharedNumbers(dataSet, "x00209116", "x00200037", 6);

const positionOf = (dataSet) =>
  numbersOf(dataSet, "x00200032", 3) ??
  sharedNumbers(dataSet, "x00209113", "x00200032", 3);

const pixelSpacingOf = (dataSet) =>
  numbersOf(dataSet, "x00280030", 2) ??
  sharedNumbers(dataSet, "x00289110", "x00280030", 2);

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
    sliceThickness: dataSet.floatString("x00180050"),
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

const voiLutModule = (dataSet) => ({
  windowCenter: numbersOf(dataSet, "x00281050", 1),
  windowWidth: numbersOf(dataSet, "x00281051", 1),
  voiLUTFunction: dataSet.string("x00281056"),
});

const modalityLutModule = (dataSet) => ({
  rescaleIntercept: dataSet.floatString("x00281052"),
  rescaleSlope: dataSet.floatString("x00281053"),
  rescaleType: dataSet.string("x00281054"),
});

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
 * @returns {object | undefined} Undefined for a module not read here.
 */
export function metadataOf(type, dataSet) {
  return MODULES[type]?.(dataSet);
}
