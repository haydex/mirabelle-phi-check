/**
 * A DICOM file whose pixel data is a video: one compressed stream for all
 * its frames, where every other file holds each frame by itself.
 *
 * H.264 and HEVC videos are decoded with the browser's own video decoder
 * (engine/video), frame by frame as each is asked for, into red, green and
 * blue. MPEG-2 videos are not: no browser decodes them.
 */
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
  mpeg2: "mpeg2",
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
function warnOfOtherFrameCount(dataSet, stream) {
  const said = dataSet.intString(NUMBER_OF_FRAMES);
  const held = stream.samples.length;
  if (said === undefined || said === held) return;
  console.warn(`[engine] a video file says ${said} frames and holds ${held}`);
}

function openVideo(dataSet, kind) {
  const bytes = videoBytesOf(dataSet);
  if (!bytes) return { problem: VIDEO_PROBLEMS.layout };
  try {
    const stream = readVideoStream(bytes, kind);
    warnOfOtherFrameCount(dataSet, stream);
    return { bytes, stream, reader: null };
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
  if (kind === "mpeg2") return VIDEO_PROBLEMS.mpeg2;
  if (!canDecodeVideo()) return VIDEO_PROBLEMS.noDecoder;
  return videoOf(dataSet, kind).problem ?? null;
}

/**
 * One frame of a video file, as red, green and blue for each pixel.
 *
 * @param {object} dataSet The file's dicom-parser data set.
 * @param {"h264" | "hevc"} kind From videoKindOf.
 * @param {number} frame Which frame, from 0, in the order they are shown.
 * @param {{ width: number, height: number }} size The file's columns and
 *   rows, which the video's pictures have to match.
 * @param {AbortSignal} [signal] Stops waiting for it.
 * @returns {Promise<Uint8Array>}
 * @throws {VideoNotDecodedError} when the browser can't give the frame.
 */
export async function readVideoFrame(dataSet, kind, frame, size, signal) {
  const video = videoOf(dataSet, kind);
  if (video.problem) throw new VideoNotDecodedError();
  video.reader ??= createVideoReader(video.stream, video.bytes, size);
  return video.reader.readFrame(frame, signal);
}

/**
 * Lets a file's video decoder go, once the frames wanted of it are read:
 * a browser has only so many. Asking for another frame starts one again.
 *
 * @param {object} dataSet The file's dicom-parser data set.
 */
export function letVideoGo(dataSet) {
  const video = opened.get(dataSet);
  if (!video?.reader) return;
  video.reader.close();
  video.reader = null;
}
