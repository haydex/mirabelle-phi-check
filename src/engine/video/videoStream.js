/**
 * What a video's bytes hold, whichever way they are wrapped: how the
 * browser's decoder is to be set up for it, and where each compressed
 * picture lies.
 *
 * Three wrappings are read: an MP4 file (mp4Track.js), a bare stream of
 * pieces set apart by start codes (elementaryStream.js), and a transport
 * stream, which holds such a bare stream in packets (transportStream.js).
 *
 * @typedef {object} VideoStream
 * @property {object} config What VideoDecoder.configure takes.
 * @property {Uint8Array} [bytes] The bytes the samples lie in, where those
 *   aren't the ones the video came as: a transport stream's video, taken
 *   out of its packets.
 * @property {Array<{ offset: number, size: number, isKey: boolean,
 *   isRestartPoint: boolean, shownAt: number,
 *   rest?: { offset: number, size: number } }>} samples The compressed
 *   pictures in the order they are decoded. `shownAt` is a picture's place
 *   in the order they are shown, from 0: what an MP4's tables say, or what
 *   a bare stream's pictures say themselves. Decoding can start afresh at a
 *   restart point. `rest`: the second of a frame's two fields, where an MP4
 *   holds it apart from the first (mp4Fields.js); the decoder is handed it
 *   straight after the sample's own bytes.
 * @property {boolean} [hasOrderFromPictures] For a bare stream: the places
 *   were worked out from what its pictures say (pictureOrder.js). A decoder
 *   that hands one out of that order shows the working out was wrong.
 * @property {boolean} [isInterlaced] For H.264: whether its frames may be
 *   stored as fields, or with their blocks split into fields, which a
 *   browser's hardware decoder may refuse.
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
import { isTransportStream, videoOfTransportStream } from "./transportStream";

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

const isMp4 = (bytes) =>
  bytes.length > 12 && String.fromCharCode(...bytes.subarray(4, 8)) === "ftyp";

// A bare stream starts with a start code: two or three zeros, then a one.
function startsWithStartCode(bytes) {
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros += 1;
  return zeros >= 2 && bytes[zeros] === 1;
}

// A transport stream's video, out of its packets, is a bare stream: read as
// one, with the bytes its samples now lie in.
function readTransportStream(bytes, kind) {
  const video = videoOfTransportStream(bytes, kind);
  const stream = video ? readElementaryStream(video, kind) : null;
  return stream ? { ...stream, bytes: video } : null;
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
  else if (isTransportStream(bytes)) stream = readTransportStream(bytes, kind);
  else if (startsWithStartCode(bytes))
    stream = readElementaryStream(bytes, kind);
  if (!stream || stream.samples.length === 0) throw new VideoLayoutError();
  return stream;
}
