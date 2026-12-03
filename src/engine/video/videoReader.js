/**
 * Decodes a video's pictures with the browser's own video decoder
 * (WebCodecs), each as it is asked for, as plain red, green and blue.
 *
 * A video's pictures lean on the ones before them, so they are decoded in
 * a run: from a picture decoding can start at, forwards. Asking for
 * pictures in rising order, as an exam's loader does, is one run through
 * the video. Asking for an earlier one, or for one far ahead, starts a new
 * run at the nearest starting place before it.
 *
 * The decoder hands pictures out in the order they are shown, some of them
 * only once it has been given the next few. A run hands it no more than it
 * needs to give the pictures asked for, keeps the few that come out unasked
 * for the next request, and the decoder is let go once nothing has been
 * asked for a while.
 */

// Compressed pictures inside the decoder at a time, to begin with. A
// decoder that needs more before it gives one is allowed one more each
// time it has been waited on with nothing to show: for PATIENCE_MS up to
// as many as decoders are known to hold back, and for longer past that, so
// that a decoder that is only slow isn't handed the whole video.
const IN_DECODER_AT_FIRST = 3;
const USUAL_MOST_IN_DECODER = 16;
const PATIENCE_MS = 25;
const LONG_PATIENCE_MS = 150;
// Decoded pictures nobody has asked for yet: those the decoder had been
// handed when the last one asked for came out. Kept up to this many bytes.
const MOST_KEPT_AHEAD_BYTES = 512 * 1024 * 1024;
const LET_GO_AFTER_MS = 15_000;

// What a video that doesn't name its colours is taken to have: what players
// take it to have, by the size of its pictures. A decoder left to guess may
// guess otherwise, and two decoders in one browser did.
const COLOURS_OF_SMALL_PICTURES = Object.freeze({
  primaries: "smpte170m",
  transfer: "smpte170m",
  matrix: "smpte170m",
});
const COLOURS_OF_LARGE_PICTURES = Object.freeze({
  primaries: "bt709",
  transfer: "bt709",
  matrix: "bt709",
});
const LARGE_FROM_HEIGHT = 720;

/**
 * A picture the browser's decoder couldn't give: it doesn't decode this
 * kind of video, the video is damaged, or it has no such picture. Carries
 * nothing of the video.
 */
export class VideoNotDecodedError extends Error {
  constructor() {
    super("The video's picture wasn't decoded");
    this.name = "VideoNotDecodedError";
  }
}

/** Whether this browser has a video decoder a page can use. */
export const canDecodeVideo = () =>
  typeof globalThis.VideoDecoder === "function" &&
  typeof globalThis.OffscreenCanvas === "function";

// Red, green and blue for each pixel, from a canvas's red, green, blue and
// opacity.
function withoutOpacity(rgba, pixels) {
  const rgb = new Uint8Array(pixels * 3);
  for (let pixel = 0; pixel < pixels; pixel += 1) {
    rgb[pixel * 3] = rgba[pixel * 4];
    rgb[pixel * 3 + 1] = rgba[pixel * 4 + 1];
    rgb[pixel * 3 + 2] = rgba[pixel * 4 + 2];
  }
  return rgb;
}

// Two runs of bytes as one.
function joined(first, second) {
  const both = new Uint8Array(first.length + second.length);
  both.set(first, 0);
  both.set(second, first.length);
  return both;
}

// The colours the decoder is told a stream has, or null to leave it to
// read them from the stream.
function coloursToTell(colours, height) {
  if (!colours || colours.described) return null;
  if (colours.named) return colours.named;
  const bySize =
    height < LARGE_FROM_HEIGHT
      ? COLOURS_OF_SMALL_PICTURES
      : COLOURS_OF_LARGE_PICTURES;
  return { ...bySize, fullRange: colours.fullRange === true };
}

// What the decoder is set up with: the stream's own set-up, the size of its
// pictures (which a browser picks a decoder by), and its colours where the
// stream doesn't name them.
function decoderSetUp(stream, { width, height }) {
  const setUp = { codedWidth: width, codedHeight: height, ...stream.config };
  const colours = coloursToTell(stream.colours, height);
  return colours ? { ...setUp, colorSpace: colours } : setUp;
}

