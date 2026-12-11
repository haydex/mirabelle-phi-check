import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import MaterialIcon from "@/components/MaterialIcon";
import { setBlackingOut, usePhiSnapshot } from "@/features/phi";
import { messages } from "@/lib/messages";
import { useNotifyWhenShown } from "@/lib/notificationLog";
import { notify } from "@/lib/notify";
import { isOneOf, useSavedChoice } from "@/lib/savedChoice";

import { HANDLES } from "./boxGeometry";
import {
  captureThisTab,
  NotThisTabError,
  PageWontSettleError,
} from "./captureThisTab";
import { holdScrollPositions } from "./holdScrollPositions";
import { usePageTextScan } from "./pageTextScan";
import SafeShotBar, { MODE_IDS } from "./SafeShotBar";
import { useBlackoutRemoval } from "./useBlackoutRemoval";
import { usePageBoxes } from "./usePageBoxes";
import { usePictureBoxes } from "./usePictureBoxes";

import "./safeScreenshotMasks.css";
import "./SafeScreenshot.css";

const KEY_EVENTS = ["keydown", "keypress", "keyup"];
// The mode and box colour chosen last, kept for this browser. A colour of
// null follows the theme.
const MODE_STORAGE_KEY = "mirabelle.safeScreenshot.mode";
const BOX_COLOR_STORAGE_KEY = "mirabelle.safeScreenshot.boxColor";

const isBoxColor = (value) =>
  value === null ||
  (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value));
// Headers saying an exam's images are a photograph, a document or show the patient.
// Black-outs are for labels on scans, not for these.
const IMAGES_THAT_STAY_BLURRED = new Set([
  "risk:face-declared",
  "risk:photograph",
  "risk:document",
  "risk:slide-label",
  "risk:modality-XC",
  "risk:modality-ES",
  "risk:modality-DOC",
  "risk:modality-SR",
]);
// A head exam where the check couldn't place the face, so nothing would cover it.
const FACE_NOT_PLACED = "face:bodypart";

const text = messages.safeScreenshot;

// In Everything, why a pane's image can't be on show as it is. The check finding
// nothing means nothing until it's finished.
function whyImagesStayBlurred(
  { active, phase, scanFailed, findings },
  hasPanes,
) {
  if (!active) return hasPanes ? text.images.noCheck : null;
  if (phase === "empty") return null;
  if (phase === "failed" || scanFailed) return text.images.incomplete;
  if (phase !== "done") return text.images.waiting;
  if (findings.some(({ id }) => id === FACE_NOT_PLACED)) {
    return text.images.faceNotPlaced;
  }
  return findings.some(({ id }) => IMAGES_THAT_STAY_BLURRED.has(id))
    ? text.images.declared
    : null;
}

function messageForCaptureError(error) {
  if (error instanceof NotThisTabError) return text.noTabCapture;
  if (error instanceof PageWontSettleError) return text.wontSettle;
  if (error.name === "NotAllowedError") return text.declined;
  if (error.name === "InvalidStateError") return text.clickToCapture;
  console.error("[SafeScreenshot] couldn't take the screenshot", error);
  return text.failed;
}

// Only the time. An exam's number would go wherever the file does.
function screenshotFileName() {
  const stamp = new Date()
    .toISOString()
    .slice(0, 19)
    .replaceAll(/[-:]/g, "")
    .replace("T", "-");
  return `mirabelle-screenshot-${stamp}.png`;
}

function downloadPng(url) {
  const link = document.createElement("a");
  link.href = url;
  link.download = screenshotFileName();
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

// The theme's accent as #rrggbb, drawn over black first. A see-through theme colour
// must not make a see-through box, and if it can't be read the box stays black.
function themeBoxColor() {
  const accent = getComputedStyle(document.documentElement)
    .getPropertyValue("--ui-accent")
    .trim();
  const context = Object.assign(document.createElement("canvas"), {
    width: 1,
    height: 1,
  }).getContext("2d");
  context.fillStyle = "#000";
  context.fillRect(0, 0, 1, 1);
  context.fillStyle = accent;
  context.fillRect(0, 0, 1, 1);
  const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
  const hex = [red, green, blue].map((part) =>
    part.toString(16).padStart(2, "0"),
  );
  return `#${hex.join("")}`;
}

// Cmd on a Mac and Ctrl elsewhere. Either works on both: Ctrl+Z means nothing else
// here, and Y and Shift+Z are the two habits people have for redo.
function shortcutFor({ key, metaKey, ctrlKey, shiftKey, altKey }) {
  if (!(metaKey || ctrlKey) || altKey) return null;
  const letter = key.toLowerCase();
  if (letter === "z") return shiftKey ? "redo" : "undo";
  if (shiftKey) return null;
  if (letter === "y") return "redo";
  return letter === "c" ? "copy" : null;
}

// Started straight from the press, while the browser still counts it as one, and
// given the picture when that's ready. Says whether it worked instead of throwing,
// so a failed copy can't lose the picture.
async function copyPictureWhenReady(png) {
  // Whoever's waiting for the picture is the one who reports not getting it.
  png.catch(() => {});
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
    return true;
  } catch (error) {
    console.warn("[SafeScreenshot] couldn't copy the picture", error);
    return false;
  }
}

