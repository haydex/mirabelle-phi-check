import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { ExamPeek, ExamPeekCard, ExamPicture } from "@/components/ExamPeek";
import { peekRowInfo, statusKind } from "@/lib/iecExplorerData";

import "./ReviewStrip.css";

// Pictures kept ready past each end of what shows.
const SPARE_PICTURES = 2;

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
    from: Math.max(0, first - SPARE_PICTURES),
    to: Math.min(total, last + SPARE_PICTURES),
  };
}

/** Puts an exam in the middle of the strip, as far as the list allows. */
function centreOn(scroller, index, total, { slide }) {
  const { clientWidth, scrollWidth, scrollLeft } = scroller;
  if (!clientWidth) return;
  const left = ((index + 0.5) / total) * scrollWidth - clientWidth / 2;
  const isNear = Math.abs(left - scrollLeft) <= clientWidth * LONGEST_SLIDE;
  const behavior = slide && isNear && !prefersStill() ? "smooth" : "instant";
  scroller.scrollTo({ left, behavior });
}

/**
 * A mouse wheel moves the strip sideways. At either end it is left alone, so
 * the panel scrolls on. React's wheel listener is passive and can't do this.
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
 * Every exam of the open review as a strip of small pictures, in list order,
 * each with its place in the list and its number on it.
 * It scrolls sideways and follows the open exam, which is marked; a click
 * opens an exam, and pointing at one shows its card. Only the pictures in
 * view, and a few beside them, are drawn or asked for, so a list of a
 * thousand costs no more than a short one. Key it by review.
 *
 * Only the open exam is a Tab stop: the keyboard has the list's slider and
 * the Next and Previous keys.
 *
 * @param {object} props
 * @param {string} props.kind the list's kind (lib/iecExplorerData)
 * @param {string[]} props.ids the review's exams, in list order
 * @param {string | null} props.current the open exam
 * @param {(id: string) => void} props.onOpen
 */
export default function ReviewStrip({ kind, ids, current, onOpen }) {
  const total = ids.length;
  const at = ids.indexOf(current);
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
      centreOn(scrollerRef.current, at, total, {
        slide: hasPlacedRef.current,
      });
      hasPlacedRef.current = true;
    }
    measure();
  }, [at, total, measure]);

  // A wider panel, one shown again, or larger pictures (Appearance >
  // Navigation pictures) keep the open exam in the middle.
  useEffect(() => {
    const scroller = scrollerRef.current;
    const sizeNow = () => `${scroller.clientWidth} ${scroller.clientHeight}`;
    let size = sizeNow();
    const sizes = new ResizeObserver(() => {
      if (sizeNow() === size) return;
      size = sizeNow();
      if (at >= 0) centreOn(scroller, at, total, { slide: false });
      measure();
    });
    sizes.observe(scroller);
    return () => sizes.disconnect();
  }, [at, total, measure]);

  const onScroll = () => {
    measure();
    // What was under the pointer has moved from under it.
    setPeek(null);
  };

  const shown = ids.slice(range.from, range.to);
  const peekedId = peek ? ids[peek.index] : undefined;
  return (
    <div
      ref={scrollerRef}
      className="review-strip no-scrollbars"
      role="group"
      aria-label="Exams in this review"
      onScroll={onScroll}
    >
      <div className="review-strip__all" style={{ "--total": total }}>
        {shown.map((id, offset) => {
          const index = range.from + offset;
          const isCurrent = index === at;
          return (
            <button
              key={id}
              type="button"
              className="review-strip__exam"
              style={{ "--index": index }}
              aria-label={`Exam ${id}, ${index + 1} of ${total}`}
              data-tip="" // Its card says it.
              aria-current={isCurrent || undefined}
              tabIndex={isCurrent ? 0 : -1}
              onClick={() => !isCurrent && onOpen(id)}
              onPointerEnter={(event) =>
                event.pointerType !== "touch" &&
                setPeek({ index, anchor: event.currentTarget })
              }
              onPointerLeave={() => setPeek(null)}
            >
              <ExamPicture kind={kind} id={id} />
              <span className="review-strip__order">
                {(index + 1).toLocaleString()}
              </span>
              {/* A tile's class, so Safe Screenshot hides it. */}
              <span className="review-strip__id iec-tile__id">{id}</span>
            </button>
          );
        })}
      </div>
      {peekedId !== undefined && (
        <ExamPeek anchor={peek.anchor}>
          <ExamPeekCard
            kind={kind}
            id={peekedId}
            place={peek.index + 1}
            total={total}
            status={statusKind(kind, peekRowInfo(kind, peekedId)?.status)}
          />
        </ExamPeek>
      )}
    </div>
  );
}
