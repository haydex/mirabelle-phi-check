/**
 * Decodes an MPEG-2 video's pictures, off the page's own thread, with
 * FFmpeg's decoder built to WebAssembly (libav.js, in vendor/libav: no
 * browser decodes MPEG-2 itself). Its files are fetched when the first
 * MPEG-2 video is opened, not before.
 *
 * FFmpeg takes the video out of whichever wrapping it has (a transport
 * stream, a program stream, a bare stream or an MP4) one compressed picture
 * at a time. They are read through once to learn what kind each is, which
 * gives the order they are shown in and where decoding can start
 * (mpeg2Pictures.js). After that they are read again as pictures are asked
 * for: forwards from a starting place, each handed to the decoder with its
 * stored place written on it, so a picture that comes out says which it is.
 *
 * In:  { open: { video: ArrayBuffer, width, height } }, then any number of
 *      { read: place in the order shown, id } and { forget: id }.
 * Out: { opened: { frames } } or { failed: "layout" | "decoder" }, then for
 *      each read not forgotten { id, rgb: ArrayBuffer } or
 *      { id, failed: true }.
 */
/* global importScripts, LibAV */
import {
  NOT_SHOWN,
  pictureFactsOf,
  shownPlaces,
  startingPlaces,
} from "./mpeg2Pictures";
import { rgbOfPlanes } from "./yuvToRgb";

const LOADER_URL = new URL(
  "../../../vendor/libav/libav-6.11.9.0.2-mpeg2.js",
  import.meta.url,
);
const ENGINE_URL = new URL(
  "../../../vendor/libav/libav-6.11.9.0.2-mpeg2.wasm.js",
  import.meta.url,
);
const BINARY_URL = new URL(
  "../../../vendor/libav/libav-6.11.9.0.2-mpeg2.wasm.wasm",
  import.meta.url,
);

const FILE = "video";
// FFmpeg's numbers for MPEG-1 and MPEG-2 video.
const MPEG1_VIDEO = 1;
const MPEG2_VIDEO = 2;
// How much of the video is read at a time: more when its pictures are only
// listed, less when each is about to be decoded.
const LISTED_AT_ONCE = 4 * 1024 * 1024;
const DECODED_AT_ONCE = 256 * 1024;
// FFmpeg's numbers for the standards a video's colours may follow.
const STANDARD_OF_COLOUR_SPACE = new Map([
  [1, "bt709"],
  [5, "bt601"],
  [6, "bt601"],
]);
// Players take a video that doesn't say to follow one by its size.
const HIGH_DEFINITION_FROM_HEIGHT = 720;

/** The video has no wrapping FFmpeg knows, or no pictures in it. */
class NoVideoError extends Error {
  constructor() {
    super("No MPEG-2 video was found in the file's pixel data");
    this.name = "NoVideoError";
  }
}

let libav = null;
let size = null;
let standard = "bt601";

// The demuxer, which hands the compressed pictures out in the order stored:
// its packet, which stream is the video, the stored place of the next
// picture it will give, and those read but not yet decoded.
let demuxer = 0;
let demuxerPacket = 0;
let videoStream = -1;
let nextStored = 0;
let isAtEnd = false;
let ahead = [];

// What the first reading through learnt: each stored picture's place in the
// order shown and where decoding starts for it, and the stored place of each
// picture shown.
let shownAt = null;
let startFor = null;
let storedAt = null;

// The decoder, and the run under way: where it started, the last picture
// that came out of it, and whether everything it held has been asked out
// of it, which ends it.
let decoder = null;
let hasRun = false;
let runStart = 0;
let lastOut = -1;
let isEmptied = false;

// Who waits for which picture (by its place in the order shown).
const waiting = new Map();
let isServing = false;

// FFmpeg is told to say nothing: what it would write to the console may
// quote the video's own labels.
async function loadLibav() {
  importScripts(LOADER_URL.href);
  const loaded = await LibAV.LibAV({
    noworker: true,
    toImport: ENGINE_URL.href,
    wasmurl: BINARY_URL.href,
  });
  await loaded.av_log_set_level(loaded.AV_LOG_QUIET);
  return loaded;
}

// A stream of MPEG video: MPEG-2, or what a bare stream is taken for until
// its headers are read, MPEG-1.
const isMpegVideo = (stream) =>
  stream.codec_type === libav.AVMEDIA_TYPE_VIDEO &&
  (stream.codec_id === MPEG2_VIDEO || stream.codec_id === MPEG1_VIDEO);

// FFmpeg's own words for a file it can't open may quote the file, so only
// the fact is kept.
async function demuxerOfFile() {
  try {
    return await libav.ff_init_demuxer_file(FILE);
  } catch {
    throw new NoVideoError();
  }
}

async function openDemuxer() {
  const [context, streams] = await demuxerOfFile();
  demuxer = context;
  const video = streams.find(isMpegVideo);
  if (!video) throw new NoVideoError();
  videoStream = video.index;
  nextStored = 0;
  isAtEnd = false;
  ahead = [];
  return video;
}

