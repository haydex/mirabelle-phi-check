import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useDispatch } from "react-redux";
import { useLocation, useNavigate } from "react-router-dom";
import plumPoster from "@/assets/mirabelle-plum-poster.png";
import MaterialIcon from "@/components/MaterialIcon";
import { pinPart } from "@/features/focus-mode/revealOnHover";
import { readSavedChoice, saveChoice } from "@/lib/savedChoice";
import {
  ASSISTANT_TOPICS,
  getAssistantTopic,
  resolveAssistantQuestion,
} from "./assistantKnowledge";
import { requestAssistantTopic } from "./assistantClient";
import { ASSISTANT_TOPIC_EVENT } from "./assistantEvents";
import { prepareAssistantTarget } from "./assistantNavigation";
import AssistantLauncher from "./AssistantLauncher";
import { useAssistantLook } from "./assistantLook";
import { useAssistantOptions } from "./assistantOptions";
import AuroraFruit from "./aurora/AuroraFruit";
import AuroraStudioHost from "./aurora/AuroraStudioHost";
import {
  DEFAULT_WINDOW_SIZE,
  getAssistantWindowRect,
  resizeAssistantWindow,
} from "./assistantWindow";

import "./CuratorAssistant.css";

const QUICK_TOPICS = ["masking", "phi-check", "navigation", "tools"];
// In the order of the home page's cards.
const WORKFLOWS = [
  ["workflow-dicom", "Review DICOM"],
  ["workflow-nifti", "Review NIfTI"],
  ["workflow-mask", "Mask PHI"],
  ["workflow-mask-review", "Check masks"],
];
const FOCUSABLE =
  'button:not(:disabled), textarea:not(:disabled), summary, [tabindex="0"]';
// Another dialog, menu or list over the page: a press or Escape there is
// for it, not a sign to close the assistant's box.
const OTHER_LAYERS =
  'dialog[open], [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';

const inOtherLayer = (element) => Boolean(element.closest(OTHER_LAYERS));
// The chat window's size, and where its title bar last put it beside the
// plum, kept for this browser. A place that no longer fits the window gives
// way to one that does (getAssistantWindowRect).
const WINDOW_STORAGE_KEY = "mirabelle.assistant.window";
const PLACEMENTS = ["left", "right", "above", "below"];

const isWindowSize = (value) =>
  Boolean(value) &&
  Number.isFinite(value.width) &&
  Number.isFinite(value.height);

const isAttachment = (value) =>
  value === null ||
  (isWindowSize(value) &&
    Number.isFinite(value.x) &&
    Number.isFinite(value.y) &&
    PLACEMENTS.includes(value.placement));

const isSavedWindow = (value) =>
  Boolean(value) && isWindowSize(value.size) && isAttachment(value.attachment);

function readSavedWindow() {
  return readSavedChoice(
    WINDOW_STORAGE_KEY,
    { size: DEFAULT_WINDOW_SIZE, attachment: null },
    isSavedWindow,
  );
}

function stopKey(event) {
  // The worklist uses Tab/arrows and decision letters at document level.
  // They must never act on an exam while someone is using the assistant.
  event.stopPropagation();
}

function trapTab(event, root) {
  if (event.key !== "Tab") return;
  const items = [...root.querySelectorAll(FOCUSABLE)].filter(
    (item) =>
      !item.closest("details:not([open])") || item.tagName === "SUMMARY",
  );
  const first = items[0];
  const last = items.at(-1);
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last?.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first?.focus();
  }
}

