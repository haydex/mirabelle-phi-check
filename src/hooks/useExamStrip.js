import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { noteStrip, watchGlideFrames } from "./examStripReadout";

// Exams kept ready past each end of what shows.
const SPARE_EXAMS = 2;

// A move of up to this many strip widths glides all the way. A longer one
// (Next, with the strip in the explorer's order, can be anywhere) would fly
// past hundreds of exams: it jumps most of the way and glides in over the
// last strip width, so every move ends as a glide.
const LONGEST_SLIDE = 3;

// The glide: motion.css's --motion-enter and --motion-ease-out.
const GLIDE_MS = 360;
const GLIDE_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";

// What the curator does to scroll the strip by hand.
const HAND_SCROLLS = ["wheel", "pointerdown", "touchstart", "keydown"];

// Longest wait, after a click in the strip, before the exam opens anyway.
const OPEN_AFTER_MS = 120;

/** motion.css's --motion-scale: 0 when the Reduced setting is on. */
function motionScale() {
  const value = parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue(
      "--motion-scale",
    ),
  );
  return Number.isFinite(value) ? value : 1;
}

/** The first and last exam to draw, of all in the strip, seen from `left`. */
function shownRange(scroller, total, left) {
  const { clientWidth } = scroller;
  // The row's own width: a glide's transform makes the scroll width longer.
  const rowWidth = scroller.firstElementChild?.offsetWidth;
  if (!clientWidth || !rowWidth) return { from: 0, to: 0 };
  const pitch = rowWidth / total;
  const first = Math.floor(left / pitch);
  const last = Math.ceil((left + clientWidth) / pitch);
  return {
    from: Math.max(0, first - SPARE_EXAMS),
    to: Math.min(total, last + SPARE_EXAMS),
  };
}

/** The places to draw, in list order: those in range, and the open exam. */
function shownPlaces({ from, to }, at, total) {
  const places = [];
  for (let place = from; place < Math.min(to, total); place += 1) {
    places.push(place);
  }
  if (at < 0 || places.includes(at)) return places;
  return at < from ? [at, ...places] : [...places, at];
}

/** Where the strip scrolls to put the open exam in its middle. */
function centreOfOpenExam(scroller) {
  const exam = scroller.querySelector("[aria-current]");
  if (!exam || !scroller.clientWidth) return null;
  return exam.offsetLeft + (exam.offsetWidth - scroller.clientWidth) / 2;
}

/**
 * Where the strip scrolls to put `button`'s exam in its middle once it is
 * open. The open exam's tile is wider than the rest (by the room its label
 * takes), and those after it sit that much further along.
 */
function centreOnceOpen(scroller, button) {
  const open = scroller.querySelector("[aria-current]");
  const labelRoom = open
    ? Math.max(0, open.offsetWidth - button.offsetWidth)
    : 0;
  const isAfterOpen = open && button.offsetLeft > open.offsetLeft;
  const start = button.offsetLeft - (isAfterOpen ? labelRoom : 0);
  return start + (button.offsetWidth + labelRoom - scroller.clientWidth) / 2;
}

/**
 * How far back along the row the newly opened exam moved when it opened. The open
 * exam's tile is wider (its label room), so opening one further on pulls it
 * and those after it back by that room; one before the last stays put. Without
 * this, the arrow keys and Next showed a jump back, then a short glide.
 */
function shiftOfNewOpenExam(scroller, at, lastAt, knownRoom = 0) {
  if (lastAt < 0 || at <= lastAt) return 0;
  return labelRoomOf(scroller) ?? knownRoom;
}

/** How much wider the open exam's tile is; null while it can't be measured. */
function labelRoomOf(scroller) {
  const open = scroller.querySelector("[aria-current]");
  const other = scroller.querySelector("button:not([aria-current])");
  if (!open || !other) return null;
  return Math.max(0, open.offsetWidth - other.offsetWidth);
}

/** True when the open exam is wholly in view, or there is none to show. */
function openExamInView(scroller) {
  const exam = scroller.querySelector("[aria-current]");
  const { clientWidth, scrollLeft } = scroller;
  if (!exam || !clientWidth) return true;
  const start = exam.offsetLeft;
  const end = start + exam.offsetWidth;
  return start >= scrollLeft - 1 && end <= scrollLeft + clientWidth + 1;
}

