/**
 * Reads a DICOM file without Cornerstone: its header as dicom-parser gives it
 * (the parser Cornerstone's own loader is built on, so headers read the same
 * either way), and each frame's pixels as numbers.
 *
 * Uncompressed and RLE pixel data are read here, and a deflated file is
 * inflated first. Frames compressed as JPEG (lossy or lossless), JPEG-LS,
 * JPEG 2000, HTJ2K or JPEG XL are decoded by workers (frameDecoder.js). A
 * video's frames are decoded as each is asked for (videoFrames.js): H.264
 * and HEVC by the browser's own video decoder, MPEG-2 by FFmpeg's in a
 * worker. A file compressed any other way is refused.
 */
import * as dicomParser from "dicom-parser";

import { VideoNotDecodedError } from "../video/videoReader";
import { VideoLayoutError } from "../video/videoStream";
import { decodeFrame } from "./frameDecoder";
import {
  VIDEO_PROBLEMS,
  letVideoGo,
  readVideoFrame,
  videoKindOf,
  videoProblemOf,
} from "./videoFrames";

const IMPLICIT_LITTLE_ENDIAN = "1.2.840.10008.1.2";
const EXPLICIT_LITTLE_ENDIAN = "1.2.840.10008.1.2.1";
const EXPLICIT_BIG_ENDIAN = "1.2.840.10008.1.2.2";
const ENCAPSULATED_UNCOMPRESSED = "1.2.840.10008.1.2.1.98";
const DEFLATED = "1.2.840.10008.1.2.1.99";
const RLE_LOSSLESS = "1.2.840.10008.1.2.5";
const JPEG_BASELINE = "1.2.840.10008.1.2.4.50";
const READ_AS_STORED = new Set([
  IMPLICIT_LITTLE_ENDIAN,
  EXPLICIT_LITTLE_ENDIAN,
  EXPLICIT_BIG_ENDIAN,
]);
// The decoder (frameDecoder.js) for each way of compressing frames.
const DECODER_OF_SYNTAX = new Map([
  [JPEG_BASELINE, "jpeg"],
  ["1.2.840.10008.1.2.4.51", "jpeg"],
  ["1.2.840.10008.1.2.4.57", "jpeg"],
  ["1.2.840.10008.1.2.4.70", "jpeg"],
  ["1.2.840.10008.1.2.4.80", "jpegLs"],
  ["1.2.840.10008.1.2.4.81", "jpegLs"],
  ["1.2.840.10008.1.2.4.90", "jpeg2000"],
  ["1.2.840.10008.1.2.4.91", "jpeg2000"],
  ["1.2.840.10008.1.2.4.110", "jpegXl"],
  ["1.2.840.10008.1.2.4.112", "jpegXl"],
  ["1.2.840.10008.1.2.4.201", "htJpeg2000"],
  ["1.2.840.10008.1.2.4.202", "htJpeg2000"],
  ["1.2.840.10008.1.2.4.203", "htJpeg2000"],
]);
// Each of these ends a frame with the same two bytes, which is how frames
// are found in a file that doesn't say where they start.
const ENDS_FRAMES_WITH_A_MARK = new Set([
  "jpeg",
  "jpegLs",
  "jpeg2000",
  "htJpeg2000",
]);
// Colours a JPEG 2000 decoder has already turned to red, green and blue.
const DECODED_AS_RGB = new Set(["YBR_RCT", "YBR_ICT"]);
const TRANSFER_SYNTAX = "x00020010";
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
  compressed: "a kind of compression it has no decoder for",
  notDecoded: "compressed pixel data its decoder couldn't read",
  pixelFormat: "a pixel format the reader doesn't know",
  noPixels: "no pixel data",
  videoWrapping: "a video wrapped in a way the reader doesn't take",
  videoNotDecoded: "a video this browser couldn't decode",
  mpeg2NotDecoded: "an MPEG-2 video its decoder couldn't read",
});

const REASON_OF_VIDEO_PROBLEM = Object.freeze({
  [VIDEO_PROBLEMS.layout]: UNREADABLE_REASONS.videoWrapping,
  [VIDEO_PROBLEMS.noDecoder]: UNREADABLE_REASONS.videoNotDecoded,
});

