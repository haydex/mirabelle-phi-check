import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import MaterialIcon from "@/components/MaterialIcon";
import { setBlackingOut, usePhiSnapshot } from "@/features/phi";
import { messages } from "@/lib/messages";
import { notify } from "@/lib/notify";

import {
  captureThisTab,
  NotThisTabError,
  PageWontSettleError,
} from "./captureThisTab";
import { usePageTextScan } from "./pageTextScan";

import "./safeScreenshotMasks.css";
import "./SafeScreenshot.css";

const MODES = ["hidden", "blurred", "everything"];
const KEY_EVENTS = ["keydown", "keypress", "keyup"];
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

// Puts the page behind its masks, and freezes it: a click or a shortcut mustn't
// reach Good or Accept on an exam nobody can see, or show what's behind a mask.
function useFrozenMaskedPage({ mode, panesBlurred, blackOutEdges, onEscape }) {
  const escapeRef = useRef(onEscape);
  useLayoutEffect(() => {
    escapeRef.current = onEscape;
  });

  useLayoutEffect(() => {
    const page = document.documentElement;
    page.dataset.safeShot = mode;
    page.toggleAttribute("data-safe-shot-panes-blurred", panesBlurred);
    page.toggleAttribute("data-safe-shot-edges", blackOutEdges);
  }, [mode, panesBlurred, blackOutEdges]);

  useLayoutEffect(() => {
    const page = document.documentElement;
    const app = document.getElementById("root");
    const previousFocus = document.activeElement;
    app.inert = true;
    setBlackingOut(true);
    // The app's shortcuts listen on the document. Stopping a key on its way down
    // keeps it from them, and the browser still does its usual thing with it.
    const keepKeyFromApp = (event) => {
      event.stopPropagation();
      if (event.type === "keydown" && event.key === "Escape") {
        escapeRef.current();
      }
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
      page.removeAttribute("data-safe-shot-edges");
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, []);
}

function ModePicker({ mode, onChange }) {
  return (
    <div
      className="safe-shot-modes"
      role="radiogroup"
      aria-label={text.modesLabel}
    >
      {MODES.map((id) => (
        <label key={id} className="safe-shot-mode">
          <input
            type="radio"
            name="safe-shot-mode"
            value={id}
            checked={mode === id}
            onChange={() => onChange(id)}
          />
          <span>{text.modes[id]}</span>
        </label>
      ))}
    </div>
  );
}

function CheckboxOption({ label, checked, onChange }) {
  return (
    <label className="safe-shot-check">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      {label}
    </label>
  );
}

function ControlBar({
  mode,
  onModeChange,
  blackOutEdges,
  onBlackOutEdgesChange,
  notes,
  isWarning,
  inert,
  canTake,
  onTake,
  onExit,
}) {
  const takeRef = useRef(null);
  useEffect(() => {
    if (!inert) takeRef.current?.focus();
  }, [inert]);
  return (
    <div
      className="safe-shot-bar"
      role="dialog"
      aria-modal="true"
      aria-label={text.title}
      inert={inert}
    >
      <div className="safe-shot-bar-controls">
        <span className="safe-shot-title">
          <MaterialIcon icon="photo_camera" />
          {text.title}
        </span>
        <ModePicker mode={mode} onChange={onModeChange} />
        {mode === "everything" && (
          <CheckboxOption
            label={text.blackOutEdges}
            checked={blackOutEdges}
            onChange={onBlackOutEdgesChange}
          />
        )}
        <div className="safe-shot-actions">
          <button type="button" onClick={onExit}>
            {text.exit}
          </button>
          <button
            type="button"
            className="safe-shot-primary"
            ref={takeRef}
            disabled={!canTake}
            onClick={onTake}
          >
            {text.take}
          </button>
        </div>
      </div>
      <div role="status">
        {notes.map((note, index) => (
          <p
            key={note}
            className={`safe-shot-note${isWarning && index === 0 ? " is-warning" : ""}`}
          >
            {note}
          </p>
        ))}
      </div>
    </div>
  );
}

function ReviewDialog({ picture, onBack, onDone }) {
  const { needsConfirmation } = picture;
  const [confirmed, setConfirmed] = useState(!needsConfirmation);
  const [copyFailed, setCopyFailed] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": picture.blob }),
      ]);
      onDone(text.copied);
    } catch (error) {
      console.warn("[SafeScreenshot] couldn't copy the picture", error);
      setCopyFailed(true);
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
        <img className="safe-shot-review-picture" src={picture.url} alt="" />
        {copyFailed && (
          <p className="safe-shot-note is-warning" role="alert">
            {text.copyFailed}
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
              {text.reviewBack}
            </button>
            <button type="button" disabled={!confirmed} onClick={handleCopy}>
              {text.reviewCopy}
            </button>
            <button
              type="button"
              className="safe-shot-primary"
              disabled={!confirmed}
              onClick={() => {
                downloadPng(picture.url);
                onDone(text.saved);
              }}
            >
              {text.reviewSave}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function notesFor({ problem, mode, reasonImagesBlurred, has3dView }) {
  if (problem) return [problem];
  const notes = [text.notes[mode]];
  if (mode === "everything") {
    if (reasonImagesBlurred) notes.push(reasonImagesBlurred);
    else if (has3dView) notes.push(text.images.faceIn3d);
  }
  return notes;
}

function SafeShotMode({ onExit }) {
  const snapshot = usePhiSnapshot();
  usePageTextScan(snapshot.findings);
  const [mode, setMode] = useState("hidden");
  const [blackOutEdges, setBlackOutEdges] = useState(false);
  const [problem, setProblem] = useState(null);
  // "asking" while the browser asks, which can be left. "capturing" from its yes
  // until the picture's taken, when nothing can change or close.
  const [capture, setCapture] = useState("idle");
  const [picture, setPicture] = useState(null);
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

  const discardPicture = () => {
    if (picture) URL.revokeObjectURL(picture.url);
    setPicture(null);
  };

  useFrozenMaskedPage({
    mode,
    panesBlurred: Boolean(reasonImagesBlurred),
    blackOutEdges: mode === "everything" && blackOutEdges,
    onEscape: () => {
      if (capture === "capturing") return;
      if (picture) discardPicture();
      else onExit();
    },
  });

  const handleTake = async () => {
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
      setPicture({
        blob,
        url: URL.createObjectURL(blob),
        needsConfirmation,
      });
    } catch (error) {
      if (error.name === "AbortError") return;
      setProblem(messageForCaptureError(error));
    } finally {
      delete page.dataset.safeShotCapturing;
      setCapture("idle");
    }
  };

  const handleDone = (message) => {
    discardPicture();
    onExit();
    notify.success(message);
  };

  return createPortal(
    <div className="safe-shot-ui">
      <ControlBar
        mode={mode}
        onModeChange={setMode}
        blackOutEdges={blackOutEdges}
        onBlackOutEdgesChange={setBlackOutEdges}
        notes={notesFor({ problem, mode, reasonImagesBlurred, has3dView })}
        isWarning={Boolean(problem) || mode !== "hidden"}
        inert={capture === "capturing" || Boolean(picture)}
        canTake={capture === "idle"}
        onTake={handleTake}
        onExit={onExit}
      />
      {picture && (
        <ReviewDialog
          picture={picture}
          onBack={discardPicture}
          onDone={handleDone}
        />
      )}
    </div>,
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
