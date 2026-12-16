import React, {
  useContext,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { useDispatch } from "react-redux";
import { ExamPeek, ExamPeekCard } from "@/components/ExamPeek";
import MaterialButtonSet from "@/components/MaterialButtonSet";
import MaterialIcon from "@/components/MaterialIcon";
import { ProductionLinkCard } from "@/components/ShareLink";
import { IecExplorerContext, examIdOf } from "@/components/IecExplorerContext";
import {
  getFocusStyle,
  subscribeFocusStyle,
} from "@/features/focus-mode/focusStore";
import { useIsDocked } from "@/features/focus-mode/sideDocks";
import { setCompactPanel } from "@/features/presentationSlice";
import { settingValue, useSettings } from "@/features/settings/settingsStore";
import useMediaQuery from "@/hooks/useMediaQuery";
import { peekRowInfo, statusKind } from "@/lib/iecExplorerData";
import { useExamSlideshow } from "@/lib/examSlideshow";
import { useGlassPanelMenus } from "@/lib/glassStyle";
import { getPanelLayout, subscribePanelLayout } from "@/lib/panelLayout";
import {
  EXAM_SLIDER,
  SEARCH_FIRST,
  navigationSlotRef,
  useNavigationLayout,
} from "./navigationLayout";
import NavigationExam from "./NavigationExam";

import "./NavigationPanel.css";

/** Where Header.jsx takes the buttons in Full screen. */
export const HEADER_NAVIGATION_SLOT = "header-navigation";

/**
 * Whether the title bar and Navigation's own column are both docks over the
 * images. (With only the column hidden, the title bar is full of words, and
 * the panel stays one hover away on its icon.)
 */
function useDockedWithHeader() {
  const { columns } = useSyncExternalStore(
    subscribePanelLayout,
    getPanelLayout,
  );
  const column = columns.left.includes("navigation") ? "left" : "right";
  const isColumnDocked = useIsDocked(column);
  return useIsDocked("top") && isColumnDocked;
}

/**
 * The title bar's slot while Full screen is on, Glass keeps the side panels in
 * menus, or both it and the panel's column are hidden; null otherwise. All
 * fold the side panels away, and moving between exams is too common to sit
 * behind an icon, so the bar that stays on screen gets the buttons too. The
 * whole card, with the exam's picture, the numbers and the explorer, opens
 * from its icon. A narrow screen's title bar has no room for them.
 */
function useHeaderSlot() {
  const focusStyle = useSyncExternalStore(subscribeFocusStyle, getFocusStyle);
  const glassMenus = useGlassPanelMenus();
  const narrow = useMediaQuery("(max-width: 1100px)");
  const docked = useDockedWithHeader();
  const wanted = (focusStyle !== null || glassMenus || docked) && !narrow;
  const [slot, setSlot] = useState(null);
  useLayoutEffect(() => {
    setSlot(wanted ? document.getElementById(HEADER_NAVIGATION_SLOT) : null);
  }, [wanted]);
  return wanted ? slot : null;
}

/**
 * The first and last exam of the VR's list, for the First and Last buttons.
 * Only a VR page has a list (it sets IecExplorerContext); a single exam's page
 * gets null, and no buttons. Both ends are null while the list loads.
 */
function useListEnds() {
  const explorer = useContext(IecExplorerContext);
  if (!explorer?.onSelect) return null;
  const ids = Array.isArray(explorer.items)
    ? explorer.items.map(examIdOf).filter(Boolean)
    : [];
  return {
    kind: explorer.kind,
    ids,
    first: ids[0] ?? null,
    last: ids.at(-1) ?? null,
    current: explorer.currentId == null ? null : String(explorer.currentId),
    // The route's own move to an exam, with the same reset as Next.
    open: explorer.onSelect,
  };
}

/**
 * The exam each button opens, for its card: the list's ends and the exams
 * either side of the one on screen, as the routes' own Next picks them. Null
 * for a button that leads nowhere.
 */
function examBehind(ends) {
  const { ids, current, first, last } = ends;
  const at = ids.indexOf(current);
  const unlessHere = (id) => (id === current ? null : id);
  return {
    First: unlessHere(first),
    Previous: at > 0 ? ids[at - 1] : null,
    Next: at >= 0 ? (ids[at + 1] ?? null) : null,
    Last: unlessHere(last),
  };
}

/** What the button under the pointer opens: its exam, by the button. */
function ButtonPeek({ peek, ends, buttons }) {
  const button = buttons.find(({ name }) => name === peek.name);
  const id = examBehind(ends)[peek.name];
  if (!button || !id) return null;
  return (
    <ExamPeek anchor={peek.anchor}>
      <ExamPeekCard
        kind={ends.kind}
        id={id}
        place={ends.ids.indexOf(id) + 1}
        total={ends.ids.length}
        status={statusKind(ends.kind, peekRowInfo(ends.kind, id)?.status)}
        title={peek.name}
        shortcut={button.shortcut}
      />
    </ExamPeek>
  );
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
  const headerSlot = useHeaderSlot();
  const navigationLayout = useNavigationLayout();
  const searchFirst = navigationLayout === SEARCH_FIRST;
  const hasSlider = navigationLayout === EXAM_SLIDER;
  // The button under the pointer, while there is one: its name and element.
  const [peek, setPeek] = useState(null);
  useSettings();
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

  // An exam opened outside a review has no others to move to: no buttons.
  const navButtons = ends && [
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

  // Each button that moves to an exam shows which one while pointed at. One
  // that leads nowhere keeps its tooltip.
  const examBehindButton = ends ? examBehind(ends) : {};
  const peekButtons = navButtons?.map((button) =>
    examBehindButton[button.name]
      ? {
          ...button,
          onPeek: (anchor) => setPeek(anchor && { name: button.name, anchor }),
        }
      : button,
  );
  const buttonPeek = peek && ends && (
    <ButtonPeek peek={peek} ends={ends} buttons={navButtons} />
  );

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

  // In the title bar the buttons are their icons; each one's name is in its
  // tooltip. The card in the side panel binds the keys for both.
  const inHeader =
    headerSlot &&
    createPortal(
      <div
        id="navigation-bar"
        className={`in-header${playingClass}`}
        role="group"
        aria-label="Navigation"
        data-curator-target="navigation"
      >
        {navButtons && (
          <MaterialButtonSet
            buttonConfig={peekButtons}
            noRemember={true}
            bindsKeys={false}
          />
        )}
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
        {buttonPeek}
        {countdown}
      </div>,
      headerSlot,
    );

  // The IEC Explorer, the rest of the way to move between exams, goes under
  // this in the same card (components/RouteLayout). It puts its search in
  // the slot above the buttons, or its exam slider in the one under them.
  return (
    <>
      {inHeader}
      <div
        id="navigation-panel"
        className={`side-panel${ends ? " has-list-ends" : ""}${playingClass}${
          searchFirst || hasSlider ? " has-explorer-slot" : ""
        }${hasSlider ? " has-slider" : ""}`}
        data-curator-target="navigation"
      >
        <h2 id="title">
          <MaterialIcon icon="folder_open" />
          <span>Navigation</span>
        </h2>
        {settingValue("copyLinkButton") && <ProductionLinkCard />}
        <NavigationExam examId={currentId} idLabel={idLabel} />
        {searchFirst && (
          <div
            ref={navigationSlotRef("search")}
            className="navigation-slot navigation-slot--search"
          />
        )}
        {navButtons && (
          <MaterialButtonSet
            buttonConfig={peekButtons}
            noRemember={true}
            // Over the slider they are icons only, as in a music player. Else
            // First, Last and the slideshow are (NavigationPanel.css).
            labels={
              hasSlider
                ? undefined
                : {
                    First: "",
                    Previous: "Previous",
                    "Play slideshow": "",
                    "Pause slideshow": "",
                    Next: "Next",
                    Last: "",
                  }
            }
          />
        )}
        {hasSlider && (
          <div
            ref={navigationSlotRef("position")}
            className="navigation-slot navigation-slot--position"
          />
        )}
        {/* Once, and where it isn't hidden along with this card. */}
        {!headerSlot && buttonPeek}
        {countdown}
      </div>
    </>
  );
}

export default NavigationPanel;