function Guide({ topic, initialStep, onStop, onHelp, navigationExpected }) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const [index, setIndex] = useState(initialStep);
  const [rect, setRect] = useState(null);
  const [status, setStatus] = useState("Finding this control…");
  const [disabled, setDisabled] = useState(false);
  const [retry, setRetry] = useState(0);
  const [portalRoot, setPortalRoot] = useState(null);
  const cardRef = useRef(null);
  const targetRef = useRef(null);
  const step = topic.steps[index];

  useEffect(() => {
    let cancelled = false;
    let timer;
    let observer;
    let panelObserver;
    let element;
    let attempts = 0;
    setRect(null);
    targetRef.current = null;
    setDisabled(false);
    setStatus("Finding this control…");
    cardRef.current?.focus({ preventScroll: true });

    function measure() {
      if (
        !element?.isConnected ||
        element.closest('[inert], [aria-hidden="true"]')
      ) {
        setRect(null);
        setStatus("This control is hidden. Choose Show again or another step.");
        return;
      }
      // Geometry and the disabled flag stay in this local UI adapter. No page
      // content, field values, URLs, or exam context enter the help engine.
      const bounds = element.getBoundingClientRect();
      const x = Math.max(4, bounds.left - 5);
      const y = Math.max(4, bounds.top - 5);
      const right = Math.min(window.innerWidth - 4, bounds.right + 5);
      const bottom = Math.min(window.innerHeight - 4, bounds.bottom + 5);
      if (
        bounds.width <= 0 ||
        bounds.height <= 0 ||
        right <= x ||
        bottom <= y
      ) {
        setRect(null);
        setStatus(
          "This control is outside the visible area. Choose Show again.",
        );
        return;
      }
      setRect({ left: x, top: y, width: right - x, height: bottom - y });
      const isDisabled = element.matches(':disabled, [aria-disabled="true"]');
      setDisabled(isDisabled);
      setStatus(
        isDisabled
          ? "The outlined control is currently disabled. It may need the image to finish loading."
          : "Click the outlined control. The assistant will not click it for you.",
      );
    }

    async function locate() {
      try {
        const result = await prepareAssistantTarget(step.target, {
          dispatch,
          navigate: (destination) => {
            navigationExpected.current = true;
            return navigate(destination);
          },
        });
        if (cancelled) return;
        if (result.status === "unavailable") {
          setStatus(result.message);
          return;
        }
        function find() {
          if (cancelled) return;
          element = document.querySelector(result.target.selector);
          if (
            !element ||
            element.closest('[inert], [aria-hidden="true"]') ||
            element.getBoundingClientRect().width === 0
          ) {
            if (++attempts < 15) timer = setTimeout(find, 100);
            else setStatus(result.target.unavailable);
            return;
          }
          element.scrollIntoView?.({ block: "center", inline: "nearest" });
          targetRef.current = element;
          // The compact drawer is modal. Put its explanation inside that
          // same accessible region, rather than behind its focus boundary.
          setPortalRoot(element.closest(".compact-open"));
          const panel = element.closest("#left-panel, #right-panel");
          if (panel) {
            panelObserver = new MutationObserver(() => {
              if (cancelled) return;
              setPortalRoot(element.closest(".compact-open"));
              measure();
            });
            panelObserver.observe(panel, {
              attributes: true,
              attributeFilter: ["aria-hidden", "class", "inert"],
            });
          }
          // A panel folded into a rail opens for this step, as a click on
          // its icon would, and is measured again once it has slid in.
          const flyout = element.closest(".is-rail .dock-frame[data-panel]");
          if (flyout) {
            pinPart(flyout.dataset.panel);
            timer = setTimeout(measure, 250);
          }
          measure();
          if (typeof ResizeObserver !== "undefined") {
            observer = new ResizeObserver(measure);
            observer.observe(element);
          }
        }
        // Let panel visibility and route navigation finish rendering first.
        timer = setTimeout(find, 50);
      } catch {
        if (!cancelled)
          setStatus("This control could not be located. Try another step.");
      }
    }
    locate();
    window.addEventListener("resize", measure);
    document.addEventListener("scroll", measure, true);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      observer?.disconnect();
      panelObserver?.disconnect();
      window.removeEventListener("resize", measure);
      document.removeEventListener("scroll", measure, true);
    };
  }, [step, dispatch, navigate, retry, navigationExpected]);

  const foundTarget = rect !== null;
  useEffect(() => {
    cardRef.current?.focus({ preventScroll: true });
  }, [portalRoot, foundTarget]);

  // Keep the explanation away from a target along the bottom of the screen.
  const atTop = rect && rect.top > window.innerHeight * 0.55;
  const card = (
    <section
      className={`curator-guide-card${atTop ? " curator-guide-card--top" : ""}`}
      role="region"
      aria-label="Click guidance"
      tabIndex={-1}
      ref={cardRef}
      onKeyDown={(event) => {
        stopKey(event);
        if (event.key === "Escape") onStop();
        trapTab(event, cardRef.current);
      }}
      onKeyUp={stopKey}
      onKeyPress={stopKey}
    >
      <div className="curator-guide-topline">
        <span>
          STEP {index + 1} OF {topic.steps.length}
        </span>
        <button type="button" aria-label="End guidance" onClick={onStop}>
          <MaterialIcon icon="close" />
        </button>
      </div>
      <h2>{step.label}</h2>
      <p>{step.explanation}</p>
      <p className="curator-guide-status" role="status">
        {status}
      </p>
      <div className="curator-guide-secondary">
        <button type="button" onClick={() => setRetry(retry + 1)}>
          Show again
        </button>
        {rect && !disabled && (
          <button
            type="button"
            onClick={() => {
              const target = targetRef.current;
              const control = target?.matches(
                "button, a[href], input, select, [tabindex]",
              )
                ? target
                : target?.querySelector(
                    'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), [tabindex="0"]',
                  );
              control?.focus({ preventScroll: true });
            }}
          >
            Focus control
          </button>
        )}
      </div>
      <div className="curator-guide-actions">
        <button type="button" onClick={onHelp}>
          Back to help
        </button>
        <div>
          <button
            type="button"
            disabled={index === 0}
            onClick={() => setIndex(index - 1)}
          >
            Previous
          </button>
          <button
            type="button"
            className="curator-primary"
            onClick={() =>
              index + 1 < topic.steps.length ? setIndex(index + 1) : onStop()
            }
          >
            {index + 1 < topic.steps.length ? "Next step" : "Done"}
          </button>
        </div>
      </div>
      {disabled && <span className="curator-sr-only">Control disabled</span>}
    </section>
  );
  return (
    <div className="curator-guide">
      {rect && (
        <div className="curator-guide-ring" style={rect} aria-hidden="true">
          <span>{index + 1}</span>
        </div>
      )}
      {portalRoot ? createPortal(card, portalRoot) : card}
    </div>
  );
}