/** How far a glide under way has the row drawn from where it scrolled to. */
function glideOffset(row) {
  const { transform } = getComputedStyle(row);
  return transform === "none" ? 0 : new DOMMatrixReadOnly(transform).m41;
}

/**
 * Moves the strip to another place: it scrolls there at once, and the row of
 * exams starts drawn where it was and glides the rest of the way. The glide
 * is a transform animation, which the browser runs apart from the page's
 * script, so it keeps moving while the page is busy opening an exam; a
 * smooth scroll stood still then, and the curator saw nothing happen.
 *
 * Returns the strip's ref to the glide under way, the left edge it set out
 * from (the exams there stay drawn until it ends), and `glideTo`.
 */
function useGlide(scrollerRef, onGlideEnd) {
  const glideRef = useRef(null); // { animation, from }

  const stopGlide = useCallback(() => {
    const glide = glideRef.current;
    glideRef.current = null;
    glide?.animation.cancel();
  }, []);

  const glideTo = useCallback(
    (left, { slide, shifted = 0, why = "" }) => {
      const scroller = scrollerRef.current;
      const row = scroller.firstElementChild;
      const offset = glideRef.current ? glideOffset(row) : 0;
      // `shifted`: how far the exams just moved along the row without a
      // scroll (see shiftOfNewOpenExam). The glide starts where they were seen.
      const seenFrom = scroller.scrollLeft - offset - shifted;
      stopGlide();
      scroller.scrollTo({ left, behavior: "instant" });
      const wholeWay = scroller.scrollLeft - seenFrom;
      const isFar = Math.abs(wholeWay) > scroller.clientWidth * LONGEST_SLIDE;
      const distance = isFar
        ? Math.sign(wholeWay) * scroller.clientWidth
        : wholeWay;
      const glideFrom = scroller.scrollLeft - distance;
      const scale = motionScale();
      const isGliding = slide && scale > 0 && Math.abs(distance) >= 1;
      const note = noteStrip("move", {
        strip: stripKey(scroller),
        why,
        from: Math.round(seenFrom),
        to: Math.round(scroller.scrollLeft),
        shifted: Math.round(shifted),
        width: scroller.clientWidth,
        slide,
        scale,
        glided: isGliding,
        glidedPx: isGliding ? Math.round(distance) : 0,
      });
      if (!isGliding) return;
      const animation = row.animate(
        [{ transform: `translateX(${distance}px)` }, { transform: "none" }],
        { duration: GLIDE_MS * scale, easing: GLIDE_EASE },
      );
      const glide = { animation, from: glideFrom };
      glideRef.current = glide;
      watchGlideFrames(note, animation);
      animation.onfinish = () => {
        if (glideRef.current !== glide) return;
        glideRef.current = null;
        onGlideEnd();
      };
    },
    [scrollerRef, stopGlide, onGlideEnd],
  );

  return { glideRef, glideTo };
}

// Where each kind of strip was when it last went away (see useFollowOpenExam).
const handovers = new Map(); // key → { at, rowWidth, left, time }
// A strip made later than this after the last one went away starts afresh.
const HANDOVER_MS = 3000;

/** Which strip this is: the title bar's numbers, Navigation's, the pictures. */
function stripKey(scroller) {
  const where = scroller.closest(".in-header") ? "bar" : "panel";
  return `${scroller.classList[0]}@${where}`;
}

/** The place the last strip of this kind left, if it is fresh and the same list. */
function takeHandover(key, scroller) {
  const handed = handovers.get(key);
  handovers.delete(key);
  if (!handed || handed.at < 0) return null;
  if (performance.now() - handed.time > HANDOVER_MS) return null;
  if (handed.rowWidth !== scroller.firstElementChild?.offsetWidth) return null;
  return handed;
}

