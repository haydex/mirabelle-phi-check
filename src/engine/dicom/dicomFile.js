/**
 * Reads a DICOM file without Cornerstone: its header as dicom-parser gives it
 * (the parser Cornerstone's own loader is built on, so headers read the same
 * either way), and each frame's pixels as numbers.
 *
 * Uncompressed and RLE pixel data are read here. A file compressed any other
 * way (JPEG, JPEG-LS, JPEG 2000) is refused, so its exam can be opened
 * through Cornerstone, which has those decoders.
 */
import * as dicomParser from "dicom-parser";

const IMPLICIT_LITTLE_ENDIAN = "1.2.840.10008.1.2";
const EXPLICIT_LITTLE_ENDIAN = "1.2.840.10008.1.2.1";
const EXPLICIT_BIG_ENDIAN = "1.2.840.10008.1.2.2";
const RLE_LOSSLESS = "1.2.840.10008.1.2.5";
const READ_AS_STORED = new Set([
  IMPLICIT_LITTLE_ENDIAN,
  EXPLICIT_LITTLE_ENDIAN,
  EXPLICIT_BIG_ENDIAN,
]);
const PIXEL_DATA = "x7fe00010";
const READABLE_BITS = new Set([8, 16, 32]);

/**
 * A file Mirabelle's own reader can't read. `reason` is one of
 * UNREADABLE_REASONS, never anything from the file itself, which may hold
 * patient details.
 */
export class UnreadableDicomError extends Error {
  constructor(reason) {
    super(`DICOM file not read: ${reason}`);
    this.name = "UnreadableDicomError";
    this.reason = reason;
  }
}

export const UNREADABLE_REASONS = Object.freeze({
  notDicom: "not a DICOM file, or cut short",
  compressed: "compressed pixel data",
  pixelFormat: "a pixel format the reader doesn't know",
  noPixels: "no pixel data",
});

/**
 * @param {Uint8Array} bytes The whole file.
 * @returns {object} dicom-parser's data set.
 * @throws {UnreadableDicomError}
 */
export function parseDicomFile(bytes) {
  try {
    return dicomParser.parseDicom(bytes);
  } catch {
    // dicom-parser's own message can quote the file, so it isn't kept.
    throw new UnreadableDicomError(UNREADABLE_REASONS.notDicom);
  }
}

export const transferSyntaxOf = (dataSet) =>
  dataSet.string("x00020010") ?? IMPLICIT_LITTLE_ENDIAN;

/** What a frame's pixels are made of, from the header. */
export function pixelFactsOf(dataSet) {
  return {
    rows: dataSet.uint16("x00280010"),
    columns: dataSet.uint16("x00280011"),
    samplesPerPixel: dataSet.uint16("x00280002") ?? 1,
    bitsAllocated: dataSet.uint16("x00280100"),
    pixelRepresentation: dataSet.uint16("x00280103") ?? 0,
    planarConfiguration: dataSet.uint16("x00280006") ?? 0,
    photometricInterpretation: dataSet.string("x00280004"),
    numberOfFrames: dataSet.intString("x00280008") ?? 1,
  };
}

/**
 * Why this file's pixels can't be read here, or null when they can.
 * @returns {string | null} One of UNREADABLE_REASONS.
 */
export function unreadableReason(dataSet) {
  if (!dataSet.elements[PIXEL_DATA]) return UNREADABLE_REASONS.noPixels;
  const syntax = transferSyntaxOf(dataSet);
  if (!READ_AS_STORED.has(syntax) && syntax !== RLE_LOSSLESS) {
    return UNREADABLE_REASONS.compressed;
  }
  const { bitsAllocated, rows, columns } = pixelFactsOf(dataSet);
  const isKnown = READABLE_BITS.has(bitsAllocated) && rows > 0 && columns > 0;
  if (!isKnown) return UNREADABLE_REASONS.pixelFormat;
  // RLE is defined for 8 and 16 bits only.
  if (syntax === RLE_LOSSLESS && bitsAllocated === 32) {
    return UNREADABLE_REASONS.pixelFormat;
  }
  return null;
}

// The array a frame's bytes are read as: whole numbers of the file's size
// and sign. `buffer` holds exactly one frame.
function storedValues(buffer, { bitsAllocated, pixelRepresentation }) {
  const isSigned = pixelRepresentation === 1;
  if (bitsAllocated === 8) return new Uint8Array(buffer);
  if (bitsAllocated === 16) {
    return isSigned ? new Int16Array(buffer) : new Uint16Array(buffer);
  }
  return isSigned ? new Int32Array(buffer) : new Uint32Array(buffer);
}

function swapBytePairs(buffer) {
  const bytes = new Uint8Array(buffer);
  for (let index = 0; index + 1 < bytes.length; index += 2) {
    const first = bytes[index];
    bytes[index] = bytes[index + 1];
    bytes[index + 1] = first;
  }
}

