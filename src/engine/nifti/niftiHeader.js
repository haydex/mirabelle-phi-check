/**
 * Reads a NIfTI file's header (NIfTI-1 or NIfTI-2, either byte order), and
 * works out where its voxels lie exactly as the reader Cornerstone's loader
 * uses does (nifti-reader-js), so a file sits the same way in either engine.
 *
 * Only single files are read (magic "n+1" or "n+2"): a header whose pixels
 * are in another file (.hdr with .img) is refused.
 */

export const NIFTI1_HEADER_BYTES = 348;
export const NIFTI2_HEADER_BYTES = 540;

/** The bytes don't begin a NIfTI file this reader takes. */
export class NotNiftiError extends Error {
  constructor(message = "The provided buffer is not a valid NIFTI file.") {
    super(message);
    this.name = "NotNiftiError";
  }
}

// A fixed-width text field, up to its first NUL.
function textAt(bytes, at, length) {
  const field = bytes.subarray(at, at + length);
  const end = field.indexOf(0);
  return String.fromCharCode(...(end < 0 ? field : field.subarray(0, end)));
}

const IDENTITY = () => [
  [1, 0, 0, 0],
  [0, 1, 0, 0],
  [0, 0, 1, 0],
  [0, 0, 0, 1],
];

// The rows of a 3 x 4 matrix stored number after number from `at`.
function matrixRows(read, at, numberBytes) {
  return [0, 1, 2].map((row) =>
    [0, 1, 2, 3].map((column) => read(at + (row * 4 + column) * numberBytes)),
  );
}

// "Method 2" of the NIfTI standard: a rotation from the quaternion, times
// the voxel sizes, with the third axis turned round when qfac says so.
function quaternionAffine({ b, c, d, pixDims, offset }) {
  const a = Math.sqrt(1.0 - (b * b + c * c + d * d));
  const qfac = pixDims[0] === 0 ? 1 : pixDims[0];
  const rotation = [
    [
      a * a + b * b - c * c - d * d,
      2 * b * c - 2 * a * d,
      2 * b * d + 2 * a * c,
    ],
    [
      2 * b * c + 2 * a * d,
      a * a + c * c - b * b - d * d,
      2 * c * d - 2 * a * b,
    ],
    [
      2 * b * d - 2 * a * c,
      2 * c * d + 2 * a * b,
      a * a + d * d - c * c - b * b,
    ],
  ];
  const affine = IDENTITY();
  for (let row = 0; row < 3; row += 1) {
    for (let column = 0; column < 3; column += 1) {
      affine[row][column] = rotation[row][column] * pixDims[column + 1];
      if (column === 2) affine[row][column] *= qfac;
    }
    affine[row][3] = offset[row];
  }
  return affine;
}

function readNifti1(bytes, littleEndian) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const int16 = (at) => view.getInt16(at, littleEndian);
  const float32 = (at) => view.getFloat32(at, littleEndian);
  const pixDims = Array.from({ length: 8 }, (_, index) =>
    float32(76 + index * 4),
  );
  const qformCode = int16(252);
  const sformCode = int16(254);

  let affine = IDENTITY();
  if (qformCode < 1 && sformCode < 1) {
    affine[0][0] = pixDims[1];
    affine[1][1] = pixDims[2];
    affine[2][2] = pixDims[3];
  }
  if (qformCode > 0 && sformCode < qformCode) {
    affine = quaternionAffine({
      b: float32(256),
      c: float32(260),
      d: float32(264),
      pixDims,
      offset: [float32(268), float32(272), float32(276)],
    });
  } else if (sformCode > 0) {
    affine = [...matrixRows(float32, 280, 4), [0, 0, 0, 1]];
  }

  return {
    version: 1,
    littleEndian,
    dims: Array.from({ length: 8 }, (_, index) => int16(40 + index * 2)),
    datatypeCode: int16(70),
    numBitsPerVoxel: int16(72),
    pixDims,
    vox_offset: float32(108),
    scl_slope: float32(112),
    scl_inter: float32(116),
    qform_code: qformCode,
    sform_code: sformCode,
    affine,
    // The header's free text, which the PHI check reads.
    db_name: textAt(bytes, 4, 18),
    description: textAt(bytes, 148, 80),
    aux_file: textAt(bytes, 228, 24),
    intent_name: textAt(bytes, 328, 16),
    magic: textAt(bytes, 344, 4),
  };
}

function readNifti2(bytes, littleEndian) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const int64 = (at) => Number(view.getBigInt64(at, littleEndian));
  const float64 = (at) => view.getFloat64(at, littleEndian);
  return {
    version: 2,
    littleEndian,
    dims: Array.from({ length: 8 }, (_, index) => int64(16 + index * 8)),
    datatypeCode: view.getInt16(12, littleEndian),
    numBitsPerVoxel: view.getInt16(14, littleEndian),
    pixDims: Array.from({ length: 8 }, (_, index) => float64(104 + index * 8)),
    vox_offset: int64(168),
    scl_slope: float64(176),
    scl_inter: float64(184),
    qform_code: view.getInt32(344, littleEndian),
    sform_code: view.getInt32(348, littleEndian),
    // The NIfTI-2 reader always takes the stored matrix.
    affine: [...matrixRows(float64, 400, 8), [0, 0, 0, 1]],
    db_name: "",
    description: textAt(bytes, 240, 80),
    aux_file: textAt(bytes, 320, 24),
    intent_name: textAt(bytes, 508, 16),
    magic: textAt(bytes, 4, 8),
  };
}

// The byte order in which the file's first number is this header size.
function byteOrderFor(bytes, headerBytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getInt32(0, false) === headerBytes) return "big";
  if (view.getInt32(0, true) === headerBytes) return "little";
  return null;
}

/**
 * @param {Uint8Array} bytes The start of the file, unzipped: at least 348
 *   bytes, and 540 for a NIfTI-2 file.
 * @returns {object} The header, under the names nifti-reader-js gives its
 *   fields (dims, pixDims, vox_offset, scl_slope, affine, description ...).
 * @throws {NotNiftiError}
 */
export function readNiftiHeader(bytes) {
  if (bytes.length >= NIFTI1_HEADER_BYTES) {
    const order = byteOrderFor(bytes, NIFTI1_HEADER_BYTES);
    if (order && textAt(bytes, 344, 3) === "n+1") {
      return readNifti1(bytes, order === "little");
    }
  }
  if (bytes.length >= NIFTI2_HEADER_BYTES) {
    const order = byteOrderFor(bytes, NIFTI2_HEADER_BYTES);
    if (order && textAt(bytes, 4, 3) === "n+2") {
      return readNifti2(bytes, order === "little");
    }
  }
  throw new NotNiftiError();
}