export default function CuratorAssistant() {
  const dispatch = useDispatch();
  const location = useLocation();
  const assistantLook = useAssistantLook();
  const [open, setOpen] = useState(false);
  const [topic, setTopic] = useState(() => getAssistantTopic("overview"));
  const [busy, setBusy] = useState(false);
  const [hasQuestion, setHasQuestion] = useState(false);
  const [guide, setGuide] = useState(null);
  const [safeShot, setSafeShot] = useState(false);
  const [logoGeometry, setLogoGeometry] = useState(null);
  const [savedWindow] = useState(readSavedWindow);
  const [windowSize, setWindowSize] = useState(savedWindow.size);
  const [windowAttachment, setWindowAttachment] = useState(
    savedWindow.attachment,
  );
  const [movingWindow, setMovingWindow] = useState(false);
  const [viewport, setViewport] = useState(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));
  const windowResize = useRef(null);
  const titleDrag = useRef(null);
  const launcherMovementRef = useRef(null);
  const hostRef = useRef(null);
  const panelRef = useRef(null);
  const inputRef = useRef(null);
  const launcherRef = useRef(null);
  const requestVersion = useRef(0);
  const focusLauncher = useRef(false);
  const previousLocation = useRef(location.key);
  const navigationExpected = useRef(false);
  const windowRect = getAssistantWindowRect(
    logoGeometry ?? {
      x: viewport.width - 80,
      y: viewport.height * 0.32,
      size: 64,
    },
    windowSize,
    viewport,
    windowAttachment,
  );

  function beginTitleDrag(event) {
    if (
      event.target.closest(
        "button, a, input, textarea, select, [role='slider']",
      )
    )
      return;
    event.stopPropagation();
    if (
      event.button !== 0 ||
      event.isPrimary === false ||
      titleDrag.current ||
      windowResize.current ||
      !logoGeometry
    )
      return;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    titleDrag.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      logo: logoGeometry,
      rect: windowRect,
      node: event.currentTarget,
    };
    setWindowSize({ width: windowRect.width, height: windowRect.height });
    setWindowAttachment({
      x: windowRect.left - logoGeometry.x,
      y: windowRect.top - logoGeometry.y,
      width: windowRect.width,
      height: windowRect.height,
      placement: windowRect.placement,
    });
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function moveTitleDrag(event) {
    const gesture = titleDrag.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    event.stopPropagation();
    event.preventDefault();
    const { logo, rect } = gesture;
    const left = Math.min(logo.x, rect.left);
    const top = Math.min(logo.y, rect.top);
    const right = Math.max(logo.x + logo.size, rect.left + rect.width);
    const bottom = Math.max(logo.y + logo.size, rect.top + rect.height);
    const dx = Math.max(
      8 - left,
      Math.min(event.clientX - gesture.x, viewport.width - right - 8),
    );
    const dy = Math.max(
      8 - top,
      Math.min(event.clientY - gesture.y, viewport.height - bottom - 8),
    );
    if (Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) < 6)
      return;
    setMovingWindow(true);
    launcherMovementRef.current?.moveTo({ x: logo.x + dx, y: logo.y + dy });
  }

  function endTitleDrag(event) {
    const gesture = titleDrag.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    event.stopPropagation();
    titleDrag.current = null;
    setMovingWindow(false);
    if (gesture.node.hasPointerCapture?.(gesture.pointerId))
      gesture.node.releasePointerCapture(gesture.pointerId);
  }

  useEffect(() => {
    saveChoice(WINDOW_STORAGE_KEY, {
      size: windowSize,
      attachment: windowAttachment,
    });
  }, [windowSize, windowAttachment]);

  useEffect(() => {
    const update = () =>
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  function beginWindowResize(event) {
    event.stopPropagation();
    if (
      event.button !== 0 ||
      event.isPrimary === false ||
      windowResize.current ||
      titleDrag.current
    )
      return;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    windowResize.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      rect: windowRect,
      node: event.currentTarget,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function moveWindowResize(event) {
    const gesture = windowResize.current;
    if (!gesture || event.pointerId !== gesture.pointerId) return;
    event.stopPropagation();
    event.preventDefault();
    const dx =
      (event.clientX - gesture.x) *
      (["left", "above"].includes(gesture.rect.placement) ? -1 : 1);
    const dy =
      (event.clientY - gesture.y) *
      (gesture.rect.placement === "above" ? -1 : 1);
    setWindowSize(
      resizeAssistantWindow(
        gesture.rect,
        gesture.rect.width + dx,
        gesture.rect.height + dy,
      ),
    );
  }

  function endWindowResize(event) {
    const gesture = windowResize.current;
    if (!gesture || event.pointerId !== gesture.pointerId) return;
    event.stopPropagation();
    windowResize.current = null;
    if (gesture.node.hasPointerCapture?.(gesture.pointerId))
      gesture.node.releasePointerCapture(gesture.pointerId);
  }

  useEffect(() => {
    if (open || !windowResize.current) return;
    const gesture = windowResize.current;
    windowResize.current = null;
    if (gesture.node.hasPointerCapture?.(gesture.pointerId))
      gesture.node.releasePointerCapture(gesture.pointerId);
  }, [open]);

  useEffect(() => {
    if (open || !titleDrag.current) return;
    const gesture = titleDrag.current;
    titleDrag.current = null;
    setMovingWindow(false);
    if (gesture.node.hasPointerCapture?.(gesture.pointerId))
      gesture.node.releasePointerCapture(gesture.pointerId);
  }, [open]);

  function clearInput() {
    if (inputRef.current) inputRef.current.value = "";
    setHasQuestion(false);
  }

  function close() {
    focusLauncher.current = true;
    requestVersion.current++;
    clearInput();
    setBusy(false);
    setOpen(false);
  }

  function launch() {
    focusLauncher.current = false;
    // Avoid competing with the compact workspace drawer's focus trap.
    dispatch({ type: "presentation/setCompactPanel", payload: null });
    setGuide(null);
    setOpen(true);
  }

  async function ask(topicId) {
    const version = ++requestVersion.current;
    clearInput();
    setBusy(true);
    const answer = await requestAssistantTopic(topicId);
    if (version !== requestVersion.current) return;
    setTopic(answer);
    setBusy(false);
  }

  // The title-bar search opens the assistant on a topic (assistantEvents).
  // Only an authored topic id arrives; anything else is ignored.
  const openTopicRef = useRef(null);
  openTopicRef.current = (id) => {
    if (safeShot || !getAssistantTopic(id)) return;
    launch();
    ask(id);
  };
  useEffect(() => {
    const onOpenTopic = (event) => openTopicRef.current?.(event.detail?.id);
    window.addEventListener(ASSISTANT_TOPIC_EVENT, onOpenTopic);
    return () => window.removeEventListener(ASSISTANT_TOPIC_EVENT, onOpenTopic);
  }, []);

  function startGuide(nextTopic, stepIndex = 0) {
    close();
    setGuide({ topic: nextTopic, initialStep: stepIndex });
  }

  function endGuide() {
    focusLauncher.current = true;
    setGuide(null);
    dispatch({ type: "presentation/setCompactPanel", payload: null });
  }

  useEffect(() => {
    if (!open && !guide && !safeShot && focusLauncher.current) {
      launcherRef.current?.focus({ preventScroll: true });
      focusLauncher.current = false;
    }
  }, [open, guide, safeShot]);

  // Only the router's opaque navigation key is observed, never path, params,
  // query, hash, or history state. End stale guidance when an exam changes.
  useEffect(() => {
    if (previousLocation.current !== location.key) {
      previousLocation.current = location.key;
      if (!navigationExpected.current) setGuide(null);
      navigationExpected.current = false;
    }
  }, [location.key]);

  useEffect(() => {
    const page = document.documentElement;
    function sync() {
      const active = page.hasAttribute("data-safe-shot");
      setSafeShot(active);
      if (active) {
        requestVersion.current++;
        if (inputRef.current) inputRef.current.value = "";
        setHasQuestion(false);
        setBusy(false);
        setOpen(false);
        setGuide(null);
      }
    }
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(page, {
      attributes: true,
      attributeFilter: ["data-safe-shot"],
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!open) return;
    const input = inputRef.current;
    inputRef.current?.focus();
    return () => {
      if (input) input.value = "";
    };
  }, [open]);

  // A press outside the box, or Escape anywhere, closes it (Settings ›
  // Assistant). The curator was busy elsewhere then, so focus stays where
  // they put it rather than going back to the launcher.
  const { closeOnOutsideClick, closeOnEscape } = useAssistantOptions();
  const dismissRef = useRef(null);
  dismissRef.current = () => {
    close();
    focusLauncher.current = false;
  };

  useEffect(() => {
    if (!open || !closeOnOutsideClick) return undefined;
    function dismissOnPressOutside(event) {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (hostRef.current?.contains(target) || inOtherLayer(target)) return;
      dismissRef.current();
    }
    // Capturing: a press the page stops on its way up still counts.
    window.addEventListener("pointerdown", dismissOnPressOutside, true);
    return () =>
      window.removeEventListener("pointerdown", dismissOnPressOutside, true);
  }, [open, closeOnOutsideClick]);

  useEffect(() => {
    if (!open || !closeOnEscape) return undefined;
    // Inside the box, handlePanelKey closes it first and stops the key.
    function dismissOnEscape(event) {
      if (event.key !== "Escape" || event.isComposing) return;
      if (event.defaultPrevented) return;
      if (event.target instanceof Element && inOtherLayer(event.target)) {
        return;
      }
      dismissRef.current();
    }
    window.addEventListener("keydown", dismissOnEscape);
    return () => window.removeEventListener("keydown", dismissOnEscape);
  }, [open, closeOnEscape]);

  useEffect(
    () => () => {
      requestVersion.current++;
    },
    [],
  );

  function handlePanelKey(event) {
    stopKey(event);
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
  }

  return (
    <div
      className="curator-assistant"
      ref={hostRef}
      hidden={safeShot}
      role={open ? "dialog" : undefined}
      aria-modal={open ? false : undefined}
      aria-labelledby={open ? "curator-assistant-title" : undefined}
      aria-describedby={open ? "curator-assistant-boundary" : undefined}
    >
      <AssistantLauncher
        onOpen={open ? close : launch}
        launcherRef={launcherRef}
        hidden={!!guide || safeShot}
        expanded={open}
        onGeometryChange={setLogoGeometry}
        movementRef={launcherMovementRef}
      />
      <AuroraStudioHost />
      {open && (
        <>
          <section
            id="curator-assistant-panel"
            className="curator-panel"
            style={{
              left: windowRect.left,
              top: windowRect.top,
              width: windowRect.width,
              height: windowRect.height,
            }}
            data-placement={windowRect.placement}
            ref={panelRef}
            onKeyDown={handlePanelKey}
            onKeyUp={stopKey}
            onKeyPress={stopKey}
          >
            <div
              className={`curator-panel-heading${movingWindow ? " is-moving" : ""}`}
              tabIndex={0}
              role="group"
              aria-label="Move Mira Assistant"
              title="Drag this title bar to move the assistant"
              onPointerDown={beginTitleDrag}
              onPointerMove={moveTitleDrag}
              onPointerUp={endTitleDrag}
              onPointerCancel={endTitleDrag}
              onLostPointerCapture={endTitleDrag}
              onKeyDown={(event) => {
                if (
                  !event.altKey ||
                  event.target !== event.currentTarget ||
                  !logoGeometry
                )
                  return;
                const steps = {
                  ArrowLeft: [-20, 0],
                  ArrowRight: [20, 0],
                  ArrowUp: [0, -20],
                  ArrowDown: [0, 20],
                };
                if (Object.hasOwn(steps, event.key)) {
                  event.preventDefault();
                  event.stopPropagation();
                  const [dx, dy] = steps[event.key];
                  launcherMovementRef.current?.moveTo({
                    x: logoGeometry.x + dx,
                    y: logoGeometry.y + dy,
                  });
                }
              }}
            >
              {assistantLook === "aurora" ? (
                <div className="curator-agent-icon is-aurora">
                  <AuroraFruit size={42} still card={false} />
                </div>
              ) : (
                <div className="curator-agent-icon">
                  <img src={plumPoster} alt="" draggable={false} />
                </div>
              )}
              <div>
                <h2 id="curator-assistant-title">Mira Assistant</h2>
                <p>Local guide · no AI service connected</p>
              </div>
              <button
                type="button"
                aria-label="Close Mira Assistant"
                onClick={close}
              >
                <MaterialIcon icon="close" />
              </button>
            </div>
            <div className="curator-panel-body">
              <div
                className="curator-privacy-note"
                id="curator-assistant-boundary"
              >
                <MaterialIcon icon="shield" />
                <p>
                  General Mirabelle help only. Images and exam details are never
                  sent to this guide. Please leave out patient information.
                </p>
              </div>
              <div className="curator-intro">
                <h3>A little help, right where you work.</h3>
                <p>
                  Ask how something works, find a control, or follow a
                  click-by-click guide.
                </p>
              </div>
              <div
                className="curator-quick-topics"
                aria-label="Common help topics"
              >
                {QUICK_TOPICS.map((id) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => ask(id)}
                    disabled={busy}
                  >
                    {getAssistantTopic(id).label}
                  </button>
                ))}
              </div>
              <form
                className="curator-question-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (busy || !inputRef.current.value.trim()) return;
                  // Raw input is transient and never becomes agent context,
                  // conversation history, a DOM label, a log, or a request.
                  const topicId = resolveAssistantQuestion(
                    inputRef.current.value,
                  );
                  ask(topicId);
                }}
              >
                <label htmlFor="curator-question">
                  What would you like to do?
                </label>
                <div>
                  <textarea
                    id="curator-question"
                    ref={inputRef}
                    rows={2}
                    maxLength={500}
                    placeholder="Try “Where is the PHI check?”"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    disabled={busy}
                    onChange={(event) =>
                      setHasQuestion(Boolean(event.target.value.trim()))
                    }
                    onKeyDown={(event) => {
                      if (
                        event.key === "Enter" &&
                        !event.shiftKey &&
                        !event.nativeEvent.isComposing
                      ) {
                        event.preventDefault();
                        event.currentTarget.form.requestSubmit();
                      }
                    }}
                  />
                  <button
                    type="submit"
                    aria-label="Find help"
                    disabled={busy || !hasQuestion}
                  >
                    <MaterialIcon icon="arrow_upward" />
                  </button>
                </div>
                <small>
                  Matched locally to documented help. Questions are cleared
                  after use.
                </small>
              </form>
              <article
                className="curator-answer"
                aria-live="polite"
                aria-busy={busy}
              >
                <span className="curator-answer-eyebrow">
                  {busy ? "Finding help…" : "MIRABELLE GUIDE"}
                </span>
                <h3>{topic.label}</h3>
                <p>{topic.answer}</p>
                {topic.steps.length > 0 && (
                  <>
                    <button
                      className="curator-primary curator-show-me"
                      type="button"
                      onClick={() => startGuide(topic)}
                    >
                      <MaterialIcon icon="ads_click" /> Show me on screen
                    </button>
                    <ol className="curator-steps">
                      {topic.steps.map((step, index) => (
                        <li key={`${step.target}-${index}`}>
                          <button
                            type="button"
                            onClick={() => startGuide(topic, index)}
                          >
                            <span>{step.label}</span>
                            <MaterialIcon icon="arrow_outward" />
                          </button>
                        </li>
                      ))}
                    </ol>
                  </>
                )}
                <div className="curator-related" aria-label="Related help">
                  {topic.related.map((id) => (
                    <button
                      type="button"
                      key={id}
                      onClick={() => ask(id)}
                      disabled={busy}
                    >
                      {getAssistantTopic(id).label}
                    </button>
                  ))}
                </div>
              </article>
              <details className="curator-directory">
                <summary>Browse all help topics</summary>
                <div>
                  {ASSISTANT_TOPICS.map(({ id, label }) => (
                    <button
                      type="button"
                      key={id}
                      onClick={() => ask(id)}
                      disabled={busy}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </details>
              <details className="curator-directory">
                <summary>Find a workflow on home</summary>
                <p>
                  These cards contain examples. For assigned work, use your
                  worklist link.
                </p>
                <div>
                  {WORKFLOWS.map(([target, label]) => (
                    <button
                      type="button"
                      key={target}
                      onClick={() =>
                        startGuide({
                          id: target,
                          steps: [
                            {
                              target,
                              label,
                              explanation:
                                "The outlined card lists this workflow's examples. Choose one to explore, or use your assigned worklist link for your own curation task.",
                            },
                          ],
                        })
                      }
                    >
                      {label}
                      <MaterialIcon icon="arrow_outward" />
                    </button>
                  ))}
                </div>
              </details>
              <button
                className="curator-privacy-link"
                type="button"
                onClick={() => ask("privacy")}
                disabled={busy}
              >
                <MaterialIcon icon="lock" /> How privacy works
              </button>
            </div>
            <div
              className="curator-window-resize"
              role="slider"
              tabIndex={0}
              aria-label="Message box size"
              aria-valuemin={Math.min(300, windowRect.maxWidth)}
              aria-valuemax={windowRect.maxWidth}
              aria-valuenow={windowRect.width}
              aria-valuetext={`${Math.round(windowRect.width)} by ${Math.round(windowRect.height)} pixels`}
              title="Drag to resize messages. Arrow keys change width and height."
              onPointerDown={beginWindowResize}
              onPointerMove={moveWindowResize}
              onPointerUp={endWindowResize}
              onPointerCancel={endWindowResize}
              onLostPointerCapture={endWindowResize}
              onClick={(event) => {
                event.stopPropagation();
                event.preventDefault();
              }}
              onKeyDown={(event) => {
                stopKey(event);
                const steps = {
                  ArrowLeft: [-20, 0],
                  ArrowRight: [20, 0],
                  ArrowUp: [0, -20],
                  ArrowDown: [0, 20],
                };
                if (Object.hasOwn(steps, event.key)) {
                  event.preventDefault();
                  const [dx, dy] = steps[event.key];
                  setWindowSize(
                    resizeAssistantWindow(
                      windowRect,
                      windowRect.width + dx,
                      windowRect.height + dy,
                    ),
                  );
                } else if (event.key === "Escape") close();
              }}
              onKeyUp={stopKey}
              onKeyPress={stopKey}
            >
              <svg viewBox="0 0 12 12" aria-hidden="true" focusable="false">
                <path d="M3 9 9 3M7 9l2-2" />
              </svg>
            </div>
          </section>
        </>
      )}
      {guide && (
        <Guide
          key={`${guide.topic.id}-${guide.initialStep}`}
          {...guide}
          navigationExpected={navigationExpected}
          onStop={endGuide}
          onHelp={launch}
        />
      )}
    </div>
  );
}