/**
 * Keeps the open exam in view. It glides to the middle when another exam
 * opens, and is put back after any draw or resize that left it out of view:
 * a strip laid out late (a page swap builds it anew), a list put in another
 * order, a scroll position the browser dropped. Once the curator scrolls the
 * strip by hand it stays where they put it, until another exam opens.
 */
function useFollowOpenExam({ scrollerRef, at, measure, glideRef, glideTo }) {
  const isFollowingRef = useRef(true);
  const hasPlacedRef = useRef(false);

  const lastAtRef = useRef(at);
  const handedRoomRef = useRef(0);

  // Each exam page builds its own strip, so Next onto an exam at the other
  // step (Mask ↔ Review) swaps strips. The new one starts where the old one
  // was seen and glides on from there, as one strip would.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const key = stripKey(scroller);
    const handed = takeHandover(key, scroller);
    noteStrip("strip made", { strip: key, at: lastAtRef.current, handed });
    if (handed) {
      scroller.scrollTo({ left: handed.left, behavior: "instant" });
      hasPlacedRef.current = true;
      lastAtRef.current = handed.at;
      // A new strip has drawn only its open exam: nothing to measure by yet.
      handedRoomRef.current = handed.labelRoom;
    }
    return () => {
      const row = scroller.firstElementChild;
      // The glide under way as the strip goes, on purpose: not a DOM ref.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      const offset = glideRef.current && row ? glideOffset(row) : 0;
      noteStrip("strip gone", { strip: key, at: lastAtRef.current });
      handovers.set(key, {
        at: lastAtRef.current,
        rowWidth: row?.offsetWidth,
        labelRoom: labelRoomOf(scroller) ?? 0,
        left: scroller.scrollLeft - offset,
        time: performance.now(),
      });
    };
    // Mount and unmount only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const place = useCallback(
    ({ slide, shifted = 0, why }) => {
      const scroller = scrollerRef.current;
      const left = centreOfOpenExam(scroller);
      const hadPlaced = hasPlacedRef.current;
      // Already there, or on its way (a click in the strip set it going).
      if (left !== null && Math.abs(left - scroller.scrollLeft) >= 1) {
        glideTo(left, {
          slide: slide && hasPlacedRef.current,
          shifted,
          why: `${why}${hadPlaced ? "" : ", first place"}`,
        });
      } else if (why !== "redraw") {
        noteStrip("no move", { strip: stripKey(scroller), why, left });
      }
      if (left !== null) hasPlacedRef.current = true;
      measure();
    },
    [scrollerRef, glideTo, measure],
  );

  // Another exam opened.
  useLayoutEffect(() => {
    isFollowingRef.current = true;
    const lastAt = lastAtRef.current;
    lastAtRef.current = at;
    if (at >= 0) {
      const shifted = shiftOfNewOpenExam(
        scrollerRef.current,
        at,
        lastAt,
        handedRoomRef.current,
      );
      place({ slide: true, shifted, why: `opened ${lastAt} to ${at}` });
    } else {
      measure();
    }
  }, [at, place, measure, scrollerRef]);

  // After every draw: put back an open exam that ended up out of view.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!isFollowingRef.current || openExamInView(scroller)) return;
    place({ slide: false, why: "redraw" });
  });

  // A strip made wider, shown again, or drawn larger keeps the open exam in
  // the middle. The first report counts too: the strip may only have got its
  // width after it was placed. A glide under way carries on to the new middle.
  useEffect(() => {
    const scroller = scrollerRef.current;
    const sizes = new ResizeObserver(() => {
      if (isFollowingRef.current) {
        place({ slide: glideRef.current !== null, why: "resize" });
      } else measure();
    });
    sizes.observe(scroller);
    return () => sizes.disconnect();
  }, [scrollerRef, glideRef, place, measure]);

  // A hand on the strip: it stops following the open exam.
  useEffect(() => {
    const scroller = scrollerRef.current;
    const letGo = () => {
      isFollowingRef.current = false;
    };
    HAND_SCROLLS.forEach((name) =>
      scroller.addEventListener(name, letGo, { passive: true }),
    );
    return () =>
      HAND_SCROLLS.forEach((name) => scroller.removeEventListener(name, letGo));
  }, [scrollerRef]);
}

