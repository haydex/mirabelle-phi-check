import React, { useLayoutEffect, useRef } from "react";

import MaterialIcon from "@/components/MaterialIcon";
import { FavoriteMark } from "@/features/explorer/FavoriteStar";
import { shortcutKeys } from "@/features/shortcuts/shortcuts";
import useExamFacts from "@/hooks/useExamFacts";
import useExamThumbnail from "@/hooks/useExamThumbnail";
import { peekRowInfo, statusKind } from "@/lib/iecExplorerData";
import { anchorOf, placePopover } from "@/lib/placePopover";

import "./ExamPeek.css";

const STATUS_WORDS = {
  done: "Done",
  skipped: "Skipped",
  pending: "Pending",
};

/**
 * An exam's thumbnail on black, or an icon until (or unless) it is drawn.
 * `atOnce` is for the exam on screen (hooks/useExamThumbnail).
 */
export function ExamPicture({ kind, id, delayMs, atOnce }) {
  const { src, failure } = useExamThumbnail(kind, id, { delayMs, atOnce });
  return (
    <span className="iec-tile__image">
      {src ? (
        <img src={src} alt="" draggable={false} />
      ) : (
        <span
          className={`iec-tile__placeholder${
            failure ? " is-failed" : " is-loading"
          }`}
        >
          <MaterialIcon icon={failure ? "broken_image" : "image"} />
        </span>
      )}
    </span>
  );
}

/**
 * An exam at a glance, before it is opened: its picture, its place in the
 * list, its review status and its number. On the list's bar and on the
 * buttons that move to another exam. The number has a tile's class, so Safe
 * Screenshot hides it the same way.
 *
 * Its picture is asked for at once: a delay would start over on every exam a
 * drag passes.
 *
 * @param {object} props
 * @param {string} props.kind the list's kind (lib/iecExplorerData)
 * @param {string} props.id
 * @param {number} props.place its number in the list, from 1
 * @param {number} props.total
 * @param {string | null} props.status "pending", "done", "skipped", or null
 *   where it has none or it isn't known yet
 * @param {string} [props.title] the button it is for: "Next"
 * @param {string} [props.shortcut] that button's key (shortcuts.js)
 */
/**
 * The exam's modality, type, images and size in words: what the title bar's
 * strip shows only for the open exam. Nothing until one of them is known.
 */
function ExamPeekFacts({ kind, id }) {
  const { type, modality, images, size } = useExamFacts(kind, id);
  const facts = [modality, type?.label, images, size].filter(Boolean);
  if (facts.length === 0) return null;
  return <span className="exam-peek__facts">{facts.join(" · ")}</span>;
}

export function ExamPeekCard({
  kind,
  id,
  place,
  total,
  status,
  title,
  shortcut,
}) {
  return (
    <>
      {title && (
        <span className="exam-peek__title">
          {title}
          <span className="app-tooltip-keys">
            {shortcutKeys(shortcut).map((key) => (
              <kbd key={key}>{key}</kbd>
            ))}
          </span>
        </span>
      )}
      <ExamPicture kind={kind} id={id} delayMs={0} />
      <span className="exam-peek__place">
        Exam <strong>{place.toLocaleString()}</strong> of{" "}
        {total.toLocaleString()}
      </span>
      {status && (
        <span className="exam-peek__status">
          <span className={`iec-explorer__dot is-${status}`} />
          {STATUS_WORDS[status]}
        </span>
      )}
      <span className="exam-peek__named">
        <FavoriteMark kind={kind} id={id} />
        <span className="exam-peek__id iec-tile__id">{id}</span>
      </span>
      <ExamPeekFacts kind={kind} id={id} />
    </>
  );
}

/**
 * The card, by the button the pointer is on. A popover, so neither the panel
 * nor the title bar clips it; the pointer passes through it.
 */
export function ExamPeek({ anchor, children }) {
  const popoverRef = useRef(null);
  // After every render: what it says, and so its size, can change under it.
  useLayoutEffect(() => {
    const popover = popoverRef.current;
    if (!popover.matches(":popover-open")) popover.showPopover();
    placePopover(popover, anchorOf(anchor));
  });
  return (
    <div
      ref={popoverRef}
      className="exam-peek"
      popover="manual"
      aria-hidden="true"
    >
      {children}
    </div>
  );
}

/**
 * The card of the exam pointed at in a strip of a review's exams
 * (hooks/useExamStrip). Nothing once the list no longer has that place.
 *
 * @param {object} props
 * @param {string} props.kind the list's kind (lib/iecExplorerData)
 * @param {string[]} props.ids the review's exams, in list order
 * @param {number} props.index the exam's place in them, from 0
 * @param {HTMLElement} props.anchor what stands for it in the strip
 */
export function ListedExamPeek({ kind, ids, index, anchor }) {
  const id = ids[index];
  if (id === undefined) return null;
  return (
    <ExamPeek anchor={anchor}>
      <ExamPeekCard
        kind={kind}
        id={id}
        place={index + 1}
        total={ids.length}
        status={statusKind(kind, peekRowInfo(kind, id)?.status)}
      />
    </ExamPeek>
  );
}