// Every box edit on the page, each of which knows how to reverse itself. A new edit
// ends the way forward, because what was undone no longer follows from it.
function useEditHistory() {
  const [undoSteps, setUndoSteps] = useState([]);
  const [redoSteps, setRedoSteps] = useState([]);

  const remember = (step) => {
    setUndoSteps((steps) => [...steps, step]);
    setRedoSteps([]);
  };

  const undo = () => {
    const step = undoSteps.at(-1);
    if (!step) return;
    step.undo();
    setUndoSteps(undoSteps.slice(0, -1));
    setRedoSteps([...redoSteps, step]);
  };

  const redo = () => {
    const step = redoSteps.at(-1);
    if (!step) return;
    step.redo();
    setRedoSteps(redoSteps.slice(0, -1));
    setUndoSteps([...undoSteps, step]);
  };

  return {
    remember,
    undo,
    redo,
    canUndo: undoSteps.length > 0,
    canRedo: redoSteps.length > 0,
  };
}

// Puts the page behind its masks, and freezes it: a click or a shortcut mustn't
// reach Good or Accept on an exam nobody can see, or show what's behind a mask.
function useFrozenMaskedPage({
  mode,
  panesBlurred,
  boxesHidden,
  boxColor,
  onKeyDown,
}) {
  const keyDownRef = useRef(onKeyDown);
  useLayoutEffect(() => {
    keyDownRef.current = onKeyDown;
  });

  useLayoutEffect(() => {
    const page = document.documentElement;
    const app = document.getElementById("root");
    const previousFocus = document.activeElement;
    // Before the masks go on, so it's the page as the curator left it.
    const letGoOfScroll = holdScrollPositions(app);
    app.inert = true;
    setBlackingOut(true);
    // The app's shortcuts listen on the document. Stopping a key on its way down
    // keeps it from them, and the browser still does its usual thing with it.
    const keepKeyFromApp = (event) => {
      event.stopPropagation();
      if (event.type === "keydown") keyDownRef.current(event);
    };
    KEY_EVENTS.forEach((type) =>
      window.addEventListener(type, keepKeyFromApp, true),
    );
    return () => {
      KEY_EVENTS.forEach((type) =>
        window.removeEventListener(type, keepKeyFromApp, true),
      );
      setBlackingOut(false);
      app.inert = false;
      delete page.dataset.safeShot;
      delete page.dataset.safeShotCapturing;
      page.removeAttribute("data-safe-shot-panes-blurred");
      page.removeAttribute("data-safe-shot-boxes-hidden");
      page.style.removeProperty("--safe-shot-box-color");
      letGoOfScroll();
      if (previousFocus?.isConnected) {
        previousFocus.focus({ preventScroll: true });
      }
    };
  }, []);

  useLayoutEffect(() => {
    const page = document.documentElement;
    page.dataset.safeShot = mode;
    page.toggleAttribute("data-safe-shot-panes-blurred", panesBlurred);
    page.toggleAttribute("data-safe-shot-boxes-hidden", boxesHidden);
    page.style.setProperty("--safe-shot-box-color", boxColor);
  }, [mode, panesBlurred, boxesHidden, boxColor]);
}

