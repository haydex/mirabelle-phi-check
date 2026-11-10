/**
 * Takes one picture of this browser tab through the browser's screen capture, so
 * the file holds exactly the pixels on screen: nothing re-renders the page, and
 * whatever the safe screenshot's masks hide can't come back.
 */

import { Enums } from "@cornerstonejs/core";

// The browser's "sharing this tab" bar resizes the page, and panes redraw after
// that. A black-out is only in the right place once they've stopped.
const QUIET_MS = 600;
const MAX_SETTLE_MS = 6000;
const MAX_START_MS = 5000;
const MAX_FRESH_FRAME_MS = 3000;

/** The browser can't capture a single tab, or the person picked something else. */
export class NotThisTabError extends Error {
  constructor() {
    super("The capture isn't of this tab");
    this.name = "NotThisTabError";
  }
}

/** The page kept redrawing, so a black-out might not line up with its image. */
export class PageWontSettleError extends Error {
  constructor() {
    super("The page didn't stop redrawing");
    this.name = "PageWontSettleError";
  }
}

// In device pixels, rounded up to even. Video frames have even sizes, and asking for
// an odd one has the whole picture rescaled by a pixel or two, which softens text.
const evenDevicePixels = (cssPixels) =>
  Math.ceil((cssPixels * devicePixelRatio) / 2) * 2;

// Asks for this tab only. A browser that ignores these options offers windows
// and screens as well, which the check on the result turns down. Left to itself,
// Chrome can scale the picture down to a small default, hence the size.
function requestThisTab() {
  if (!navigator.mediaDevices?.getDisplayMedia) {
    return Promise.reject(new NotThisTabError());
  }
  return navigator.mediaDevices.getDisplayMedia({
    video: {
      displaySurface: "browser",
      cursor: "never",
      width: { ideal: evenDevicePixels(window.innerWidth) },
      height: { ideal: evenDevicePixels(window.innerHeight) },
    },
    audio: false,
    preferCurrentTab: true,
    selfBrowserSurface: "include",
    surfaceSwitching: "exclude",
    monitorTypeSurfaces: "exclude",
  });
}

function waitForPageToSettle() {
  return new Promise((resolve, reject) => {
    let quietTimer = null;
    const stopListening = () => {
      clearTimeout(quietTimer);
      clearTimeout(giveUpTimer);
      window.removeEventListener("resize", restartQuietTimer);
      document.removeEventListener(
        Enums.Events.IMAGE_RENDERED,
        restartQuietTimer,
        true,
      );
    };
    const giveUpTimer = setTimeout(() => {
      stopListening();
      reject(new PageWontSettleError());
    }, MAX_SETTLE_MS);
    function restartQuietTimer() {
      clearTimeout(quietTimer);
      quietTimer = setTimeout(() => {
        stopListening();
        resolve();
      }, QUIET_MS);
    }
    window.addEventListener("resize", restartQuietTimer);
    document.addEventListener(
      Enums.Events.IMAGE_RENDERED,
      restartQuietTimer,
      true,
    );
    restartQuietTimer();
  });
}

async function startVideo(stream) {
  const video = document.createElement("video");
  video.muted = true;
  video.srcObject = stream;
  let startTimer;
  const noFrames = new Promise((_, reject) => {
    startTimer = setTimeout(
      () => reject(new Error("The capture didn't start")),
      MAX_START_MS,
    );
  });
  try {
    await Promise.race([video.play(), noFrames]);
  } finally {
    clearTimeout(startTimer);
  }
  return video;
}

// A tab that isn't changing sends no frames, and frames on their way can be from
// before the last change, so waiting a while proves nothing about what's in one. So
// this makes the tab send a new one, by changing something too small and faint to
// see, and takes the first captured after that.
function waitForFrameOfThePageNow(video) {
  return new Promise((resolve, reject) => {
    const nudge = document.createElement("div");
    nudge.style.cssText = `position: fixed; top: 0; left: 0; z-index: 2147483647; width: 1px; height: 1px; pointer-events: none; opacity: 0.01; background: #000;`;
    document.body.appendChild(nudge);
    const finish = (settle, value) => {
      clearTimeout(giveUpTimer);
      nudge.remove();
      settle(value);
    };
    const giveUpTimer = setTimeout(
      () => finish(reject, new PageWontSettleError()),
      MAX_FRESH_FRAME_MS,
    );
    let askedAt = Infinity;
    const onFrame = (_, { captureTime }) => {
      if (captureTime === undefined || captureTime >= askedAt) {
        finish(resolve);
      } else {
        video.requestVideoFrameCallback(onFrame);
      }
    };
    video.requestVideoFrameCallback(onFrame);
    // Once the element's been painted, so that changing it is a change.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        askedAt = performance.now();
        nudge.style.opacity = "0.02";
      }),
    );
  });
}

/** @returns {Promise<Blob>} the canvas as a PNG, which holds no metadata */
export function canvasToPng(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) =>
        blob ? resolve(blob) : reject(new Error("The canvas was empty")),
      "image/png",
    );
  });
}

function frameToPng(video) {
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext("2d").drawImage(video, 0, 0);
  return canvasToPng(canvas);
}

/**
 * Must be called straight from a click: the browser only asks with one in progress.
 *
 * @param {object} options
 * @param {() => void} options.onGranted the capture is about to start, so anything
 *   that shouldn't be in the picture has to go now
 * @param {AbortSignal} options.signal abort it if the masks come off while the
 *   browser's still asking, so a late yes doesn't capture an unmasked page
 * @returns {Promise<Blob>} a PNG of this tab
 * @throws {NotThisTabError | PageWontSettleError | DOMException} a `NotAllowedError`
 *   DOMException means the person said no, and an `AbortError` that it was aborted
 */
export async function captureThisTab({ onGranted, signal }) {
  const stream = await requestThisTab();
  try {
    signal.throwIfAborted();
    const [track] = stream.getVideoTracks();
    if (track.getSettings().displaySurface !== "browser") {
      throw new NotThisTabError();
    }
    onGranted();
    const video = await startVideo(stream);
    await waitForPageToSettle();
    await waitForFrameOfThePageNow(video);
    return await frameToPng(video);
  } finally {
    stream.getTracks().forEach((track) => track.stop());
  }
}
