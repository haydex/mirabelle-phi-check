import React, { useEffect, useLayoutEffect } from "react";

import { ListedExamPeek } from "@/components/ExamPeek";
import MaterialIcon from "@/components/MaterialIcon";
import useExamFacts, { useExamSizeUpdates } from "@/hooks/useExamFacts";
import useExamStrip from "@/hooks/useExamStrip";
import { STEP_ICONS } from "@/lib/stepIcons";

const STEP_NAMES = Object.freeze({ mask: "Mask", review: "Review" });

/**
 * Tells the exam slider under the strip which part of the list the strip
 * shows, as --view-from and --view-to (0 to 1) on the box around both, so it
 * draws that stretch of the bar lit (NavigationPanel.css). Written straight
 * to the style: it changes with every step of a scroll.
 */
function showViewOnSlider(scroller) {
  const box = scroller?.closest(".navigation-trail-box");
  const { scrollLeft, clientWidth, scrollWidth } = scroller ?? {};
  if (!box || !scrollWidth) return;
  const from = scrollLeft / scrollWidth;
  const to = Math.min(1, (scrollLeft + clientWidth) / scrollWidth);
  box.style.setProperty("--view-from", from.toFixed(4));
  box.style.setProperty("--view-to", to.toFixed(4));
}

/**
 * Keeps the slider's lit stretch on what the strip shows: after every draw
 * (the open exam moved to the middle), and when the strip changes size
 * without scrolling. Scrolling itself calls showViewOnSlider.
 */
function useViewOnSlider(scrollerRef) {
  useLayoutEffect(() => {
    showViewOnSlider(scrollerRef.current);
  });
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return undefined;
    const sizes = new ResizeObserver(() => showViewOnSlider(scroller));
    sizes.observe(scroller);
    return () => sizes.disconnect();
  }, [scrollerRef]);
}

/**
 * One exam in the strip. On top: its place in the list, the step it opens on
 * and its number. Under them: its type as an icon (volume, stack…), its
 * modality, its number of images and its size, dashes until known.
 */
function TrailExam({
  kind,
  id,
  index,
  total,
  at,
  idLabel,
  step,
  onOpen,
  peek,
}) {
  const { type, modality, count, images, size } = useExamFacts(kind, id);
  const isCurrent = index === at;
  const opensOn = step ? `, opens on ${STEP_NAMES[step]}` : "";
  const facts = [modality, type?.label, images, size]
    .filter(Boolean)
    .join(", ");
  return (
    <button
      type="button"
      className={index > at ? "is-after-open" : undefined}
      style={{ "--index": index }}
      data-step={step ?? undefined}
      aria-label={`${idLabel} ${id}, ${index + 1} of ${total}${opensOn}${
        facts ? `. ${facts}` : ""
      }`}
      data-tip="" // Its card says it.
      aria-current={isCurrent || undefined}
      tabIndex={isCurrent ? 0 : -1}
      onClick={(event) => !isCurrent && onOpen(id, event.currentTarget)}
      {...peek}
    >
      <span className="navigation-trail__name">
        <span className="navigation-trail__order">
          {(index + 1).toLocaleString()}
        </span>
        {step && (
          <MaterialIcon
            icon={STEP_ICONS[step]}
            className="navigation-trail__step"
          />
        )}
        <span className="navigation-trail__id">
          {isCurrent ? `${idLabel} ${id}` : id}
        </span>
      </span>
      {/* Short, to fit under the number; the button's label has the words. */}
      <span className="navigation-trail__facts" aria-hidden="true">
        <span className="navigation-trail__fact">
          {type && (
            <MaterialIcon icon={type.icon} className="navigation-trail__icon" />
          )}
          <span className="navigation-trail__modality">{modality ?? "—"}</span>
        </span>
        <span className="navigation-trail__fact">
          {count?.toLocaleString() ?? "—"}
        </span>
        <span className="navigation-trail__fact">{size ?? "—"}</span>
      </span>
    </button>
  );
}

/**
 * The title bar's strip of exams, while Navigation's buttons are there (Full
 * screen, or both bars hidden): the number of every exam in the review, in
 * list order. It is the side panel's strip of pictures (ReviewStrip) in
 * numbers: it scrolls sideways and follows the open exam, which is marked; a
 * click opens an exam, and pointing at one shows its picture on a card. Under
 * each number are the exam's type, modality, number of images and size.
 * NavigationPanel puts the exam slider under the strip, which lights the
 * stretch of the list in view here as the strip scrolls.
 *
 * It keeps the id's class, so what hides the id (a short title bar, Safe
 * Screenshot) hides the strip too. NavigationPanel.css draws it.
 *
 * @param {object} props
 * @param {string} props.kind the list's kind (lib/iecExplorerData)
 * @param {string[]} props.ids the review's exams, in list order
 * @param {string} props.current the open exam
 * @param {string} props.idLabel "IEC" or "File"
 * @param {(id: string) => void} props.onOpen
 * @param {((id: string) => "mask" | "review") | null} [props.stepOf] on the
 *   mask pages, the step each exam opens on, marked before its number in the
 *   step's colour (MaskReviewSwitch.css)
 */
export default function ExamTrail({
  kind,
  ids,
  current,
  idLabel,
  onOpen,
  stepOf = null,
}) {
  const total = ids.length;
  const at = ids.indexOf(current);
  const { scrollerRef, onScroll, places, peek, peekHandlers, openFromStrip } =
    useExamStrip({ total, at });
  // The exam clicked glides to the middle at once; it opens a frame later.
  const openClicked = (id, button) => openFromStrip(button, () => onOpen(id));
  useExamSizeUpdates();
  useViewOnSlider(scrollerRef);
  // Every number gets the room the longest needs, so each one's place in the
  // strip is known without drawing the rest.
  const size = {
    "--total": total,
    "--digits": Math.max(...ids.map((id) => id.length)),
    "--label": idLabel.length,
    "--mark": stepOf ? 1 : 0,
  };
  return (
    <>
      <div
        ref={scrollerRef}
        className="navigation-id navigation-trail no-scrollbars"
        style={size}
        role="group"
        aria-label="Exams in this review"
        onScroll={(event) => {
          onScroll(event);
          showViewOnSlider(event.currentTarget);
        }}
      >
        <div className="navigation-trail__all">
          {places.map((index) => (
            <TrailExam
              key={ids[index]}
              kind={kind}
              id={ids[index]}
              index={index}
              total={total}
              at={at}
              idLabel={idLabel}
              step={stepOf?.(ids[index]) ?? null}
              onOpen={openClicked}
              peek={peekHandlers(index)}
            />
          ))}
        </div>
      </div>
      {peek && <ListedExamPeek kind={kind} ids={ids} {...peek} />}
    </>
  );
}