/**
 * A mouse wheel moves the strip sideways. At either end it is left alone, so
 * what the strip is in scrolls on. React's wheel listener is passive and can't
 * do this.
 */
function useSidewaysWheel(scrollerRef) {
  useEffect(() => {
    const scroller = scrollerRef.current;
    const onWheel = (event) => {
      if (event.ctrlKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) {
        return;
      }
      const before = scroller.scrollLeft;
      scroller.scrollLeft += event.deltaY;
      if (scroller.scrollLeft !== before) event.preventDefault();
    };
    scroller.addEventListener("wheel", onWheel, { passive: false });
    return () => scroller.removeEventListener("wheel", onWheel);
  }, [scrollerRef]);
}

/**
 * Runs `open` once the frame after now is on screen, so what changed before
 * it shows before the page gets busy opening an exam. A hidden tab draws no
 * frames, so it runs after a short wait at the latest.
 */
function afterNextFrame(open) {
  let hasRun = false;
  const runOnce = () => {
    if (hasRun) return;
    hasRun = true;
    open();
  };
  requestAnimationFrame(() => setTimeout(runOnce, 0));
  setTimeout(runOnce, OPEN_AFTER_MS);
}

/**
 * A strip of a review's exams that scrolls sideways and follows the open one:
 * the pictures in Navigation (ReviewStrip) and the numbers in the title bar
 * (ExamTrail). Only the exams in view, a few beside them and the open one are
 * drawn, so a list of a thousand costs no more than a short one.
 *
 * The strip's stylesheet places each exam by its place in the list, in an
 * element as wide as the whole list. The open exam is marked `aria-current`.
 *
 * @param {object} options
 * @param {number} options.total how many exams the review has
 * @param {number} options.at the open exam's place, from 0, or -1
 * @returns the scrolling element's ref and scroll handler, the places to draw,
 *   the exam pointed at as `{ index, anchor }` or null, the handlers that say
 *   so, for the exam at a place, and `openFromStrip(button, open)`: for a
 *   click on an exam, it glides that exam to the middle at once, then calls
 *   `open`
 */
export default function useExamStrip({ total, at }) {
  const scrollerRef = useRef(null);
  const [range, setRange] = useState({ from: 0, to: 0 });
  const [peek, setPeek] = useState(null); // { index, anchor }
  useSidewaysWheel(scrollerRef);

  // While the row glides, the exams where it set out from stay drawn.
  const glideFromRef = useRef(null);
  const measure = useCallback(() => {
    const scroller = scrollerRef.current;
    const here = shownRange(scroller, total, scroller.scrollLeft);
    const from = glideFromRef.current;
    const there = from === null ? here : shownRange(scroller, total, from);
    const next = {
      from: Math.min(here.from, there.from),
      to: Math.max(here.to, there.to),
    };
    setRange((last) =>
      last.from === next.from && last.to === next.to ? last : next,
    );
  }, [total]);

  const onGlideEnd = useCallback(() => {
    glideFromRef.current = null;
    measure();
  }, [measure]);
  const { glideRef, glideTo: glide } = useGlide(scrollerRef, onGlideEnd);
  const glideTo = useCallback(
    (left, options) => {
      glide(left, options);
      glideFromRef.current = glideRef.current?.from ?? null;
    },
    [glide, glideRef],
  );

  useFollowOpenExam({ scrollerRef, at, measure, glideRef, glideTo });

  const openFromStrip = (button, open) => {
    glideTo(centreOnceOpen(scrollerRef.current, button), {
      slide: true,
      why: "click",
    });
    measure();
    afterNextFrame(open);
  };

  const onScroll = () => {
    measure();
    // What was under the pointer has moved from under it.
    setPeek(null);
  };
  const peekHandlers = (index) => ({
    onPointerEnter: (event) =>
      event.pointerType !== "touch" &&
      setPeek({ index, anchor: event.currentTarget }),
    onPointerLeave: () => setPeek(null),
  });

  return {
    scrollerRef,
    onScroll,
    places: shownPlaces(range, at, total),
    peek,
    peekHandlers,
    openFromStrip,
  };
}
