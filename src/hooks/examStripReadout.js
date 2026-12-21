/**
 * What the strips of exams did lately, to paste when one doesn't glide: each
 * move (what set it off, where from and to, whether it glided and if not
 * why), how long the page stood still while a glide ran, strips made and
 * taken away, and errors nobody caught. Numbers and code names only.
 *
 * On the dev server only. Ctrl+Shift+L copies it, with the page as it is:
 * the console beside the page makes it narrower than 1100px, where the title
 * bar has no strip to report on. `copy(mirabelleStripReadout())` does the
 * same from a console in a window of its own.
 */
import { notify } from "@/lib/notify";

const KEPT = 60;
const entries = [];

const now = () => Math.round(performance.now());

/** Adds one line to the readout; returns it, for facts that come later. */
export function noteStrip(what, facts = {}) {
  const entry = { t: now(), what, ...facts };
  entries.push(entry);
  if (entries.length > KEPT) entries.shift();
  return entry;
}

/**
 * Counts the page's frames while a glide runs: a long gap is the page busy
 * (an exam opening), when only the browser's own animation keeps moving.
 */
export function watchGlideFrames(entry, animation) {
  let last = performance.now();
  entry.frames = 0;
  entry.longestGapMs = 0;
  const onFrame = (time) => {
    entry.frames += 1;
    entry.longestGapMs = Math.max(entry.longestGapMs, Math.round(time - last));
    last = time;
    if (animation.playState === "running" || animation.pending) {
      requestAnimationFrame(onFrame);
    } else {
      entry.ended = `${animation.playState} after ${now() - entry.t} ms`;
    }
  };
  requestAnimationFrame(onFrame);
}

function noteError(kind, error) {
  const stack = typeof error?.stack === "string" ? error.stack : "";
  noteStrip(kind, {
    message: String(error?.message ?? error).slice(0, 200),
    stack: stack.split("\n").slice(0, 6).join(" | ").slice(0, 900),
  });
}

// webpack writes the build's mode in here: a built app has no console command.
// eslint-disable-next-line no-undef
const isDevServer = process.env.NODE_ENV === "development";

/** Each strip on the page now: where it is, and whether it shows. */
function stripsNow() {
  return [...document.querySelectorAll(".navigation-trail, .review-strip")].map(
    (scroller) => ({
      strip: scroller.classList[0],
      inTitleBar: Boolean(scroller.closest(".in-header")),
      width: scroller.clientWidth,
      scrollLeft: Math.round(scroller.scrollLeft),
      exams: scroller.querySelectorAll("button").length,
      hasOpenExam: Boolean(scroller.querySelector("[aria-current]")),
      gliding: scroller.firstElementChild?.getAnimations().length ?? 0,
    }),
  );
}

function readout() {
  return JSON.stringify(
    {
      version: 2,
      at: now(),
      motionScale: getComputedStyle(document.documentElement).getPropertyValue(
        "--motion-scale",
      ),
      pageWidth: window.innerWidth,
      focusMode: document.documentElement.getAttribute("data-focus-mode"),
      strips: stripsNow(),
      entries,
    },
    null,
    1,
  );
}

function copyOnKeys(event) {
  if (!(event.ctrlKey && event.shiftKey && event.code === "KeyL")) return;
  event.preventDefault();
  navigator.clipboard.writeText(readout()).then(
    () => notify.success("Strip readout copied. Paste it to Claude."),
    (error) => notify.error(error, "Couldn't copy the strip readout."),
  );
}

if (isDevServer && typeof window !== "undefined") {
  window.addEventListener("keydown", copyOnKeys, true);
  window.addEventListener("error", (event) =>
    noteError("error", event.error ?? event.message),
  );
  window.addEventListener("unhandledrejection", (event) =>
    noteError("rejection", event.reason),
  );
  window.mirabelleStripReadout = readout;
}