function ReviewDialog({ picture, boxColor, boxesRef, onBack, onDone }) {
  const { needsConfirmation, note } = picture;
  const [confirmed, setConfirmed] = useState(!needsConfirmation);
  const [wasAskedToConfirm, setWasAskedToConfirm] = useState(false);
  const [problem, setProblem] = useState(note ?? null);
  useNotifyWhenShown(problem);
  const boxes = usePictureBoxes(picture.blob, boxColor, (error) => {
    console.error("[SafeScreenshot] couldn't open the picture", error);
    setProblem(text.pictureFailed);
  });
  const { canvasRef, isReady, handlers, exportPng } = boxes;
  const canShare = confirmed && isReady;

  const copyFromKeyboard = () => {
    if (canShare) handleCopy();
    else if (!confirmed) setWasAskedToConfirm(true);
  };

  // The keys are heard up in SafeShotMode, for the page and this alike.
  useLayoutEffect(() => {
    boxesRef.current = { ...boxes, copy: copyFromKeyboard };
    return () => {
      boxesRef.current = null;
    };
  });

  const handleCopy = async () => {
    try {
      // Given as a promise, so the browser still counts this as part of the click.
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": exportPng() }),
      ]);
      onDone(text.copied);
    } catch (error) {
      console.warn("[SafeScreenshot] couldn't copy the picture", error);
      setProblem(text.copyFailed);
    }
  };

  const handleSave = async () => {
    try {
      const url = URL.createObjectURL(await exportPng());
      downloadPng(url);
      URL.revokeObjectURL(url);
      onDone(text.saved);
    } catch (error) {
      console.error("[SafeScreenshot] couldn't save the picture", error);
      setProblem(text.saveFailed);
    }
  };

  return (
    <div className="safe-shot-backdrop">
      <div
        className="safe-shot-review"
        role="dialog"
        aria-modal="true"
        aria-labelledby="safe-shot-review-title"
      >
        <h2 id="safe-shot-review-title">{text.reviewTitle}</h2>
        <p className="safe-shot-note">{text.reviewBody}</p>
        <div className="safe-shot-review-toolbar">
          <MaterialIcon icon="rectangle" />
          <p>{text.reviewDraw}</p>
          <button
            type="button"
            className="safe-shot-tool"
            disabled={!boxes.hasSelection}
            onClick={boxes.deleteSelected}
          >
            <MaterialIcon icon="delete" />
            {text.deleteBox}
          </button>
          <button
            type="button"
            className="safe-shot-tool"
            disabled={!boxes.canUndo}
            onClick={boxes.undo}
          >
            <MaterialIcon icon="undo" />
            {text.undo}
          </button>
          <button
            type="button"
            className="safe-shot-tool"
            disabled={!boxes.canRedo}
            onClick={boxes.redo}
          >
            <MaterialIcon icon="redo" />
            {text.redo}
          </button>
        </div>
        <canvas
          className="safe-shot-review-picture"
          ref={canvasRef}
          {...handlers}
        />
        {problem && (
          <p className="safe-shot-note is-warning" role="alert">
            {problem}
          </p>
        )}
        {wasAskedToConfirm && !confirmed && (
          <p className="safe-shot-note is-warning" role="alert">
            {text.confirmBeforeCopy}
          </p>
        )}
        <div className="safe-shot-review-footer">
          {needsConfirmation && (
            <label className="safe-shot-check">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
              />
              {text.reviewConfirm}
            </label>
          )}
          <div className="safe-shot-review-actions">
            <button type="button" onClick={onBack} autoFocus>
              <MaterialIcon icon="arrow_back" />
              {text.reviewBack}
            </button>
            <button
              type="button"
              title={text.copyKeys}
              disabled={!canShare}
              onClick={handleCopy}
            >
              <MaterialIcon icon="content_copy" />
              {text.reviewCopy}
            </button>
            <button
              type="button"
              className="safe-shot-primary"
              disabled={!canShare}
              onClick={handleSave}
            >
              <MaterialIcon icon="download" />
              {text.reviewSave}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function notesFor({
  problem,
  boxesHidden,
  mode,
  tool,
  reasonImagesBlurred,
  has3dView,
}) {
  if (problem) return [{ note: problem, icon: "error", isWarning: true }];
  if (boxesHidden) {
    return [
      { note: text.boxesHiddenNote, icon: "visibility_off", isWarning: true },
    ];
  }
  const isChecking = mode !== "hidden";
  const notes = [
    { note: text.toolHints[tool], icon: "touch_app", isHint: true },
    {
      note: text.notes[mode],
      icon: isChecking ? "warning" : "info",
      isWarning: isChecking,
      isHint: true,
    },
  ];
  if (mode === "everything") {
    const extra =
      reasonImagesBlurred ?? (has3dView ? text.images.faceIn3d : null);
    if (extra) notes.push({ note: extra, icon: "info" });
  }
  return notes;
}

// Boxes the curator can edit. On the page, so they're in the picture.
function PageBoxes({
  boxes,
  selectedId,
  setBoxElement,
  boxHandlers,
  pressHandle,
}) {
  return (
    <div className="safe-shot-boxes">
      {boxes.map((box) => (
        <div
          key={box.id}
          className={`safe-shot-box${box.id === selectedId ? " is-selected" : ""}`}
          ref={(element) => setBoxElement(box.id, element)}
          {...boxHandlers(box)}
        >
          {box.id === selectedId &&
            HANDLES.map((handle) => (
              <span
                key={handle}
                className="safe-shot-handle"
                data-handle={handle}
                onPointerDown={(event) => pressHandle(event, box, handle)}
              />
            ))}
        </div>
      ))}
    </div>
  );
}

function SafeShotMode({ onExit }) {
  const snapshot = usePhiSnapshot();
  usePageTextScan(snapshot.findings);
  const [mode, setMode] = useSavedChoice(
    MODE_STORAGE_KEY,
    "everything",
    isOneOf(MODE_IDS),
  );
  const [boxesHidden, setBoxesHidden] = useState(false);
  const [themeColor] = useState(themeBoxColor);
  const [chosenColor, setChosenColor] = useSavedChoice(
    BOX_COLOR_STORAGE_KEY,
    null,
    isBoxColor,
  );
  const boxColor = chosenColor ?? themeColor;
  const [problem, setProblem] = useState(null);
  useNotifyWhenShown(problem);
  // "asking" while the browser asks, which can be left. "capturing" from its yes
  // until the picture's taken, when nothing can change or close.
  const [capture, setCapture] = useState("idle");
  const [picture, setPicture] = useState(null);
  const [chosenTool, setChosenTool] = useState("draw");
  // Only Everything has automatic black-outs to edit.
  const tool = mode === "everything" ? chosenTool : "draw";
  const pageHistory = useEditHistory();
  const liftBlackoutsAt = useBlackoutRemoval();
  const pageBoxes = usePageBoxes(pageHistory.remember, {
    canDraw: tool === "draw",
    liftBlackoutsAt,
  });
  const reviewBoxesRef = useRef(null);
  // The page is frozen, so what's on it now is what's on it until this closes.
  const [{ hasPanes, has3dView }] = useState(() => ({
    hasPanes: document.querySelector(".viewport") !== null,
    has3dView: document.querySelector(".phi-3d-svg") !== null,
  }));
  const askingRef = useRef(null);
  useEffect(() => () => askingRef.current?.abort(), []);

  const reasonImagesBlurred =
    mode === "everything" ? whyImagesStayBlurred(snapshot, hasPanes) : null;
  const modeRef = useRef(mode);
  useLayoutEffect(() => {
    modeRef.current = mode;
  });

  const discardPicture = () => setPicture(null);

  useFrozenMaskedPage({
    mode,
    panesBlurred: Boolean(reasonImagesBlurred),
    boxesHidden,
    boxColor,
    onKeyDown: (event) => {
      const { key } = event;
      const shortcut = shortcutFor(event);
      // Even with nothing to do: Cmd+Y would open the browser's history, and Cmd+C
      // would copy any text that was selected before the page froze.
      if (shortcut) event.preventDefault();
      if (capture === "capturing") return;
      const boxesInUse = reviewBoxesRef.current ?? {
        ...pageBoxes,
        ...pageHistory,
      };
      if (shortcut === "copy") {
        if (!event.repeat && !boxesInUse.isMidGesture()) copyFromKeyboard();
        return;
      }
      if (shortcut) {
        // While they're hidden, an edit would change what can't be seen.
        if (!boxesHidden && !boxesInUse.isMidGesture()) {
          boxesInUse[shortcut]();
        }
        return;
      }
      if (key === "Delete" || key === "Backspace") boxesInUse.deleteSelected();
      if (key !== "Escape") return;
      if (boxesInUse.hasSelection) boxesInUse.deselect();
      else if (picture) discardPicture();
      else if (tool === "edit") setChosenTool("draw");
      else onExit();
    },
  });

  const toggleBoxes = () => {
    pageBoxes.deselect();
    setBoxesHidden((hidden) => !hidden);
  };

  const capturePicture = async () => {
    setBoxesHidden(false);
    setProblem(null);
    setCapture("asking");
    const page = document.documentElement;
    const asking = new AbortController();
    askingRef.current = asking;
    let needsConfirmation = true;
    try {
      const blob = await captureThisTab({
        signal: asking.signal,
        onGranted: () => {
          setCapture("capturing");
          page.dataset.safeShotCapturing = "";
          needsConfirmation = modeRef.current !== "hidden";
        },
      });
      return { blob, needsConfirmation };
    } finally {
      delete page.dataset.safeShotCapturing;
      setCapture("idle");
    }
  };

  const reportCaptureProblem = (error) => {
    if (error.name !== "AbortError") setProblem(messageForCaptureError(error));
  };

  const handleDone = (message) => {
    discardPicture();
    onExit();
    notify.success(message);
  };

  const handleTake = async () => {
    try {
      setPicture(await capturePicture());
    } catch (error) {
      reportCaptureProblem(error);
    }
  };

  // Straight to the clipboard, with no review. If the clipboard says no, the review
  // opens instead, so the picture isn't lost.
  const handleQuickCopy = async () => {
    const capturing = capturePicture();
    const copying = copyPictureWhenReady(capturing.then(({ blob }) => blob));
    try {
      const captured = await capturing;
      if (await copying) {
        handleDone(
          captured.needsConfirmation ? text.copiedUnchecked : text.copied,
        );
      } else {
        setPicture({ ...captured, note: text.quickCopyFailed });
      }
    } catch (error) {
      reportCaptureProblem(error);
    }
  };

  const copyFromKeyboard = () => {
    if (reviewBoxesRef.current) reviewBoxesRef.current.copy();
    else if (capture === "idle") handleQuickCopy();
  };

  return createPortal(
    <>
      <PageBoxes
        boxes={pageBoxes.boxes}
        selectedId={pageBoxes.selectedId}
        setBoxElement={pageBoxes.setBoxElement}
        boxHandlers={pageBoxes.boxHandlers}
        pressHandle={pageBoxes.pressHandle}
      />
      <div className="safe-shot-ui">
        {!boxesHidden && (
          <div
            className={
              tool === "draw" ? "safe-shot-draw-layer" : "safe-shot-edit-layer"
            }
            {...pageBoxes.pageHandlers}
          />
        )}
        {pageBoxes.boxBeingDrawn && (
          <div className="safe-shot-draft" style={pageBoxes.boxBeingDrawn} />
        )}
        <SafeShotBar
          mode={mode}
          onModeChange={setMode}
          tool={tool}
          onToolChange={setChosenTool}
          canDelete={pageBoxes.hasSelection}
          onDelete={pageBoxes.deleteSelected}
          canUndo={pageHistory.canUndo && !boxesHidden}
          onUndo={pageHistory.undo}
          canRedo={pageHistory.canRedo && !boxesHidden}
          onRedo={pageHistory.redo}
          boxesHidden={boxesHidden}
          canToggleBoxes={capture === "idle"}
          onToggleBoxes={toggleBoxes}
          boxColor={boxColor}
          isThemeColor={chosenColor === null}
          onBoxColorChange={setChosenColor}
          onMatchTheme={() => setChosenColor(null)}
          notes={notesFor({
            problem,
            boxesHidden,
            mode,
            tool,
            reasonImagesBlurred,
            has3dView,
          })}
          inert={capture === "capturing" || Boolean(picture)}
          canTake={capture === "idle"}
          onTake={handleTake}
          onQuickCopy={handleQuickCopy}
          onExit={onExit}
        />
        {picture && (
          <ReviewDialog
            picture={picture}
            boxColor={boxColor}
            boxesRef={reviewBoxesRef}
            onBack={discardPicture}
            onDone={handleDone}
          />
        )}
      </div>
    </>,
    document.body,
  );
}

/**
 * The header's camera button, and everything it opens: a page with its PHI hidden,
 * a picture of it, and a look at that picture before it goes anywhere.
 */
export default function SafeScreenshot() {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="safe-shot-trigger"
        data-curator-target="safe-screenshot"
        title={text.buttonTitle}
        aria-label={text.title}
        onClick={() => setIsOpen(true)}
      >
        <MaterialIcon icon="photo_camera" />
      </button>
      {isOpen && <SafeShotMode onExit={() => setIsOpen(false)} />}
    </>
  );
}