// The set-ups to try, in turn. An interlaced video asks for the browser's
// software decoder first: the hardware one Chrome uses refuses fields.
function decoderSetUps(stream, size) {
  const setUp = decoderSetUp(stream, size);
  if (!stream.isInterlaced) return [setUp];
  return [{ ...setUp, hardwareAcceleration: "prefer-software" }, setUp];
}

/**
 * @param {import("./videoStream").VideoStream} stream
 * @param {Uint8Array} bytes The whole video, which `stream` points into.
 * @param {{ width: number, height: number }} size The size its pictures
 *   have to come out at.
 * @returns {{ frameCount: number,
 *   readFrame: (index: number, signal?: AbortSignal) => Promise<Uint8Array>,
 *   close: () => void }}
 */
export function createVideoReader(stream, bytes, { width, height }) {
  const { samples } = stream;
  // Each picture's sample, by its place in the order they are shown.
  const sampleShownAt = new Array(samples.length);
  samples.forEach((sample, index) => {
    sampleShownAt[sample.shownAt] = index;
  });

  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const setUps = decoderSetUps(stream, { width, height });

  let decoder = null;
  // Checked once: the first of the set-ups the browser decodes, if any.
  let supported = null;
  let setUp = null;
  // The run under way: its number (a picture from a decoder let go is
  // passed over), where it started, the next sample to hand over, and how
  // many it has handed over and been given back.
  let run = 0;
  let runStart = 0;
  let nextSample = 0;
  let handedOver = 0;
  let givenBack = 0;
  let mostInDecoder = IN_DECODER_AT_FIRST;
  // The last picture that came out: one asked for at or before it, and not
  // kept, takes a new run.
  let lastOut = -1;
  // The place of the last picture this run gave. A decoder hands pictures
  // out in the order they are shown: one that comes out of the order worked
  // out for a bare stream shows the working out was wrong, and nothing more
  // of the video is given.
  let lastOfRun = -1;
  let isOrderWrong = false;
  let isAtEnd = false;
  let isRunning = false;
  let letGoTimer = 0;
  // Wakes the run when a picture comes out, or its decoder goes.
  let wake = null;
  // Who is waiting for which picture, the run last started for each of
  // those pictures, and pictures that came out unasked.
  const waiting = new Map();
  const ownRunOf = new Map();
  const keptAhead = new Map();
  let keptAheadBytes = 0;

  function settle(index, give) {
    const askers = waiting.get(index);
    if (!askers) return;
    waiting.delete(index);
    ownRunOf.delete(index);
    askers.forEach(give);
  }

  const fail = (index) =>
    settle(index, (asker) => asker.reject(new VideoNotDecodedError()));

  const failEveryone = () => [...waiting.keys()].forEach(fail);

  // The decoder is let go and whoever waits is told, with the kind of
  // failure (never anything of the video) left in the console.
  function giveUp(error) {
    console.warn("[engine] a video's pictures weren't decoded:", error?.name);
    letDecoderGo();
    failEveryone();
  }

  function forgetKeptAhead() {
    keptAhead.clear();
    keptAheadBytes = 0;
  }

  function letDecoderGo() {
    if (decoder && decoder.state !== "closed") decoder.close();
    decoder = null;
    run += 1;
    forgetKeptAhead();
    wake?.(false);
  }

  // The picture as red, green and blue, at the size asked for. A video
  // whose pictures are another size isn't the one its file describes.
  function rgbOf(frame) {
    const { visibleRect } = frame;
    const isRightSize =
      (visibleRect.width === width && visibleRect.height === height) ||
      (frame.displayWidth === width && frame.displayHeight === height);
    if (!isRightSize) throw new VideoNotDecodedError();
    context.drawImage(frame, 0, 0, width, height);
    const { data } = context.getImageData(0, 0, width, height);
    return withoutOpacity(data, width * height);
  }

  function keepAhead(index, rgb) {
    if (keptAheadBytes + rgb.byteLength > MOST_KEPT_AHEAD_BYTES) return;
    keptAhead.set(index, rgb);
    keptAheadBytes += rgb.byteLength;
  }

  function takeKeptAhead(index) {
    const rgb = keptAhead.get(index);
    if (!rgb) return null;
    keptAhead.delete(index);
    keptAheadBytes -= rgb.byteLength;
    return rgb;
  }

  // Pictures are asked for in rising order: those kept from before the one
  // asked for now won't be.
  function dropKeptBefore(index) {
    [...keptAhead.keys()]
      .filter((kept) => kept < index)
      .forEach((kept) => takeKeptAhead(kept));
  }

  const highestWaiting = () => Math.max(-1, ...waiting.keys());

  // Whether a picture came out of the order worked out for its stream.
  function isOutOfOrder(index) {
    const isKnown = Number.isInteger(index) && index >= 0;
    return !isKnown || index >= samples.length || index <= lastOfRun;
  }

  // A picture out of the decoder, which says its place by the stamp its
  // sample went in with: given to who waits for it, kept if it is past
  // everything asked for so far, dropped otherwise.
  function onPicture(frame, ofRun) {
    try {
      if (ofRun !== run) return;
      const index = frame.timestamp;
      if (stream.hasOrderFromPictures && isOutOfOrder(index)) {
        isOrderWrong = true;
        throw new VideoNotDecodedError();
      }
      lastOfRun = index;
      givenBack += 1;
      lastOut = Math.max(lastOut, index);
      const isAwaited = waiting.has(index);
      if (isAwaited || index > highestWaiting()) {
        const rgb = rgbOf(frame);
        if (isAwaited) settle(index, (asker) => asker.resolve(rgb));
        else keepAhead(index, rgb);
      }
      wake?.(true);
    } catch (error) {
      giveUp(error);
    } finally {
      frame.close();
    }
  }

  // The browser has closed the decoder: the next request starts another.
  function onDecoderError(error, ofRun) {
    if (ofRun !== run) return;
    decoder = null;
    giveUp(error);
  }

  // The starting place for a run that has to give picture `index`: the
  // last restart point at or before its sample, and not shown after it.
  function startingSampleFor(index) {
    for (let sample = sampleShownAt[index]; sample > 0; sample -= 1) {
      const { isRestartPoint, shownAt } = samples[sample];
      if (isRestartPoint && shownAt <= index) return sample;
    }
    return 0;
  }

  // A decoder of its own for each run, so nothing of an earlier run can
  // come out of it.
  function startRunAt(sample) {
    letDecoderGo();
    const ofRun = run;
    decoder = new VideoDecoder({
      output: (frame) => onPicture(frame, ofRun),
      error: (error) => onDecoderError(error, ofRun),
    });
    decoder.configure(setUp);
    runStart = sample;
    nextSample = sample;
    handedOver = 0;
    givenBack = 0;
    // Nothing comes out before the picture a run starts at, save from the
    // video's very start: pictures stored after its first may be shown
    // before it.
    lastOut = sample === 0 ? -1 : samples[sample].shownAt - 1;
    lastOfRun = -1;
    isAtEnd = false;
  }

  // The bytes of one compressed picture: a frame's two fields one after the
  // other, where they don't lie together in the file (see mp4Fields.js).
  function bytesOf({ offset, size, rest }) {
    const first = bytes.subarray(offset, offset + size);
    if (!rest) return first;
    return joined(first, bytes.subarray(rest.offset, rest.offset + rest.size));
  }

  // One compressed picture, as the decoder takes it. A bare stream's
  // parameter sets go before each picture a run can start at.
  function chunkOf(sample) {
    const { isKey, isRestartPoint, shownAt } = samples[sample];
    const picture = bytesOf(samples[sample]);
    const startsRun = isRestartPoint || sample === 0;
    return new EncodedVideoChunk({
      type: isKey || sample === runStart ? "key" : "delta",
      timestamp: shownAt,
      data:
        stream.parameterSets && startsRun
          ? joined(stream.parameterSets, picture)
          : picture,
    });
  }

  // Waits for the next picture of the run, a moment at most: a longer one
  // once the decoder holds as many as decoders usually hold back.
  // Resolves to whether one came.
  const nextPicture = () =>
    new Promise((resolve) => {
      const patience =
        mostInDecoder < USUAL_MOST_IN_DECODER ? PATIENCE_MS : LONG_PATIENCE_MS;
      const timer = setTimeout(() => wake?.(false), patience);
      wake = (came) => {
        clearTimeout(timer);
        wake = null;
        resolve(came);
      };
    });

  // Whether a picture waited for needs a run of its own: there is none
  // under way, it has gone by, or a starting place nearer to it lies ahead
  // of this run.
  function needsNewRun(index) {
    if (!decoder || isAtEnd) return true;
    if (index <= lastOut) return true;
    return startingSampleFor(index) > nextSample;
  }

  async function isSupported() {
    if (supported !== null) return supported;
    for (const candidate of setUps) {
      const answer = await VideoDecoder.isConfigSupported(candidate);
      if (answer.supported === true) {
        setUp = candidate;
        break;
      }
    }
    supported = setUp !== null;
    return supported;
  }

  // Everything handed over: the decoder gives what it still holds. A
  // decoder let go meanwhile (its pictures were all read, say) gives up on
  // that, which is no failure of the video's.
  async function finishRun() {
    const ofRun = run;
    try {
      await decoder.flush();
    } catch (error) {
      if (ofRun === run) throw error;
      return;
    }
    if (ofRun === run) isAtEnd = true;
  }

  // One step of a run for the lowest picture waited for: a new run if it
  // needs one, else the next sample handed over, or a wait for the decoder.
  // A picture fails if the run under way was started for it and didn't give
  // it. Had a run for an earlier picture taken that run's place, it gets
  // another.
  async function stepFor(index) {
    if (needsNewRun(index)) {
      if (ownRunOf.get(index) === run) {
        fail(index);
        return;
      }
      startRunAt(startingSampleFor(index));
      ownRunOf.set(index, run);
    }
    if (nextSample >= samples.length) {
      await finishRun();
    } else if (handedOver - givenBack >= mostInDecoder) {
      const came = await nextPicture();
      if (!came && decoder) mostInDecoder += 1;
    } else {
      decoder.decode(chunkOf(nextSample));
      nextSample += 1;
      handedOver += 1;
    }
  }

  // Runs until nobody is waiting.
  async function runForWaiting() {
    if (isRunning) return;
    isRunning = true;
    clearTimeout(letGoTimer);
    try {
      if (!(await isSupported())) throw new VideoNotDecodedError();
      while (waiting.size > 0) {
        await stepFor(Math.min(...waiting.keys()));
      }
    } catch (error) {
      giveUp(error);
    } finally {
      isRunning = false;
      letGoTimer = setTimeout(letDecoderGo, LET_GO_AFTER_MS);
    }
  }

  function stopWaiting(index, asker) {
    const others = (waiting.get(index) ?? []).filter(
      (other) => other !== asker,
    );
    if (others.length > 0) {
      waiting.set(index, others);
    } else {
      waiting.delete(index);
      ownRunOf.delete(index);
    }
  }

  /**
   * @param {number} index The picture, in the order they are shown, from 0.
   * @param {AbortSignal} [signal] Stops waiting for it.
   * @returns {Promise<Uint8Array>} Red, green and blue for each pixel.
   * @throws {VideoNotDecodedError}
   */
  function readFrame(index, signal) {
    const isInVideo = Number.isInteger(index) && index >= 0;
    if (!isInVideo || index >= samples.length || isOrderWrong) {
      return Promise.reject(new VideoNotDecodedError());
    }
    if (signal?.aborted) return Promise.reject(signal.reason);
    dropKeptBefore(index);
    const kept = takeKeptAhead(index);
    if (kept) return Promise.resolve(kept);
    return new Promise((resolve, reject) => {
      const stopListening = () => signal?.removeEventListener("abort", onAbort);
      const asker = {
        resolve: (rgb) => {
          stopListening();
          resolve(rgb);
        },
        reject: (error) => {
          stopListening();
          reject(error);
        },
      };
      function onAbort() {
        stopWaiting(index, asker);
        reject(signal.reason);
      }
      signal?.addEventListener("abort", onAbort, { once: true });
      if (!waiting.has(index)) waiting.set(index, []);
      waiting.get(index).push(asker);
      runForWaiting();
    });
  }

  function close() {
    clearTimeout(letGoTimer);
    letDecoderGo();
    failEveryone();
  }

  return { frameCount: samples.length, readFrame, close };
}
