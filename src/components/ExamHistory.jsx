import React, {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { ExamPeek, ExamPicture } from "@/components/ExamPeek";
import MaterialIcon from "@/components/MaterialIcon";
import { FavoriteMark } from "@/features/explorer/FavoriteStar";
import useShortcut from "@/features/shortcuts/useShortcut";
import { shortcutKeys, shortcutProps } from "@/features/shortcuts/shortcuts";
import {
  recordAddress,
  startStep,
  useExamVisitsState,
  visitAt,
} from "@/lib/examVisits";
import { anchorOf, placePopover } from "@/lib/placePopover";

import "./ExamHistory.css";

const STEPS = Object.freeze([
  {
    name: "Back",
    offset: -1,
    icon: "chevron_backward",
    shortcut: "nav.visitBack",
  },
  {
    name: "Forward",
    offset: 1,
    icon: "chevron_forward",
    shortcut: "nav.visitForward",
  },
]);

/** The exam a step leads to: its name, picture, viewer and number. */
function VisitCard({ step, visit }) {
  return (
    <>
      <span className="exam-peek__title">
        {step.name === "Back" ? "Last exam" : "Next visited"}
        <span className="app-tooltip-keys">
          {shortcutKeys(step.shortcut).map((key) => (
            <kbd key={key}>{key}</kbd>
          ))}
        </span>
      </span>
      {visit.kind && <ExamPicture kind={visit.kind} id={visit.examId} />}
      {visit.page && <span className="exam-peek__place">{visit.page}</span>}
      {/* A tile's class, so Safe Screenshot hides the number. */}
      <span className="exam-peek__id iec-tile__id">{visit.examId}</span>
    </>
  );
}

function StepButton({ step, visit, onGo, onPeek }) {
  // One that leads nowhere keeps a tooltip; one that leads to an exam shows
  // it on a card instead.
  const tip = visit ? undefined : `${step.name}: no exam visited`;
  return (
    <button
      type="button"
      className="settings-button exam-history__button"
      aria-label={`${step.name} to the exam visited ${
        step.offset < 0 ? "before" : "after"
      }`}
      aria-disabled={!visit}
      data-tip={tip}
      {...shortcutProps(step.shortcut)}
      onClick={onGo}
      onPointerEnter={(event) => visit && onPeek(event.currentTarget)}
      onPointerLeave={() => onPeek(null)}
    >
      <MaterialIcon icon={step.icon} />
    </button>
  );
}

/** One visited exam in the list: picture, number and viewer. */
function VisitRow({ visit, index, isCurrent, onOpen }) {
  return (
    <li>
      <button
        type="button"
        className={`exam-history__row${isCurrent ? " is-current" : ""}`}
        aria-current={isCurrent ? "page" : undefined}
        onClick={() => onOpen(index)}
      >
        {visit.kind ? (
          <ExamPicture kind={visit.kind} id={visit.examId} />
        ) : (
          <MaterialIcon icon="image" />
        )}
        <span className="exam-history__text">
          {/* A tile's class, so Safe Screenshot hides the number. */}
          <span className="exam-history__named">
            <span className="iec-tile__id">{visit.examId}</span>
            {visit.kind && <FavoriteMark kind={visit.kind} id={visit.examId} />}
          </span>
          <span className="exam-history__page">
            {isCurrent ? `Open now · ${visit.page ?? ""}` : visit.page}
          </span>
        </span>
      </button>
    </li>
  );
}

/**
 * The history button and its list of every exam visited in this tab, the
 * newest at the top. Choosing one goes there the way Back does, so the list
 * keeps its order. The rows (and their pictures) are only made while open.
 */
function VisitList({ visits, at, onOpen }) {
  const buttonRef = useRef(null);
  const listRef = useRef(null);
  const listId = useId();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const list = listRef.current;
    const onToggle = (event) => setOpen(event.newState === "open");
    list.addEventListener("toggle", onToggle);
    return () => list.removeEventListener("toggle", onToggle);
  }, []);
  // Placed once its rows are in, so its size is known.
  useLayoutEffect(() => {
    if (open) placePopover(listRef.current, anchorOf(buttonRef.current));
  }, [open, visits.length]);

  const openVisit = (index) => {
    listRef.current.hidePopover();
    onOpen(index);
  };
  const newestFirst = visits
    .map((visit, index) => ({ visit, index }))
    .reverse();
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="settings-button exam-history__button"
        popoverTarget={listId}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="Exams visited"
        data-tip={open ? undefined : "Exams visited"}
      >
        <MaterialIcon icon="history" />
      </button>
      <div
        ref={listRef}
        id={listId}
        className="exam-history__list"
        popover="auto"
        role="dialog"
        aria-label="Exams visited"
      >
        <h3>Exams visited</h3>
        {open &&
          (visits.length ? (
            <ol>
              {newestFirst.map(({ visit, index }) => (
                <VisitRow
                  key={`${index}-${visit.examId}`}
                  visit={visit}
                  index={index}
                  isCurrent={index === at}
                  onOpen={openVisit}
                />
              ))}
            </ol>
          ) : (
            <p className="exam-history__empty">No exams visited yet</p>
          ))}
      </div>
    </>
  );
}

/**
 * The title bar's Back and Forward through the exams opened in this tab
 * (lib/examVisits), on the exam pages. Unlike Previous and Next, which walk
 * the review's list, these go to where the curator has been. ⌥← and ⌥→ press
 * them. The history button beside them lists every exam visited.
 */
export default function ExamHistory({ available }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { visits, at } = useExamVisitsState();
  // The button under the pointer: its step and element.
  const [peek, setPeek] = useState(null);

  useEffect(() => recordAddress(pathname), [pathname]);
  // A step moves the page; the card would stay over the next one.
  useEffect(() => setPeek(null), [pathname]);

  const targets = STEPS.map((step) => visitAt(step.offset, pathname));
  const go = (index) => () => {
    const target = targets[index];
    if (!target) return false;
    startStep(target);
    navigate(target.path);
    return undefined;
  };
  const openVisit = (index) => {
    if (index === at) return;
    startStep({ index });
    navigate(visits[index].path);
  };
  useShortcut("nav.visitBack", go(0), { enabled: available });
  useShortcut("nav.visitForward", go(1), { enabled: available });

  if (!available) return null;
  const peekIndex = peek ? STEPS.indexOf(peek.step) : -1;
  return (
    <div className="exam-history" role="group" aria-label="Visited exams">
      {STEPS.map((step, index) => (
        <StepButton
          key={step.name}
          step={step}
          visit={targets[index]}
          onGo={go(index)}
          onPeek={(anchor) => setPeek(anchor && { step, anchor })}
        />
      ))}
      <VisitList visits={visits} at={at} onOpen={openVisit} />
      {peekIndex >= 0 && targets[peekIndex] && (
        <ExamPeek anchor={peek.anchor}>
          <VisitCard step={peek.step} visit={targets[peekIndex]} />
        </ExamPeek>
      )}
    </div>
  );
}
