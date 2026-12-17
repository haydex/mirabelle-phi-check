import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

// Exams kept ready past each end of what shows.
const SPARE_EXAMS = 2;

// A move of up to this many strip widths slides; a longer one jumps, rather
// than fly past hundreds of exams.
const LONGEST_SLIDE = 3;

function prefersStill() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** The first and last exam to draw, of all in the strip. */
function shownRange(scroller, total) {
  const { scrollLeft, clientWidth, scrollWidth } = scroller;
  if (!clientWidth || !scrollWidth) return { from: 0, to: 0 };
  const pitch = scrollWidth / total;
  const first = Math.floor(scrollLeft / pitch);
  const last = Math.ceil((scrollLeft + clientWidth) / pitch);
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

/** Puts the open exam in the middle of the strip, as far as the list allows. */
function centreOpenExam(scroller, { slide }) {
  const exam = scroller.querySelector("[aria-current]");
  const { clientWidth, scrollLeft } = scroller;
  if (!exam || !clientWidth) return;
  const left = exam.offsetLeft + (exam.offsetWidth - clientWidth) / 2;
  const isNear = Math.abs(left - scrollLeft) <= clientWidth * LONGEST_SLIDE;
  const behavior = slide && isNear && !prefersStill() ? "smooth" : "instant";
  scroller.scrollTo({ left, behavior });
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
 *   the exam pointed at as `{ index, anchor }` or null, and the handlers that
 *   say so, for the exam at a place
 */
export default function useExamStrip({ total, at }) {
  const scrollerRef = useRef(null);
  const [range, setRange] = useState({ from: 0, to: 0 });
  const [peek, setPeek] = useState(null); // { index, anchor }
  useSidewaysWheel(scrollerRef);

  const measure = useCallback(() => {
    const next = shownRange(scrollerRef.current, total);
    setRange((last) =>
      last.from === next.from && last.to === next.to ? last : next,
    );
  }, [total]);

  // The open exam is in the middle from the start, then slides there.
  const hasPlacedRef = useRef(false);
  useLayoutEffect(() => {
    if (at >= 0) {
      centreOpenExam(scrollerRef.current, { slide: hasPlacedRef.current });
      hasPlacedRef.current = true;
    }
    measure();
  }, [at, total, measure]);

  // A strip made wider, shown again, or drawn larger keeps the open exam in
  // the middle.
  useEffect(() => {
    const scroller = scrollerRef.current;
    const sizeNow = () => `${scroller.clientWidth} ${scroller.clientHeight}`;
    let size = sizeNow();
    const sizes = new ResizeObserver(() => {
      if (sizeNow() === size) return;
      size = sizeNow();
      centreOpenExam(scroller, { slide: false });
      measure();
    });
    sizes.observe(scroller);
    return () => sizes.disconnect();
  }, [measure]);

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
  };
}