function readStoredFrame(dataSet, frame, facts) {
  const { rows, columns, samplesPerPixel, bitsAllocated } = facts;
  const frameBytes = rows * columns * samplesPerPixel * (bitsAllocated / 8);
  const start = dataSet.elements[PIXEL_DATA].dataOffset + frame * frameBytes;
  if (start + frameBytes > dataSet.byteArray.length) {
    throw new UnreadableDicomError(UNREADABLE_REASONS.notDicom);
  }
  // A copy, so the numbers start on their own boundary and the file's bytes
  // can be let go once every frame is read.
  const copy = dataSet.byteArray.slice(start, start + frameBytes).buffer;
  const isBigEndian = transferSyntaxOf(dataSet) === EXPLICIT_BIG_ENDIAN;
  if (isBigEndian && bitsAllocated === 16) swapBytePairs(copy);
  return storedValues(copy, facts);
}

// ————— RLE —————

// The bytes of one RLE frame: a header of offsets, then a run-coded segment
// for each byte of each sample.
function encodedFrame(dataSet, frame) {
  const element = dataSet.elements[PIXEL_DATA];
  if (element.basicOffsetTable?.length) {
    return dicomParser.readEncapsulatedImageFrame(dataSet, element, frame);
  }
  return dicomParser.readEncapsulatedPixelDataFromFragments(
    dataSet,
    element,
    frame,
  );
}

// Unpacks one segment's runs into `out`, from `outStart`, every `outStep`th
// byte, never past `outEnd`.
function unpackSegment(runs, from, to, out, outStart, outStep, outEnd) {
  let read = from;
  let write = outStart;
  while (read < to) {
    const count = runs[read];
    read += 1;
    if (count >= 0) {
      for (let copied = 0; copied <= count && write < outEnd; copied += 1) {
        out[write] = runs[read];
        read += 1;
        write += outStep;
      }
    } else if (count >= -127) {
      const value = runs[read];
      read += 1;
      for (let repeat = 0; repeat <= -count && write < outEnd; repeat += 1) {
        out[write] = value;
        write += outStep;
      }
    }
  }
}

function readRleFrame(dataSet, frame, facts) {
  const { rows, columns, samplesPerPixel, bitsAllocated } = facts;
  const encoded = encodedFrame(dataSet, frame);
  const header = new DataView(encoded.buffer, encoded.byteOffset);
  const runs = new Int8Array(
    encoded.buffer,
    encoded.byteOffset,
    encoded.length,
  );
  const pixels = rows * columns;
  const bytesPerSample = bitsAllocated / 8;
  const out = new Int8Array(pixels * samplesPerPixel * bytesPerSample);
  const segments = header.getInt32(0, true);
  const isPlanar = bitsAllocated === 8 && facts.planarConfiguration === 1;

  for (let segment = 0; segment < segments; segment += 1) {
    const from = header.getInt32((segment + 1) * 4, true);
    const next = header.getInt32((segment + 2) * 4, true);
    const to = segment + 1 < segments && next > 0 ? next : encoded.length;
    if (bitsAllocated === 16) {
      // Two segments a sample: the high byte first.
      const byte = segment === 0 ? 1 : 0;
      unpackSegment(runs, from, to, out, byte, 2, out.length);
    } else if (isPlanar) {
      const start = segment * pixels;
      unpackSegment(runs, from, to, out, start, 1, out.length);
    } else {
      unpackSegment(runs, from, to, out, segment, samplesPerPixel, out.length);
    }
  }
  return storedValues(out.buffer, facts);
}

/**
 * One frame's pixels as the file stores them: whole numbers, row by row.
 *
 * @param {object} dataSet From parseDicomFile, with its pixel data.
 * @param {number} [frame] From 0.
 * @returns {Uint8Array | Uint16Array | Int16Array | Uint32Array | Int32Array}
 * @throws {UnreadableDicomError}
 */
export function readFrame(dataSet, frame = 0) {
  const reason = unreadableReason(dataSet);
  if (reason) throw new UnreadableDicomError(reason);
  const facts = pixelFactsOf(dataSet);
  return transferSyntaxOf(dataSet) === RLE_LOSSLESS
    ? readRleFrame(dataSet, frame, facts)
    : readStoredFrame(dataSet, frame, facts);
}

/**
 * The header alone, as a data set of its own: the file's bytes up to the
 * pixel data. Kept once the pixels are read, so the file can be let go.
 */
export function headerOnly(dataSet) {
  const pixelData = dataSet.elements[PIXEL_DATA];
  if (!pixelData) return dataSet;
  const header = dataSet.byteArray.slice(0, pixelData.dataOffset);
  return dicomParser.parseDicom(header, { untilTag: PIXEL_DATA });
}
