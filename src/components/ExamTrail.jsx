import React, { useEffect, useLayoutEffect } from "react";

import { ListedExamPeek } from "@/components/ExamPeek";
import MaterialIcon from "@/components/MaterialIcon";
import { walkOfKind } from "@/features/explorer/explorerPlaces";
import { useFavoriteIds } from "@/features/explorer/favoritePlaces";
import { FavoriteMark } from "@/features/explorer/FavoriteStar";
import ExamStepSwitch from "@/features/mask/ExamStepSwitch";
import useExamFacts, { useExamSizeUpdates } from "@/hooks/useExamFacts";
import useExamLoadShares from "@/hooks/useExamLoadShares";
import useExamStrip from "@/hooks/useExamStrip";
import { examStatusMark } from "@/lib/examStatusMark";

const STEP_NAMES = Object.freeze({ mask: "Mask", review: "Review" });

/**
 * Tells the exam slider under the strip which part of the list the strip
 * shows, on the box around both, so it draws that stretch of the bar as a
 * scrollbar's thumb (NavigationPanel.css): --view-from and --view-to (0 to
 * 1) are the stretch, --view-at (0 to 1) how far the strip is scrolled, and
 * data-strip-scrolls is there while the strip has more than it shows.
 * Written straight to the element: it changes with every step of a scroll.
 */