async function reopenDemuxer() {
  await libav.avformat_close_input_js(demuxer);
  await openDemuxer();
}

// The next compressed pictures of the video, about `bytes` of them, each
// with its stored place. None, where that stretch holds only other streams.
async function readPictures(bytes) {
  const [result, packets] = await libav.ff_read_frame_multi(
    demuxer,
    demuxerPacket,
    { limit: bytes, unify: true },
  );
  const isReadable =
    result === 0 || result === -libav.EAGAIN || result === libav.AVERROR_EOF;
  if (!isReadable) throw new NoVideoError();
  isAtEnd = result === libav.AVERROR_EOF;
  const pictures = (packets[0] ?? []).filter(
    (packet) => packet.stream_index === videoStream,
  );
  pictures.forEach((packet) => {
    packet.stored = nextStored;
    nextStored += 1;
  });
  return pictures;
}

// The first reading through: what kind each picture is.
async function listPictures() {
  const facts = [];
  while (!isAtEnd) {
    const pictures = await readPictures(LISTED_AT_ONCE);
    pictures.forEach((packet) => facts.push(pictureFactsOf(packet.data)));
  }
  return facts;
}

function learnOrder(facts) {
  shownAt = shownPlaces(facts);
  startFor = startingPlaces(facts);
  const shown = shownAt.filter((place) => place !== NOT_SHOWN);
  storedAt = new Int32Array(shown.length);
  shownAt.forEach((place, stored) => {
    if (place !== NOT_SHOWN) storedAt[place] = stored;
  });
}

// The standard the video's colours follow: the one it names, else by the
// size of its pictures.
function colourStandardOf(said) {
  const bySize = size.height < HIGH_DEFINITION_FROM_HEIGHT ? "bt601" : "bt709";
  return STANDARD_OF_COLOUR_SPACE.get(said.color_space) ?? bySize;
}

// The decoder takes what the wrapping says of the video (an MP4 may keep
// the video's first header there), named as MPEG-2 whatever the wrapping
// took it for: a bare stream is taken for MPEG-1 until its headers are read.
async function openDecoder(said) {
  const [, context, packet, frame] = await libav.ff_init_decoder("mpeg2video", {
    codecpar: { ...said, codec_id: MPEG2_VIDEO },
  });
  decoder = { context, packet, frame };
}

async function open(request) {
  size = { width: request.width, height: request.height };
  libav = await loadLibav();
  // FFmpeg reads the video as a file of its own, which takes the bytes
  // handed over as they are, without another copy.
  await libav.writeFile(FILE, new Uint8Array(request.video), { canOwn: true });
  demuxerPacket = await libav.av_packet_alloc();
  const video = await openDemuxer();
  const said = await libav.ff_copyout_codecpar(video.codecpar);
  standard = colourStandardOf(said);
  learnOrder(await listPictures());
  if (storedAt.length === 0) throw new NoVideoError();
  await reopenDemuxer();
  await openDecoder(said);
  return storedAt.length;
}

// ————— Decoding —————

// The stored place of the next picture the decoder will be handed.
const nextToDecode = () => ahead[0]?.stored ?? nextStored;

// Moves on to the picture stored at `stored` without decoding what lies
// before it, going back to the beginning first if it has gone by.
async function goTo(stored) {
  if (stored < nextToDecode()) await reopenDemuxer();
  for (;;) {
    while (ahead.length > 0 && ahead[0].stored < stored) ahead.shift();
    if (ahead.length > 0 || isAtEnd) return;
    ahead = await readPictures(DECODED_AT_ONCE);
  }
}

// Where decoding has to start to give the picture shown at `shown`.
const startOf = (shown) => startFor[storedAt[shown]];

// Whether the run under way gives the picture shown at `shown`, sooner or
// later: it started at or before the place that picture needs.
const isOfThisRun = (shown) => startOf(shown) >= runStart;

async function startRunFor(shown) {
  const start = startOf(shown);
  await goTo(start);
  await libav.avcodec_flush_buffers(decoder.context);
  hasRun = true;
  isEmptied = false;
  runStart = start;
  lastOut = -1;
}

// Whether the picture shown at `shown` takes a run of its own: none is
// under way, the one under way started too late for it or has gone past
// it, or a starting place nearer to it lies ahead.
const needsNewRun = (shown) =>
  !hasRun ||
  isEmptied ||
  !isOfThisRun(shown) ||
  shown <= lastOut ||
  startOf(shown) > nextToDecode();

// A compressed picture as the decoder takes it, with its stored place
// written where a time would go: the picture decoded from it carries that.
const stamped = ({ data, flags, stored }) => ({
  data,
  flags,
  pts: stored,
  ptshi: 0,
  dts: stored,
  dtshi: 0,
});