// A deflated file holds everything after its first header squeezed. This
// gives the same file unsqueezed, named as plain explicit little endian in
// that header, which is what its bytes then are. Any other file comes back
// as it is.
async function withoutDeflate(bytes) {
  const header = dicomParser.readPart10Header(bytes);
  const named = header.elements[TRANSFER_SYNTAX];
  if (!named || header.string(TRANSFER_SYNTAX) !== DEFLATED) return bytes;
  const squeezed = new Blob([bytes.subarray(header.position)]).stream();
  const unsqueezed = squeezed.pipeThrough(
    new DecompressionStream("deflate-raw"),
  );
  const body = new Uint8Array(await new Response(unsqueezed).arrayBuffer());
  const whole = new Uint8Array(header.position + body.length);
  whole.set(bytes.subarray(0, header.position));
  whole.set(body, header.position);
  // The shorter name over the longer one, the rest of its room left empty.
  whole.fill(0, named.dataOffset, named.dataOffset + named.length);
  whole.set(new TextEncoder().encode(EXPLICIT_LITTLE_ENDIAN), named.dataOffset);
  return whole;
}

/**
 * @param {Uint8Array} bytes The whole file.
 * @returns {Promise<object>} dicom-parser's data set.
 * @throws {UnreadableDicomError}
 */
export async function parseDicomFile(bytes) {
  try {
    return dicomParser.parseDicom(await withoutDeflate(bytes));
  } catch {
    // dicom-parser's own message can quote the file, so it isn't kept.
    throw new UnreadableDicomError(UNREADABLE_REASONS.notDicom);
  }
}

export const transferSyntaxOf = (dataSet) =>
  dataSet.string(TRANSFER_SYNTAX) ?? IMPLICIT_LITTLE_ENDIAN;

/** What a frame's pixels are made of, from the header. */
export function pixelFactsOf(dataSet) {
  const bitsAllocated = dataSet.uint16("x00280100");
  return {
    rows: dataSet.uint16("x00280010"),
    columns: dataSet.uint16("x00280011"),
    samplesPerPixel: dataSet.uint16("x00280002") ?? 1,
    bitsAllocated,
    bitsStored: dataSet.uint16("x00280101") ?? bitsAllocated,
    pixelRepresentation: dataSet.uint16("x00280103") ?? 0,
    planarConfiguration: dataSet.uint16("x00280006") ?? 0,
    photometricInterpretation: dataSet.string("x00280004"),
    numberOfFrames: dataSet.intString("x00280008") ?? 1,
  };
}

/**
 * What kind of video a file's pixel data is, or null for a file of frames
 * each held by itself.
 * @returns {"mpeg2" | "h264" | "hevc" | null}
 */
export const videoKindOfFile = (dataSet) =>
  videoKindOf(transferSyntaxOf(dataSet));

// A video's frames come out of the decoder as colours, whatever size its
// samples are in the file: only a file that says they are colours is read.
function unreadableVideoReason(dataSet, kind) {
  const problem = videoProblemOf(dataSet, kind);
  if (problem) return REASON_OF_VIDEO_PROBLEM[problem];
  const { rows, columns, samplesPerPixel } = pixelFactsOf(dataSet);
  const isKnown = rows > 0 && columns > 0 && samplesPerPixel === 3;
  return isKnown ? null : UNREADABLE_REASONS.pixelFormat;
}

/**
 * Why this file's pixels can't be read here, or null when they can.
 * @returns {string | null} One of UNREADABLE_REASONS.
 */