function showViewOnSlider(scroller) {
  const box = scroller?.closest(".navigation-trail-box");
  const { scrollLeft, clientWidth, scrollWidth } = scroller ?? {};
  if (!box || !scrollWidth) return;
  const hidden = scrollWidth - clientWidth;
  const from = scrollLeft / scrollWidth;
  const to = Math.min(1, (scrollLeft + clientWidth) / scrollWidth);
  const at = hidden > 1 ? Math.min(1, Math.max(0, scrollLeft / hidden)) : 0;
  box.style.setProperty("--view-from", from.toFixed(4));
  box.style.setProperty("--view-to", to.toFixed(4));
  box.style.setProperty("--view-at", at.toFixed(4));
  box.toggleAttribute("data-strip-scrolls", hidden > 1);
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
 * Where the exam is in its work, at the end of its block: one icon, in its
 * step's colour on the mask pages (lib/examStatusMark). The block's label
 * has the words.
 */
function StatusMark({ mark }) {
  return (
    <span
      className="navigation-trail__status"
      data-step={mark.step ?? undefined}
      data-filled={mark.filled ? "" : undefined}
      aria-hidden="true"
    >
      <MaterialIcon icon={mark.icon} />
    </span>
  );
}

/**
 * How much of the exam is in memory, as a thin bar along the foot of its
 * block: empty for one not loaded, full for one that opens at once
 * (lib/examLoadShare). The block's label has the percentage.
 */
function LoadedBar({ share }) {
  return (
    <span
      className="navigation-trail__loaded"
      style={{ "--loaded": share }}
      data-whole={share >= 1 ? "" : undefined}
      aria-hidden="true"
    />
  );
}

/**
 * One exam in the strip, on one line: its place in the list and its number,
 * then its status mark. The open exam also has, after its number, its type as
 * an icon (volume, stack…), its modality, its number of images and its size,
 * dashes until known. On the mask pages the exam's own Mask | Review switch
 * lies over the start of its block, beside it and not inside: the block is a
 * button, and so is the switch.
 */
function TrailExam({
  kind,
  id,
  index,
  total,
  at,
  idLabel,
  step,
  loaded,
  onSwitchStep,
  onOpen,
  peek,
}) {
  const { type, modality, count, images, size, status } = useExamFacts(
    kind,
    id,
  );
  const isCurrent = index === at;
  const mark = examStatusMark(kind, status);
  const afterOpen = index > at ? "is-after-open" : undefined;
  const opensOn = step ? `, opens on ${STEP_NAMES[step]}` : "";
  const loadedLabel = `${Math.round(loaded * 100)}% loaded`;
  const facts = [mark?.label, modality, type?.label, images, size, loadedLabel]
    .filter(Boolean)
    .join(", ");
  return (
    <>
      <button
        type="button"
        className={afterOpen}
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
          <span className="navigation-trail__id">
            {isCurrent ? `${idLabel} ${id}` : id}
          </span>
          {/* A favorite's star, in the block's ink (FavoriteStar.css). */}
          <FavoriteMark
            kind={kind}
            id={id}
            className="navigation-trail__star"
          />
        </span>
        {/* Short, to fit the tile; the button's label has the words. */}
        <span className="navigation-trail__facts" aria-hidden="true">
          <span className="navigation-trail__fact">
            {type && (
              <MaterialIcon
                icon={type.icon}
                className="navigation-trail__icon"
              />
            )}
            <span className="navigation-trail__modality">
              {modality ?? "—"}
            </span>
          </span>
          <span className="navigation-trail__fact">
            {count?.toLocaleString() ?? "—"}
          </span>
          <span className="navigation-trail__fact">{size ?? "—"}</span>
        </span>
        {mark && <StatusMark mark={mark} />}
        <LoadedBar share={loaded} />
      </button>
      {step && (
        <ExamStepSwitch
          step={step}
          examName={`${idLabel} ${id}`}
          onSwitch={onSwitchStep && ((toStep) => onSwitchStep(id, toStep))}
          className={afterOpen}
          style={{ "--index": index }}
          tabIndex={isCurrent ? 0 : -1}
        />
      )}
    </>
  );
}

/**
 * The title bar's strip of exams, while Navigation's buttons are there (Full
 * screen, or both bars hidden): the number of every exam in the review, in
 * list order. It is the side panel's strip of pictures (ReviewStrip) in
 * numbers: it scrolls sideways and follows the open exam, which is marked; a
 * click opens an exam, and pointing at one shows its picture on a card. Each
 * exam has its status mark after its number, a thin bar of how much of it is
 * in memory along its foot, and on the mask pages its own Mask | Review
 * switch before it; the open exam also has its type, modality,
 * number of images and size. NavigationPanel puts the exam slider under the
 * strip, which lights the stretch of the list in view here as the strip
 * scrolls.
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
 *   mask pages, the step each exam opens on, shown by its switch in the
 *   step's colour (ExamStepSwitch.css)
 * @param {((id: string, step: "mask" | "review") => void) | null}
 *   [props.onSwitchStep] puts one exam on a step; without it the switches
 *   only show each exam's step
 */
export default function ExamTrail({
  kind,
  ids,
  current,
  idLabel,
  onOpen,
  stepOf = null,
  onSwitchStep = null,
}) {
  const total = ids.length;
  const at = ids.indexOf(current);
  const { scrollerRef, onScroll, places, peek, peekHandlers, openFromStrip } =
    useExamStrip({ total, at });
  // The exam clicked glides to the middle at once; it opens a frame later.
  const openClicked = (id, button) => openFromStrip(button, () => onOpen(id));
  useExamSizeUpdates();
  useViewOnSlider(scrollerRef);
  const loadShares = useExamLoadShares(
    kind,
    places.map((index) => ids[index]),
    current,
  );
  // Room for a star on every block, once any exam here is a favorite.
  const favoriteIds = useFavoriteIds(walkOfKind(kind)?.format);
  const hasFavorite = ids.some((id) => favoriteIds.has(id));
  // Every number gets the room the longest needs, so each one's place in the
  // strip is known without drawing the rest.
  const size = {
    "--total": total,
    "--digits": Math.max(...ids.map((id) => id.length)),
    "--label": idLabel.length,
    "--mark": stepOf ? 1 : 0,
    "--star": hasFavorite ? 1 : 0,
    // A list of files has no statuses (lib/iecExplorerData).
    "--status": kind === "nifti" ? 0 : 1,
    "--places": total.toLocaleString().length,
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
              loaded={loadShares.get(ids[index]) ?? 0}
              onSwitchStep={onSwitchStep}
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
