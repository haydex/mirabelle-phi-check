/**
 * Where a NIfTI file's voxels lie in the patient, and the images Cornerstone's
 * NIfTI loader would cut it into, with the same facts about each. A volume
 * made from them then matches Cornerstone's voxel for voxel.
 *
 * Cornerstone's rules, kept as they are:
 *  - the file's matrix is in NIfTI's world (right, anterior, superior), and
 *    is turned to DICOM's (left, posterior, superior) by negating x and y;
 *  - the images are cut along whichever voxel axis has the largest spacing
 *    (the third unless another is strictly the largest);
 *  - an image is named "nifti:<url>?frame=<n>", counting from 0.
 */
import { storedKind } from "./niftiValues";

const SCHEME = "nifti:";
const FRAME_MARK = "?frame=";
const POSITION_DECIMALS = 6;

/** The file's address and frame number in a NIfTI image id. */
export function parseNiftiImageId(imageId) {
  const [url, frame] = imageId.substring(SCHEME.length).split(FRAME_MARK);
  return { url, frame: parseInt(frame, 10) };
}

export const isNiftiImageId = (imageId) => imageId?.startsWith(SCHEME);

// Cornerstone keeps a file's directions as 32-bit numbers, and works out every
// image's place from those. Rounding the same way gives the same numbers to
// the last digit, not just the same to eight places.
const asCornerstoneKeepsIt = Math.fround;

// The length of one of the matrix's columns, summed in Cornerstone's order
// (Math.hypot can differ from it in the last digit).
const columnLength = (affine, column) =>
  Math.sqrt(
    affine[0][column] ** 2 + affine[1][column] ** 2 + affine[2][column] ** 2,
  );

// The file's matrix as an origin, a size for each voxel axis and the
// direction each runs in, in DICOM's world.
function placeInPatient({ affine }) {
  const spacing = [0, 1, 2].map((column) => columnLength(affine, column));
  return {
    origin: [-affine[0][3], -affine[1][3], affine[2][3]],
    spacing,
    // One direction for each voxel axis.
    axes: [0, 1, 2].map((column) =>
      [
        -(affine[0][column] / spacing[column]),
        -(affine[1][column] / spacing[column]),
        affine[2][column] / spacing[column],
      ].map(asCornerstoneKeepsIt),
    ),
  };
}

function sliceAxisOf([first, second, third]) {
  if (second > first && second > third) return 1;
  if (first > second && first > third) return 0;
  return 2;
}

// The two voxel axes an image's columns and rows run along, for each axis
// the images can be cut along.
const IN_IMAGE_AXES = Object.freeze([
  [1, 2],
  [0, 2],
  [0, 1],
]);

const rounded = (value) => parseFloat(value.toFixed(POSITION_DECIMALS));

/**
 * @param {string} url The file's address, as the image ids carry it.
 * @param {object} header From niftiHeader.readNiftiHeader.
 * @returns {object} The file's images and what is known of each:
 *   `imageIds`, `columns`, `rows` and `sliceAxis` (which voxel axis they are
 *   cut along), and `moduleOf(type, frame)` for an image's facts by
 *   Cornerstone's module names.
 */
export function describeNiftiFile(url, header) {
  const { origin, spacing, axes } = placeInPatient(header);
  const dimensions = [header.dims[1], header.dims[2], header.dims[3]];
  const sliceAxis = sliceAxisOf(spacing);
  const [acrossAxis, downAxis] = IN_IMAGE_AXES[sliceAxis];
  const columns = dimensions[acrossAxis];
  const rows = dimensions[downAxis];
  const bits = storedKind(header).bytes * 8;

  const positionOf = (frame) =>
    [0, 1, 2].map((axis) =>
      rounded(
        origin[axis] + frame * axes[sliceAxis][axis] * spacing[sliceAxis],
      ),
    );

  const modules = {
    imagePlaneModule: (frame) => ({
      frameOfReferenceUID: "1.2.840.10008.1.4",
      rows,
      columns,
      imageOrientationPatient: [...axes[acrossAxis], ...axes[downAxis]],
      rowCosines: axes[acrossAxis],
      columnCosines: axes[downAxis],
      imagePositionPatient: positionOf(frame),
      sliceThickness: spacing[sliceAxis],
      sliceLocation: frame * spacing[sliceAxis],
      pixelSpacing: [spacing[downAxis], spacing[acrossAxis]],
      rowPixelSpacing: spacing[downAxis],
      columnPixelSpacing: spacing[acrossAxis],
    }),
    imagePixelModule: () => ({
      samplesPerPixel: 1,
      photometricInterpretation: "MONOCHROME2",
      rows,
      columns,
      bitsAllocated: bits,
      bitsStored: bits,
      highBit: bits - 1,
      pixelRepresentation: 1,
      planarConfiguration: 0,
    }),
    // A NIfTI file names no modality.
    generalSeriesModule: () => ({}),
    niftiVersion: () => ({ version: header.version }),
    niftiHeader: () => ({ header, sliceDimIndex: sliceAxis }),
  };

  return {
    url,
    header,
    dimensions,
    sliceAxis,
    columns,
    rows,
    imageIds: Array.from(
      { length: dimensions[sliceAxis] },
      (_, frame) => `${SCHEME}${url}${FRAME_MARK}${frame}`,
    ),
    moduleOf: (type, frame) => modules[type]?.(frame),
  };
}

// The files whose images are known, by address.
const files = new Map();

export const rememberNiftiFile = (file) => files.set(file.url, file);
export const forgetNiftiFile = (url) => files.delete(url);

/** A NIfTI image's facts by Cornerstone's module names, if its file is known. */
export function niftiMetadata(type, imageId) {
  const { url, frame } = parseNiftiImageId(imageId);
  return files.get(url)?.moduleOf(type, frame);
}
