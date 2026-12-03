/**
 * A DICOM file whose pixel data is a video: one compressed stream for all
 * its frames, where every other file holds each frame by itself.
 *
 * H.264 and HEVC videos are decoded with the browser's own video decoder
 * (engine/video), frame by frame as each is asked for, into red, green and
 * blue. No browser decodes MPEG-2, so those videos go to FFmpeg's decoder,
 * run in a worker (video/mpeg2Reader.js), which also takes them out of
 * whichever wrapping they have.
 */
import { canDecodeMpeg2, createMpeg2Reader } from "../video/mpeg2Reader";
import {
  VideoNotDecodedError,
  canDecodeVideo,
  createVideoReader,
} from "../video/videoReader";
import { VideoLayoutError, readVideoStream } from "../video/videoStream";

const PIXEL_DATA = "x7fe00010";
const NUMBER_OF_FRAMES = "x00280008";
const SYNTAX_ROOT = "1.2.840.10008.1.2.4";

// What each video transfer syntax compresses its pictures as. Each has a
// twin ending in ".1" that may spread the stream over several fragments.
const KIND_OF_NUMBER = new Map([
  ["100", "mpeg2"],
  ["101", "mpeg2"],
  ["102", "h264"],
  ["103", "h264"],
  ["104", "h264"],
  ["105", "h264"],
  ["106", "h264"],
  ["107", "hevc"],
  ["108", "hevc"],
]);

/** Why a video file's frames can't be read here. */
export const VIDEO_PROBLEMS = Object.freeze({
  layout: "layout",
  noDecoder: "noDecoder",
});

/**
 * @param {string} syntax A file's transfer syntax.
 * @returns {"mpeg2" | "h264" | "hevc" | null} The kind of video it names,
 *   or null for a file that isn't a video.
 */
export function videoKindOf(syntax) {
  if (!syntax.startsWith(`${SYNTAX_ROOT}.`)) return null;
  const number = syntax.slice(SYNTAX_ROOT.length + 1).replace(/\.1$/, "");
  return KIND_OF_NUMBER.get(number) ?? null;
}

// The video itself: the file's pixel data, whose fragments are one stream.
// One fragment is read where it lies; several are joined.
function videoBytesOf(dataSet) {
  const fragments = dataSet.elements[PIXEL_DATA]?.fragments ?? [];
  if (fragments.length === 0) return null;
  const { byteArray } = dataSet;
  if (fragments.length === 1) {
    const [{ position, length }] = fragments;
    return byteArray.subarray(position, position + length);
  }
  const total = fragments.reduce((sum, fragment) => sum + fragment.length, 0);
  const joined = new Uint8Array(total);
  let at = 0;
  for (const { position, length } of fragments) {
    joined.set(byteArray.subarray(position, position + length), at);
    at += length;
  }
  return joined;
}

// Each file's video, once looked at: its bytes and what they hold, or the
// reason they can't be read. Kept only as long as the file is.
const opened = new WeakMap();

// A file that says one number of frames and holds a video of another shows
// only the frames both have. Said in the console, in numbers alone.
function warnOfOtherFrameCount(said, held) {
  if (said === undefined || said === held) return;
  console.warn(`[engine] a video file says ${said} frames and holds ${held}`);
}

function openVideo(dataSet, kind) {
  const bytes = videoBytesOf(dataSet);
  if (!bytes) return { problem: VIDEO_PROBLEMS.layout };
  const framesSaid = dataSet.intString(NUMBER_OF_FRAMES);
  // What an MPEG-2 video holds is its decoder's to find, once a frame is
  // asked for.
  if (kind === "mpeg2") return { kind, bytes, framesSaid, reader: null };
  try {
    const stream = readVideoStream(bytes, kind);
    warnOfOtherFrameCount(framesSaid, stream.samples.length);
    // A video taken out of a wrapping is read where it now lies.
    return { kind, bytes: stream.bytes ?? bytes, stream, reader: null };
  } catch (error) {
    if (error instanceof VideoLayoutError) {
      return { problem: VIDEO_PROBLEMS.layout };
    }
    throw error;
  }
}

function videoOf(dataSet, kind) {
  if (!opened.has(dataSet)) opened.set(dataSet, openVideo(dataSet, kind));
  return opened.get(dataSet);
}

/**
 * @param {object} dataSet The file's dicom-parser data set, with its pixel
 *   data.
 * @param {"mpeg2" | "h264" | "hevc"} kind From videoKindOf.
 * @returns {string | null} One of VIDEO_PROBLEMS, or null for a video whose
 *   frames can be asked for.
 */
export function videoProblemOf(dataSet, kind) {
  const canDecode = kind === "mpeg2" ? canDecodeMpeg2() : canDecodeVideo();
  if (!canDecode) return VIDEO_PROBLEMS.noDecoder;
  return videoOf(dataSet, kind).problem ?? null;
}

// What gives a video's frames: FFmpeg's decoder for MPEG-2, the browser's
// own for the rest.
function readerOf(video, kind, size) {
  if (kind !== "mpeg2") {
    return createVideoReader(video.stream, video.bytes, size);
  }
  const { framesSaid } = video;
  return createMpeg2Reader(video.bytes, size, {
    onCounted: (held) => warnOfOtherFrameCount(framesSaid, held),
  });
}

/**
 * One frame of a video file, as red, green and blue for each pixel.
 *
 * @param {object} dataSet The file's dicom-parser data set.
 * @param {"mpeg2" | "h264" | "hevc"} kind From videoKindOf.
 * @param {number} frame Which frame, from 0, in the order they are shown.
 * @param {{ width: number, height: number }} size The file's columns and
 *   rows, which the video's pictures have to match.
 * @param {AbortSignal} [signal] Stops waiting for it.
 * @returns {Promise<Uint8Array>}
 * @throws {VideoNotDecodedError} when the decoder can't give the frame.
 * @throws {VideoLayoutError} when an MPEG-2 video's decoder finds no video
 *   it knows in the file.
 */
export async function readVideoFrame(dataSet, kind, frame, size, signal) {
  const video = videoOf(dataSet, kind);
  if (video.problem) throw new VideoNotDecodedError();
  video.reader ??= readerOf(video, kind, size);
  return video.reader.readFrame(frame, signal);
}

/**
 * Lets a file's video decoder go, once the frames wanted of it are read:
 * a browser has only so many. Asking for another frame starts one again.
 * An MPEG-2 video's decoder isn't the browser's, and starting it again
 * means reading the whole video through, so it is left to go by itself
 * once nothing has been asked of it for a while.
 *
 * @param {object} dataSet The file's dicom-parser data set.
 */
export function letVideoGo(dataSet) {
  const video = opened.get(dataSet);
  if (!video?.reader || video.kind === "mpeg2") return;
  video.reader.close();
  video.reader = null;
}
