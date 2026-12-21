import React from "react";

import { ExamPicture, ListedExamPeek } from "@/components/ExamPeek";
import { ListedFavoriteStar } from "@/features/explorer/FavoriteStar";
import useExamStrip from "@/hooks/useExamStrip";

import "./ReviewStrip.css";

/**
 * Every exam of the open review as a strip of small pictures, in list order,
 * each with its place in the list and its number on it.
 * It scrolls sideways and follows the open exam, which is marked; a click
 * opens an exam, and pointing at one shows its card and its star, which makes
 * it a favorite (a favorite's star stays in sight). Only the pictures in
 * view, and a few beside them, are drawn or asked for (hooks/useExamStrip).
 * Key it by review.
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
  const { scrollerRef, onScroll, places, peek, peekHandlers } = useExamStrip({
    total,
    at,
  });
  return (
    <div
      ref={scrollerRef}
      className="review-strip no-scrollbars"
      role="group"
      aria-label="Exams in this review"
      onScroll={onScroll}
    >
      <div className="review-strip__all" style={{ "--total": total }}>
        {places.map((index) => {
          const id = ids[index];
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
              {...peekHandlers(index)}
            >
              <ExamPicture kind={kind} id={id} />
              <span className="review-strip__order">
                {(index + 1).toLocaleString()}
              </span>
              {/* A tile's class, so Safe Screenshot hides it. */}
              <span className="review-strip__id iec-tile__id">{id}</span>
              <ListedFavoriteStar kind={kind} id={id} />
            </button>
          );
        })}
      </div>
      {peek && <ListedExamPeek kind={kind} ids={ids} {...peek} />}
    </div>
  );
}
