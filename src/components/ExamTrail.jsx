import React from "react";

import { ListedExamPeek } from "@/components/ExamPeek";
import useExamStrip from "@/hooks/useExamStrip";

/**
 * The title bar's strip of exams, while Navigation's buttons are there (Full
 * screen, or both bars hidden): the number of every exam in the review, in
 * list order. It is the side panel's strip of pictures (ReviewStrip) in
 * numbers: it scrolls sideways and follows the open exam, which is marked; a
 * click opens an exam, and pointing at one shows its picture on a card.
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
 */
export default function ExamTrail({ kind, ids, current, idLabel, onOpen }) {
  const total = ids.length;
  const at = ids.indexOf(current);
  const { scrollerRef, onScroll, places, peek, peekHandlers } = useExamStrip({
    total,
    at,
  });
  // Every number gets the room the longest needs, so each one's place in the
  // strip is known without drawing the rest.
  const size = {
    "--total": total,
    "--digits": Math.max(...ids.map((id) => id.length)),
    "--label": idLabel.length,
  };
  return (
    <>
      <div
        ref={scrollerRef}
        className="navigation-id navigation-trail no-scrollbars"
        style={size}
        role="group"
        aria-label="Exams in this review"
        onScroll={onScroll}
      >
        <div className="navigation-trail__all">
          {places.map((index) => {
            const id = ids[index];
            const isCurrent = index === at;
            return (
              <button
                key={id}
                type="button"
                className={index > at ? "is-after-open" : undefined}
                style={{ "--index": index }}
                aria-label={`${idLabel} ${id}, ${index + 1} of ${total}`}
                data-tip="" // Its card says it.
                aria-current={isCurrent || undefined}
                tabIndex={isCurrent ? 0 : -1}
                onClick={() => !isCurrent && onOpen(id)}
                {...peekHandlers(index)}
              >
                <span>{isCurrent ? `${idLabel} ${id}` : id}</span>
              </button>
            );
          })}
        </div>
      </div>
      {peek && <ListedExamPeek kind={kind} ids={ids} {...peek} />}
    </>
  );
}