// Hands the decoder the next compressed picture, or at the end of the video
// asks it for what it still holds, which ends the run. Gives the pictures
// that came out, in the order shown: none or one, as a rule.
async function decodeNext() {
  while (ahead.length === 0 && !isAtEnd) {
    ahead = await readPictures(DECODED_AT_ONCE);
  }
  const { context, packet, frame } = decoder;
  if (ahead.length > 0) {
    const next = [stamped(ahead.shift())];
    return libav.ff_decode_multi(context, packet, frame, next, {
      ignoreErrors: true,
    });
  }
  isEmptied = true;
  return libav.ff_decode_multi(context, packet, frame, [], {
    fin: true,
    ignoreErrors: true,
  });
}

// A decoded picture as red, green and blue, or null for one that isn't the
// size the file gives or isn't kept the way MPEG-2 keeps pictures.
function rgbOf(frame) {
  const isHalfColour = frame.format === libav.AV_PIX_FMT_YUV420P;
  const isKnown = isHalfColour || frame.format === libav.AV_PIX_FMT_YUV422P;
  const isRightSize =
    frame.width === size.width && frame.height === size.height;
  if (!isKnown || !isRightSize) return null;
  return rgbOfPlanes(
    {
      data: frame.data,
      layout: frame.layout,
      width: frame.width,
      height: frame.height,
      colourOnEveryLine: !isHalfColour,
    },
    standard,
  );
}

function answer(shown, rgb) {
  const ids = waiting.get(shown) ?? [];
  waiting.delete(shown);
  ids.forEach((id, place) => {
    // Each asker gets a picture of its own to keep.
    const own = place === ids.length - 1 ? rgb : rgb?.slice();
    if (own) postMessage({ id, rgb: own.buffer }, [own.buffer]);
    else postMessage({ id, failed: true });
  });
}

const fail = (shown) => answer(shown, null);

// The pictures waited for that this run was to give after the last one out
// and before the one shown at `before`.
const waitedOfThisRunBefore = (before) =>
  [...waiting.keys()].filter(
    (waited) => waited > lastOut && waited < before && isOfThisRun(waited),
  );

// The place in the order shown of a picture out of the decoder, which
// carries the stored place written on what it was decoded from.
function shownPlaceOf(frame) {
  const isStamped = frame.ptshi === 0 && frame.pts < shownAt.length;
  return isStamped ? shownAt[frame.pts] : NOT_SHOWN;
}

// A picture out of the decoder. Whoever waits for it gets it. And a picture
// waited for that this run should have given before this one never will
// come of it: it is damaged.
function onPicture(frame) {
  const shown = shownPlaceOf(frame);
  if (shown === NOT_SHOWN) return;
  const missed = waitedOfThisRunBefore(shown);
  lastOut = Math.max(lastOut, shown);
  missed.forEach(fail);
  if (waiting.has(shown)) answer(shown, rgbOf(frame));
}

// Nothing more comes of this run: whoever waits for a picture it was still
// to give is told so. The others take a run of their own.
function onRunEnded() {
  waitedOfThisRunBefore(Infinity).forEach(fail);
}

// One step for the lowest picture waited for: a new run if it needs one,
// then the next picture decoded.
async function stepFor(shown) {
  if (needsNewRun(shown)) await startRunFor(shown);
  const frames = await decodeNext();
  frames.forEach(onPicture);
  if (isEmptied) onRunEnded();
}

function failEveryone() {
  [...waiting.keys()].forEach(fail);
}

// Runs until nobody is waiting. The kind of failure is left in the console,
// never anything of the video, and the next request starts a run afresh.
async function serve() {
  if (isServing) return;
  isServing = true;
  try {
    while (waiting.size > 0) {
      await stepFor(Math.min(...waiting.keys()));
    }
  } catch (error) {
    console.warn("[engine] an MPEG-2 video wasn't decoded:", error?.name);
    hasRun = false;
    failEveryone();
  } finally {
    isServing = false;
  }
}

function read(shown, id) {
  const isInVideo =
    Number.isInteger(shown) && shown >= 0 && shown < storedAt.length;
  if (!isInVideo) {
    postMessage({ id, failed: true });
    return;
  }
  if (!waiting.has(shown)) waiting.set(shown, []);
  waiting.get(shown).push(id);
  serve();
}

// An asker that has stopped waiting: its picture isn't decoded for it.
function forget(id) {
  for (const [shown, ids] of waiting) {
    if (!ids.includes(id)) continue;
    const others = ids.filter((other) => other !== id);
    if (others.length > 0) waiting.set(shown, others);
    else waiting.delete(shown);
    return;
  }
}

async function onOpen(request) {
  try {
    postMessage({ opened: { frames: await open(request) } });
  } catch (error) {
    console.warn("[engine] an MPEG-2 video wasn't opened:", error?.name);
    const failed = error instanceof NoVideoError ? "layout" : "decoder";
    postMessage({ failed });
  }
}

self.onmessage = ({ data }) => {
  if (data.open) onOpen(data.open);
  else if (data.forget !== undefined) forget(data.forget);
  else if (storedAt) read(data.read, data.id);
  else postMessage({ id: data.id, failed: true });
};