export function unreadableReason(dataSet) {
  if (!dataSet.elements[PIXEL_DATA]) return UNREADABLE_REASONS.noPixels;
  const syntax = transferSyntaxOf(dataSet);
  const videoKind = videoKindOf(syntax);
  if (videoKind) return unreadableVideoReason(dataSet, videoKind);
  const isDecoded = DECODER_OF_SYNTAX.has(syntax);
  const isRead =
    isDecoded ||
    READ_AS_STORED.has(syntax) ||
    syntax === RLE_LOSSLESS ||
    syntax === ENCAPSULATED_UNCOMPRESSED;
  if (!isRead) return UNREADABLE_REASONS.compressed;
  const { bitsAllocated, rows, columns } = pixelFactsOf(dataSet);
  const isKnown = READABLE_BITS.has(bitsAllocated) && rows > 0 && columns > 0;
  if (!isKnown) return UNREADABLE_REASONS.pixelFormat;
  // RLE and the decoders give 8 or 16 bits a sample, never 32.
  const isNarrow = isDecoded || syntax === RLE_LOSSLESS;
  if (isNarrow && bitsAllocated === 32) return UNREADABLE_REASONS.pixelFormat;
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

// ————— Frames held in pieces —————

// The bytes of one frame of a file that holds its frames in pieces (RLE,
// and everything compressed). A file that doesn't say where its frames start
// is taken as one piece a frame. Where that can't be (more or fewer pieces
// than frames) and the frames end with a mark, they are found by their
// marks, as Cornerstone's loader finds them.
function piecesOfFrame(dataSet, frame, { endsWithMark = false } = {}) {
  const element = dataSet.elements[PIXEL_DATA];
  if (element.basicOffsetTable?.length) {
    return dicomParser.readEncapsulatedImageFrame(dataSet, element, frame);
  }
  const { numberOfFrames } = pixelFactsOf(dataSet);
  if (endsWithMark && element.fragments?.length !== numberOfFrames) {
    const starts = dicomParser.createJPEGBasicOffsetTable(dataSet, element);
    return dicomParser.readEncapsulatedImageFrame(
      dataSet,
      element,
      frame,
      starts,
    );
  }
  return dicomParser.readEncapsulatedPixelDataFromFragments(
    dataSet,
    element,
    frame,
  );
}

// The same, for a frame that has to be there: dicom-parser's own message
// for one that isn't can quote the file, so it isn't kept.
function encodedFrame(dataSet, frame, options) {
  try {
    return piecesOfFrame(dataSet, frame, options);
  } catch {
    throw new UnreadableDicomError(UNREADABLE_REASONS.notDicom);
  }
}

// ————— RLE —————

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

// ————— Compressed frames —————

// A frame kept in pieces but not compressed: its bytes are the samples.
function readPiecedFrame(dataSet, frame, facts) {
  const { rows, columns, samplesPerPixel, bitsAllocated } = facts;
  const frameBytes = rows * columns * samplesPerPixel * (bitsAllocated / 8);
  const pieces = encodedFrame(dataSet, frame);
  if (pieces.length < frameBytes) {
    throw new UnreadableDicomError(UNREADABLE_REASONS.notDicom);
  }
  // A copy, as for a frame stored plainly. A byte of padding is left out.
  return storedValues(pieces.slice(0, frameBytes).buffer, facts);
}

// What a JPEG decoder is told, as the decoders' own package tells it: a
// baseline JPEG's colours are always turned to red, green and blue, and any
// other JPEG's unless the file says that is what they are.
function decoderParameters(decoder, syntax, { photometricInterpretation }) {
  if (decoder !== "jpeg") return {};
  const isBaseline = syntax === JPEG_BASELINE;
  return {
    convertColorspaceToRgb: isBaseline || photometricInterpretation !== "RGB",
  };
}

// How decoded samples are to be read: by what the decoder says of them, and
// as red, green and blue where it has already turned the colours.
function factsOfDecoded(fileFacts, decoded, parameters) {
  const facts = {
    ...fileFacts,
    bitsAllocated: decoded.bitsAllocated,
    pixelRepresentation: decoded.pixelRepresentation,
    planarConfiguration: decoded.planarConfiguration,
    photometricInterpretation: decoded.photometricInterpretation,
  };
  const isTurnedToRgb =
    parameters.convertColorspaceToRgb ||
    DECODED_AS_RGB.has(decoded.photometricInterpretation);
  if (facts.samplesPerPixel === 3 && isTurnedToRgb) {
    facts.photometricInterpretation = "RGB";
  }
  return facts;
}

async function readCompressedFrame(dataSet, frame, fileFacts, signal) {
  const syntax = transferSyntaxOf(dataSet);
  const decoder = DECODER_OF_SYNTAX.get(syntax);
  const encoded = encodedFrame(dataSet, frame, {
    endsWithMark: ENDS_FRAMES_WITH_A_MARK.has(decoder),
  });
  const parameters = decoderParameters(decoder, syntax, fileFacts);
  let decoded;
  try {
    decoded = await decodeFrame(
      { codec: decoder, facts: fileFacts, parameters, encoded },
      signal,
    );
  } catch (error) {
    // Given up, not failed: the exam was left while the frame waited.
    if (signal?.aborted) throw error;
    throw new UnreadableDicomError(UNREADABLE_REASONS.notDecoded);
  }
  const facts = factsOfDecoded(fileFacts, decoded.facts, parameters);
  const { rows, columns, samplesPerPixel, bitsAllocated } = facts;
  const frameBytes = rows * columns * samplesPerPixel * (bitsAllocated / 8);
  const isWhole =
    READABLE_BITS.has(bitsAllocated) && decoded.bytes.byteLength === frameBytes;
  if (!isWhole) throw new UnreadableDicomError(UNREADABLE_REASONS.notDecoded);
  return { stored: storedValues(decoded.bytes, facts), facts };
}

// ————— Video —————

// Why a video's frame wasn't read, from what its decoder threw: one of
// UNREADABLE_REASONS, or null for an error that isn't the video's.
function reasonOfVideoError(error, kind) {
  if (error instanceof VideoLayoutError)
    return UNREADABLE_REASONS.videoWrapping;
  if (!(error instanceof VideoNotDecodedError)) return null;
  return kind === "mpeg2"
    ? UNREADABLE_REASONS.mpeg2NotDecoded
    : UNREADABLE_REASONS.videoNotDecoded;
}

// One frame of a video, which its decoder gives as red, green and blue, a
// byte each, whatever the file says of its samples.
async function readFrameOfVideo(dataSet, kind, frame, fileFacts, signal) {
  const size = { width: fileFacts.columns, height: fileFacts.rows };
  let stored;
  try {
    stored = await readVideoFrame(dataSet, kind, frame, size, signal);
  } catch (error) {
    // Given up, not failed: the exam was left while the frame waited.
    if (signal?.aborted) throw error;
    const reason = reasonOfVideoError(error, kind);
    if (!reason) throw error;
    throw new UnreadableDicomError(reason);
  }
  const facts = {
    ...fileFacts,
    bitsAllocated: 8,
    bitsStored: 8,
    pixelRepresentation: 0,
    planarConfiguration: 0,
    photometricInterpretation: "RGB",
  };
  return { stored, facts };
}

/**
 * One frame's pixels as whole numbers, row by row: as the file stores them,
 * or as its decoder gives them.
 *
 * @param {object} dataSet From parseDicomFile, with its pixel data.
 * @param {number} [frame] From 0.
 * @param {object} [options]
 * @param {AbortSignal} [options.signal] Gives up a compressed frame that is
 *   still waiting for a decoder.
 * @returns {Promise<{ stored: Uint8Array | Uint16Array | Int16Array |
 *   Uint32Array | Int32Array, facts: object }>} The samples, and what they
 *   are made of: pixelFactsOf(dataSet), with the sample size, sign, layout
 *   and kind of colour a decoder gave them where it differs.
 * @throws {UnreadableDicomError}
 */
export async function readFrame(dataSet, frame = 0, { signal } = {}) {
  const reason = unreadableReason(dataSet);
  if (reason) throw new UnreadableDicomError(reason);
  const facts = pixelFactsOf(dataSet);
  const syntax = transferSyntaxOf(dataSet);
  const videoKind = videoKindOf(syntax);
  if (videoKind) {
    return readFrameOfVideo(dataSet, videoKind, frame, facts, signal);
  }
  if (DECODER_OF_SYNTAX.has(syntax)) {
    return readCompressedFrame(dataSet, frame, facts, signal);
  }
  if (syntax === RLE_LOSSLESS) {
    return { stored: readRleFrame(dataSet, frame, facts), facts };
  }
  if (syntax === ENCAPSULATED_UNCOMPRESSED) {
    return { stored: readPiecedFrame(dataSet, frame, facts), facts };
  }
  return { stored: readStoredFrame(dataSet, frame, facts), facts };
}

/**
 * Lets go of what reading a file's frames started and would keep for the
 * next one (a video's decoder). Called once the frames wanted are read.
 */
export const doneReadingFrames = (dataSet) => letVideoGo(dataSet);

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
