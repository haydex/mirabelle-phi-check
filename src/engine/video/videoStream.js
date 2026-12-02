/**
 * What a video's bytes hold, whichever way they are wrapped: how the
 * browser's decoder is to be set up for it, and where each compressed
 * picture lies.
 *
 * Two wrappings are read: an MP4 file (mp4Track.js), and a bare stream of
 * pieces set apart by start codes (elementaryStream.js). A transport
 * stream, which a recorder may write instead, is not.
 *
 * @typedef {object} VideoStream
 * @property {object} config What VideoDecoder.configure takes.
 * @property {Array<{ offset: number, size: number, isKey: boolean,
 *   isRestartPoint: boolean, shownAt?: number }>} samples The compressed
 *   pictures in the order they are decoded. `shownAt` is a picture's place
 *   in the order they are shown, where the wrapping says (see
 *   hasShownOrder). Decoding can start afresh at a restart point.
 * @property {boolean} hasShownOrder Whether every sample has `shownAt`.
 *   Without it the decoder's own order is gone by: it hands pictures out in
 *   the order they are shown.
 * @property {Uint8Array} [parameterSets] For a bare stream: what the
 *   decoder needs before the first picture, handed over again at each
 *   restart point.
 * @property {{ described: boolean, fullRange?: boolean, named?: object }
 *   | null} [colours] For H.264: whether the stream names its colours (the
 *   decoder then reads them itself), whether it says its samples use the
 *   full range, and, for a stream that names none, what the file around it
 *   names them as (in VideoDecoder's words). Null where this isn't read: the
 *   decoder is then left to it.
 */
import { readElementaryStream } from "./elementaryStream";
import { readMp4Track } from "./mp4Track";

/**
 * A video whose wrapping this reader doesn't take. Carries nothing of the
 * video.
 */
export class VideoLayoutError extends Error {
  constructor() {
    super("The video's wrapping isn't one the reader takes");
    this.name = "VideoLayoutError";
  }
}

const TRANSPORT_PACKET = 188;
const TRANSPORT_MARK = 0x47;

const isMp4 = (bytes) =>
  bytes.length > 12 && String.fromCharCode(...bytes.subarray(4, 8)) === "ftyp";

// A transport stream is packets of one length, each starting with the same
// byte.
const isTransportStream = (bytes) =>
  bytes.length > 3 * TRANSPORT_PACKET &&
  [0, 1, 2].every(
    (packet) => bytes[packet * TRANSPORT_PACKET] === TRANSPORT_MARK,
  );

// A bare stream starts with a start code: two or three zeros, then a one.
function startsWithStartCode(bytes) {
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros += 1;
  return zeros >= 2 && bytes[zeros] === 1;
}

/**
 * @param {Uint8Array} bytes The whole video.
 * @param {"h264" | "hevc"} kind What its pictures are compressed as.
 * @returns {VideoStream}
 * @throws {VideoLayoutError}
 */
export function readVideoStream(bytes, kind) {
  let stream = null;
  if (isMp4(bytes)) stream = readMp4Track(bytes, kind);
  else if (isTransportStream(bytes)) stream = null;
  else if (startsWithStartCode(bytes))
    stream = readElementaryStream(bytes, kind);
  if (!stream || stream.samples.length === 0) throw new VideoLayoutError();
  return stream;
}
