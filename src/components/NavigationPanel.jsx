import React, {
  useContext,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { useDispatch } from "react-redux";
import MaterialButtonSet from "@/components/MaterialButtonSet";
import MaterialIcon from "@/components/MaterialIcon";
import { IecExplorerContext, examIdOf } from "@/components/IecExplorerContext";
import {
  getFocusStyle,
  subscribeFocusStyle,
} from "@/features/focus-mode/focusStore";
import { setCompactPanel } from "@/features/presentationSlice";
import useMediaQuery from "@/hooks/useMediaQuery";
import { useExamSlideshow } from "@/lib/examSlideshow";
import { useGlassPanelMenus } from "@/lib/glassStyle";
import {
  SEARCH_FIRST,
  navigationSlotRef,
  useNavigationLayout,
} from "./navigationLayout";

import "./NavigationPanel.css";

/** Where Header.jsx takes the buttons in Full screen. */
export const HEADER_NAVIGATION_SLOT = "header-navigation";

/**
 * The title bar's slot while Full screen is on, or Glass keeps the side panels
 * in menus, and null otherwise. Both fold the side panels away, and moving
 * between exams is too common to sit behind an icon, so the buttons go to the
 * bar that stays on screen. A narrow screen's title bar has no room for them;
 * they stay in the drawer.
 */
function useHeaderSlot() {
  const focusStyle = useSyncExternalStore(subscribeFocusStyle, getFocusStyle);
  const glassMenus = useGlassPanelMenus();
  const narrow = useMediaQuery("(max-width: 1100px)");
  const wanted = (focusStyle !== null || glassMenus) && !narrow;
  const [slot, setSlot] = useState(null);
  useLayoutEffect(() => {
    setSlot(wanted ? document.getElementById(HEADER_NAVIGATION_SLOT) : null);
  }, [wanted]);
  return { wanted, slot: wanted ? slot : null };
}

/**
 * The first and last exam of the VR's list, for the First and Last buttons.
 * Only a VR page has a list (it sets IecExplorerContext); a single exam's page
 * gets null, and neither button. Both ends are null while the list loads.
 */
function useListEnds() {
  const explorer = useContext(IecExplorerContext);
  if (!explorer?.onSelect) return null;
  const ids = Array.isArray(explorer.items)
    ? explorer.items.map(examIdOf).filter(Boolean)
    : [];
  return {
    ids,
    first: ids[0] ?? null,
    last: ids.at(-1) ?? null,
    current: explorer.currentId == null ? null : String(explorer.currentId),
    // The route's own move to an exam, with the same reset as Next.
    open: explorer.onSelect,
  };
}

/** The slideshow's way back from the last exam to the first, if there is one. */
function restartFor(ends) {
  if (!ends?.first || ends.first === ends.current) return null;
  return () => ends.open(ends.first);
}

/** How many exams the title bar's strip shows either side of the current. */
const TRAIL_REACH = 3;

/** The current exam with its neighbours in the VR's list, in list order. */
function examsAround(ids, current) {
  const at = ids.indexOf(current);
  if (at === -1) return [];
  return ids.slice(Math.max(0, at - TRAIL_REACH), at + TRAIL_REACH + 1);
}

/**
 * The title bar's strip of exams in Full screen: the one on screen, marked,
 * between the ones before and after it in the VR's list. A click opens that
 * exam. It keeps the id's class, so what hides the id (a short title bar,
 * Safe Screenshot) hides the strip too.
 */
function ExamTrail({ ids, current, idLabel, openExam }) {
  return (
    <span className="navigation-id navigation-trail">
      {ids.map((id) => {
        const isCurrent = id === current;
        return (
          <button
            key={id}
            type="button"
            title={
              isCurrent
                ? `${idLabel} ${id}, on screen`
                : `Open ${idLabel} ${id}`
            }
            aria-current={isCurrent || undefined}
            onClick={openExam(id)}
          >
            {isCurrent ? `${idLabel} ${id}` : id}
          </button>
        );
      })}
    </span>
  );
}

function NavigationPanel({
  onNext = () => {},
  onPrevious = () => {},
  hasNext = true,
  hasPrevious = true,
  currentId,
  idLabel = "IEC",
}) {
  const dispatch = useDispatch();
  const ends = useListEnds();
  const header = useHeaderSlot();
  const searchFirst = useNavigationLayout() === SEARCH_FIRST;
  const slideshow = useExamSlideshow({
    examId: currentId,
    hasNext,
    onNext,
    onRestart: restartFor(ends),
  });
  const navigateExam = (action) => () => {
    dispatch(setCompactPanel(null));
    action();
  };
  // Already there, or the list not loaded yet: nothing to do.
  const openEnd = (id) => () => {
    if (!id || id === ends.current) return;
    dispatch(setCompactPanel(null));
    ends.open(id);
  };
  const endButton = (name, id, icon, shortcut) => ({
    name,
    shortcut,
    icon,
    action: openEnd(id),
    dimmed: !id || id === ends.current,
  });

  const navButtons = [
    {
      name: "Previous",
      shortcut: "nav.previous",
      icon: "arrow_back",
      action: navigateExam(onPrevious),
      dimmed: !hasPrevious,
    },
    {
      name: "Next",
      shortcut: "nav.next",
      icon: "arrow_forward",
      action: navigateExam(onNext),
      dimmed: !hasNext,
    },
  ];
  if (ends) {
    // Between Previous and Next: the slideshow presses Next by itself.
    navButtons.splice(1, 0, {
      name: slideshow.playing ? "Pause slideshow" : "Play slideshow",
      tip: `Next exam by itself, every ${slideshow.seconds} s, then back to the first`,
      shortcut: "nav.slideshow",
      icon: slideshow.playing ? "pause" : "play_arrow",
      action: slideshow.toggle,
    });
    navButtons.unshift(
      endButton("First", ends.first, "first_page", "nav.first"),
    );
    navButtons.push(endButton("Last", ends.last, "last_page", "nav.last"));
  }

  const playingClass = slideshow.playing ? " slideshow-playing" : "";
  const examId = currentId && (
    // Keyed by exam so it remounts, and motion.css slides it in, on
    // every move to another exam. Not the countdown's key: as siblings in
    // the title bar, two children with one key left old ids behind.
    <span className="navigation-id" key={`id-${currentId}`}>
      {idLabel} {currentId}
    </span>
  );
  const trailIds = ends ? examsAround(ends.ids, ends.current) : [];
  const countdown = slideshow.counting && (
    // Keyed by exam, so the line starts again for each one.
    <span
      className="slideshow-countdown"
      key={`countdown-${currentId}`}
      style={{ animationDuration: `${slideshow.seconds}s` }}
    />
  );

  if (header.wanted) {
    // Only the IEC Explorer is left in the side panel's frame; with none
    // there, the frame and its icon on the rail hide (PanelDock.css,
    // PanelRail.css). The buttons are their icons here; each one's name is
    // in its tooltip.
    if (!header.slot) return null;
    return createPortal(
      <div
        id="navigation-panel"
        className={`in-header${playingClass}`}
        role="group"
        aria-label="Navigation"
        data-curator-target="navigation"
      >
        <MaterialButtonSet buttonConfig={navButtons} noRemember={true} />
        {trailIds.length > 1 ? (
          <ExamTrail
            key="trail"
            ids={trailIds}
            current={ends.current}
            idLabel={idLabel}
            openExam={openEnd}
          />
        ) : (
          examId
        )}
        {countdown}
      </div>,
      header.slot,
    );
  }

  // The IEC Explorer, the rest of the way to move between exams, goes under
  // this in the same card (components/RouteLayout). Laid out search first,
  // it puts its search in the slot above the buttons.
  return (
    <div
      id="navigation-panel"
      className={`side-panel${ends ? " has-list-ends" : ""}${playingClass}${
        searchFirst ? " is-search-first" : ""
      }`}
      data-curator-target="navigation"
    >
      <h2 id="title">
        <MaterialIcon icon="folder_open" />
        <span>Navigation</span>
        {examId}
      </h2>
      {searchFirst && (
        <div
          ref={navigationSlotRef("search")}
          className="navigation-slot navigation-slot--search"
        />
      )}
      <MaterialButtonSet
        buttonConfig={navButtons}
        noRemember={true}
        // First, Last and the slideshow are icons only (NavigationPanel.css).
        labels={{
          First: "",
          Previous: "Previous",
          "Play slideshow": "",
          "Pause slideshow": "",
          Next: "Next",
          Last: "",
        }}
      />
      {countdown}
    </div>
  );
}

export default NavigationPanel;
