import React, {
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { useDispatch } from "react-redux";
import { useLocation } from "react-router-dom";
import { ExamPeek, ExamPeekCard } from "@/components/ExamPeek";
import ExamTrail from "@/components/ExamTrail";
import MaterialButtonSet from "@/components/MaterialButtonSet";
import MaterialIcon from "@/components/MaterialIcon";
import { ProductionLinkCard } from "@/components/ShareLink";
import { IecExplorerContext, examIdOf } from "@/components/IecExplorerContext";
import { useExplorerShown } from "@/components/explorerShown";
import { focusIntoPart } from "@/components/PanelRail";
import {
  RAIL_STYLES,
  getFocusStyle,
  subscribeFocusStyle,
} from "@/features/focus-mode/focusStore";
import {
  getOpenPart,
  subscribeOpenPart,
} from "@/features/focus-mode/revealOnHover";
import { useIsDocked } from "@/features/focus-mode/sideDocks";
import MaskReviewSwitch, {
  maskStepTarget,
} from "@/features/mask/MaskReviewSwitch";
import { useSwitchInNavigator } from "@/features/mask/switchInNavigator";
import useExamStepMarks from "@/features/mask/useExamStepMarks";
import useExamStepSwitch from "@/features/mask/useExamStepSwitch";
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
  TITLE_BAR_SLIDER,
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
 * Whether the Navigation card is folded into a rail icon while its buttons
 * are in the title bar: three Full screen styles, Glass with its panels in
 * menus, or its column hidden along with the title bar. Elsewhere the card is
 * on screen, or lies over the images by itself (Floating, Auto-hide).
 */
function useNavigationInRail() {
  const focusStyle = useSyncExternalStore(subscribeFocusStyle, getFocusStyle);
  const glassMenus = useGlassPanelMenus();
  const docked = useDockedWithHeader();
  return RAIL_STYLES.has(focusStyle) || glassMenus || docked;
}

// Room between the title bar's Navigation group and the card that drops
// from its explorer button, and from the window's edges.
const CARD_GAP = 8;

/**
 * Drops the Navigation card from the title bar's explorer button rather than
 * beside the rail, so the pointer goes straight down into it before it
 * hides: right under the title bar's Navigation group, its right edge on the
 * group's, inside the window. Placed each time it opens and while the window
 * resizes; left where it was while it fades out. PanelRail.css uses the
 * place (data-under-title-bar, --card-left, --card-top).
 */
function useCardUnderButton(buttonRef, open) {
  useLayoutEffect(() => {
    const frame = document.querySelector(
      '.is-rail .dock-frame[data-panel="navigation"]',
    );
    const group = buttonRef.current?.closest("#navigation-bar");
    if (!frame || !group) return undefined;
    const place = () => {
      const base = frame.offsetParent?.getBoundingClientRect();
      if (!base) return;
      const bar = group.getBoundingClientRect();
      const right = Math.min(bar.right, window.innerWidth - CARD_GAP);
      const left = Math.max(CARD_GAP, right - frame.offsetWidth);
      frame.style.setProperty("--card-left", `${left - base.left}px`);
      frame.style.setProperty(
        "--card-top",
        `${bar.bottom + CARD_GAP - base.top}px`,
      );
      frame.dataset.underTitleBar = "";
    };
    if (open) place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [buttonRef, open]);

  // Back beside the rail once the button is gone.
  useLayoutEffect(
    () => () => {
      const frame = document.querySelector(
        '.dock-frame[data-panel="navigation"][data-under-title-bar]',
      );
      if (!frame) return;
      delete frame.dataset.underTitleBar;
      frame.style.removeProperty("--card-left");
      frame.style.removeProperty("--card-top");
    },
    [],
  );
}

/**
 * The explorer's way in from the title bar, after the strip of exams and its
 * slider, as large as the buttons before them. The whole Navigation card (the
 * exam's picture, the numbers and the explorer) opens from it as it does from
 * its icon on the rail, but under this button (useCardUnderButton). The rail
 * then leaves its own icon out (PanelRail.css). Pointing opens it, a click
 * keeps it open, Enter takes the focus into it.
 */
function ExplorerPartButton() {
  const openPart = useSyncExternalStore(subscribeOpenPart, getOpenPart);
  const open = openPart === "navigation";
  const buttonRef = useRef(null);
  useCardUnderButton(buttonRef, open);
  const label =
    "Explorer: every exam in this review, with its search and filters";
  return (
    <button
      ref={buttonRef}
      type="button"
      className="navigation-explorer-button"
      data-part-icon="navigation"
      data-tip={label}
      aria-label="Explorer"
      aria-expanded={open}
      onClick={(event) => {
        if (event.detail === 0) focusIntoPart("navigation");
      }}
    >
      <MaterialIcon icon="folder_open" />
    </button>
  );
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
 * The exams for the title bar's strip: the ones the IEC Explorer shows, in
 * its order, or the whole list while it shows none of this kind.
 */
function useTrailIds(ends) {
  const shown = useExplorerShown();
  if (!ends) return [];
  return shown?.kind === ends.kind ? shown.ids : ends.ids;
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

/**
 * The list the buttons walk: the exams the explorer shows, in its order, so
 * First, Last, Next and Previous go where the title bar's strip shows them
 * going. The review's own list while the explorer shows none of this kind, or
 * has filtered the open exam out (there'd be no place to step from).
 */
function walkedList(ends, trailIds) {
  if (!ends || !trailIds.includes(ends.current)) return ends;
  return {
    ...ends,
    ids: trailIds,
    first: trailIds[0] ?? null,
    last: trailIds.at(-1) ?? null,
  };
}

/** The slideshow's way back from the last exam to the first, if there is one. */
function restartFor(ends) {
  if (!ends?.first || ends.first === ends.current) return null;
  return () => ends.open(ends.first);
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
  const listEnds = useListEnds();
  // The title bar's strip shows what the explorer shows: its search, filters
  // and order. The buttons walk that list too.
  const trailIds = useTrailIds(listEnds);
  // (The routes' own Next and Previous walk it as well: useWalkedNeighbours.)
  const ends = walkedList(listEnds, trailIds);
  const beside = ends ? examBehind(ends) : {};
  const headerSlot = useHeaderSlot();
  const navigationInRail = useNavigationInRail();
  const navigationLayout = useNavigationLayout();
  const searchFirst = navigationLayout === SEARCH_FIRST;
  const hasSlider = navigationLayout === EXAM_SLIDER;
  // The button under the pointer, while there is one: its name and element.
  const [peek, setPeek] = useState(null);
  useSettings();
  const stepOf = useExamStepMarks();
  const switchExamStep = useExamStepSwitch();
  // On the mask pages the whole review's Mask | Review switch leads the title
  // bar's group, before the buttons and each exam's own small switch; the
  // header then leaves its own out (switchInNavigator).
  const { pathname } = useLocation();
  useSwitchInNavigator(Boolean(headerSlot && maskStepTarget(pathname)));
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
  const examBehindButton = beside;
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
  // The open exam may be filtered out; the strip then marks none.
  const hasTrail =
    listEnds?.ids.includes(listEnds.current) &&
    trailIds.some((id) => id !== ends.current);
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
        {/* Nothing off the mask pages. */}
        <MaskReviewSwitch />
        {navButtons && (
          <div className="navigation-buttons">
            <MaterialButtonSet
              buttonConfig={peekButtons}
              noRemember={true}
              bindsKeys={false}
            />
            {countdown}
          </div>
        )}
        {hasTrail ? (
          // The strip of exams, and under it the exam slider: the IEC
          // Explorer portals its bar into the slot, as in the side panel.
          <div
            className={`navigation-trail-box${
              navigationInRail ? " has-explorer-after" : ""
            }`}
            key="trail"
          >
            <ExamTrail
              kind={ends.kind}
              ids={trailIds}
              current={ends.current}
              idLabel={idLabel}
              onOpen={(id) => openEnd(id)()}
              stepOf={stepOf}
              onSwitchStep={switchExamStep}
            />
            <div
              ref={navigationSlotRef(TITLE_BAR_SLIDER)}
              className="navigation-slot navigation-slot--title-bar"
            />
          </div>
        ) : (
          examId
        )}
        {hasTrail && navigationInRail && <ExplorerPartButton />}
        {buttonPeek}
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
          // The countdown runs along the buttons' tray only, not the box.
          <div className="navigation-buttons">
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
            {countdown}
          </div>
        )}
        {hasSlider && (
          <div
            ref={navigationSlotRef("position")}
            className="navigation-slot navigation-slot--position"
          />
        )}
        {/* Once, and where it isn't hidden along with this card. */}
        {!headerSlot && buttonPeek}
      </div>
    </>
  );
}

export default NavigationPanel;
