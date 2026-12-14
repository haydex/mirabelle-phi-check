import { useEffect, useLayoutEffect, useRef } from "react";

import { reopensAsLeft } from "@/lib/dialogMemory";
import { readSavedChoice, saveChoice } from "@/lib/savedChoice";

/**
 * Lets a dialog be dragged by its header and made a bit smaller or larger
 * from its bottom-right corner (DialogResizeGrip).
 *
 * The move goes in the dialog's inline `translate`, apart from `transform`, so
 * its own centring and pop-in animation keep working. Everything is written
 * straight onto the element, not through React state, so a drag doesn't
 * re-render the dialog's contents. Where each dialog was left and the size it
 * was given are kept in this browser by the dialog's name, so it opens there
 * again, pulled back inside the window if that has shrunk; with Appearance >
 * Reopen dialogs on Fresh it opens where its CSS puts it.
 */

// { [dialog name]: { x, y, width, height } }: the move in px from where its
// CSS puts it, and its CSS width and height once resized (null before).
const PLACES_KEY = "mirabelle.dialogs";

const SCREEN_GAP_PX = 8;
// "A bit" resizable: no smaller than this share of the size it opened at.
const SMALLEST_SHARE = 0.6;
// Pressing these in the header uses them; it doesn't start a drag.
const CONTROLS =
  "button, input, select, textarea, a, label, summary, [contenteditable='true']";

const openSizes = new WeakMap();

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

function readTranslate(element) {
  const [x, y] = element.style.translate.split(" ").map(parseFloat);
  return { x: x || 0, y: y || 0 };
}

function writeTranslate(element, { x, y }) {
  element.style.translate = `${x}px ${y}px`;
}

/**
 * How far the dialog may move each way and stay inside the window, its top
 * no higher than `top`.
 */
function moveLimits(rect, top) {
  return {
    minX: Math.min(0, SCREEN_GAP_PX - rect.left),
    maxX: Math.max(0, window.innerWidth - SCREEN_GAP_PX - rect.right),
    minY: Math.min(0, top - rect.top),
    maxY: Math.max(0, window.innerHeight - SCREEN_GAP_PX - rect.bottom),
  };
}

function startMove(dialog, event, top) {
  const rect = dialog.getBoundingClientRect();
  return {
    pointerX: event.clientX,
    pointerY: event.clientY,
    from: readTranslate(dialog),
    ...moveLimits(rect, top),
  };
}

function applyMove(dialog, press, event) {
  const dx = clamp(event.clientX - press.pointerX, press.minX, press.maxX);
  const dy = clamp(event.clientY - press.pointerY, press.minY, press.maxY);
  writeTranslate(dialog, { x: press.from.x + dx, y: press.from.y + dy });
}

function startResize(dialog, event, openSize) {
  const rect = dialog.getBoundingClientRect();
  const style = getComputedStyle(dialog);
  return {
    pointerX: event.clientX,
    pointerY: event.clientY,
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
    // CSS width/height may leave out padding and border (box-sizing).
    extraWidth: rect.width - parseFloat(style.width),
    extraHeight: rect.height - parseFloat(style.height),
    minWidth: openSize.width * SMALLEST_SHARE,
    minHeight: openSize.height * SMALLEST_SHARE,
    maxWidth: window.innerWidth - SCREEN_GAP_PX - rect.left,
    maxHeight: window.innerHeight - SCREEN_GAP_PX - rect.top,
  };
}

function applyResize(dialog, press, event) {
  const width = clamp(
    press.width + event.clientX - press.pointerX,
    press.minWidth,
    Math.max(press.minWidth, press.maxWidth),
  );
  const height = clamp(
    press.height + event.clientY - press.pointerY,
    press.minHeight,
    Math.max(press.minHeight, press.maxHeight),
  );
  dialog.style.maxWidth = "none";
  dialog.style.maxHeight = "none";
  dialog.style.width = `${width - press.extraWidth}px`;
  dialog.style.height = `${height - press.extraHeight}px`;
  keepTopLeft(dialog, press);
}

// The dialogs are centred, so a new size moves their top-left corner. Moving
// it back keeps the corner opposite the grip still, as in a desktop window.
function keepTopLeft(dialog, press) {
  const rect = dialog.getBoundingClientRect();
  const { x, y } = readTranslate(dialog);
  writeTranslate(dialog, {
    x: x + press.left - rect.left,
    y: y + press.top - rect.top,
  });
}

const isPlaces = (value) =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

function savePlace(name, dialog) {
  const { x, y } = readTranslate(dialog);
  saveChoice(PLACES_KEY, {
    ...readSavedChoice(PLACES_KEY, {}, isPlaces),
    [name]: {
      x,
      y,
      width: parseFloat(dialog.style.width) || null,
      height: parseFloat(dialog.style.height) || null,
    },
  });
}

/**
 * Moves `dialog` back inside the window where it sticks out, its top no
 * higher than `top`.
 */
function keepInWindow(dialog, top) {
  const rect = dialog.getBoundingClientRect();
  let dx = 0;
  let dy = 0;
  if (rect.right > window.innerWidth - SCREEN_GAP_PX) {
    dx = window.innerWidth - SCREEN_GAP_PX - rect.right;
  }
  if (rect.left + dx < SCREEN_GAP_PX) dx = SCREEN_GAP_PX - rect.left;
  if (rect.bottom > window.innerHeight - SCREEN_GAP_PX) {
    dy = window.innerHeight - SCREEN_GAP_PX - rect.bottom;
  }
  if (rect.top + dy < top) dy = top - rect.top;
  const { x, y } = readTranslate(dialog);
  writeTranslate(dialog, { x: x + dx, y: y + dy });
}

/** Puts `dialog` where it was left, at the size it was given. */
function restorePlace(dialog, place, top) {
  const { x, y, width, height } = place;
  if (Number.isFinite(width) && Number.isFinite(height)) {
    // A bit smaller or larger than the size it opens at, as on a resize.
    openSizes.set(dialog, {
      width: dialog.offsetWidth,
      height: dialog.offsetHeight,
    });
    dialog.style.maxWidth = "none";
    dialog.style.maxHeight = "none";
    dialog.style.width = `${Math.min(width, window.innerWidth - 2 * SCREEN_GAP_PX)}px`;
    dialog.style.height = `${Math.min(height, window.innerHeight - SCREEN_GAP_PX - top)}px`;
  }
  if (Number.isFinite(x) && Number.isFinite(y)) {
    writeTranslate(dialog, { x, y });
  }
  keepInWindow(dialog, top);
}

/**
 * Pointer handlers that follow one press with `onStart` and `onMove`, and
 * call `onEnd` when it is let go.
 */
function usePress(dialogRef, onStart, onMove, onEnd, canStart = () => true) {
  const pressRef = useRef(null);
  const letGo = () => {
    if (pressRef.current) onEnd(dialogRef.current);
    pressRef.current = null;
  };
  return {
    onPointerDown: (event) => {
      if (event.button !== 0 || !canStart(event)) return;
      // No text selection while dragging.
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      pressRef.current = onStart(dialogRef.current, event);
    },
    onPointerMove: (event) => {
      if (pressRef.current) onMove(dialogRef.current, pressRef.current, event);
    },
    onPointerUp: letGo,
    onPointerCancel: letGo,
  };
}

const isOnControl = (event) => Boolean(event.target.closest(CONTROLS));

/**
 * @param {React.RefObject<HTMLElement>} dialogRef
 * @param {string} name what its place is kept under, one name per dialog
 * @returns {{ dragProps: object, gripProps: object, keepInside: () => void }}
 *   `dragProps` go on the header the dialog is dragged by; `gripProps` on its
 *   DialogResizeGrip; `keepInside` moves it back inside the window after a
 *   change of size of its own, and remembers it there at that size.
 * @param {object} [options]
 * @param {() => number} [options.topLimit] the highest its top may go, in
 *   pixels from the window's top, asked at each move: for a window that
 *   floats under the header rather than over it (FloatingPreview)
 */
export default function useMovableDialog(
  dialogRef,
  name,
  { topLimit = () => SCREEN_GAP_PX } = {},
) {
  const placedRef = useRef(null);
  const placeOnce = () => {
    const dialog = dialogRef.current;
    if (!dialog || dialog === placedRef.current) return;
    // Not laid out yet: a <dialog> is once its own effect has shown it.
    if (dialog.getClientRects().length === 0) return;
    placedRef.current = dialog;
    const place = readSavedChoice(PLACES_KEY, {}, isPlaces)[name];
    if (place && reopensAsLeft()) restorePlace(dialog, place, topLimit());
  };
  // After every render, as some dialogs come and go inside a component that
  // stays mounted. Before paint where it can be, else just after.
  useLayoutEffect(() => {
    placeOnce();
  });
  useEffect(() => {
    placeOnce();
  });

  const remember = (dialog) => {
    if (dialog) savePlace(name, dialog);
  };
  const drag = usePress(
    dialogRef,
    (dialog, event) => startMove(dialog, event, topLimit()),
    applyMove,
    remember,
    (event) => !isOnControl(event),
  );
  const grip = usePress(
    dialogRef,
    (dialog, event) => {
      // Measured on the first resize, before any change: the size it opened
      // at. Keyed by element, as some dialogs stay mounted between opens.
      if (!openSizes.has(dialog)) {
        openSizes.set(dialog, dialog.getBoundingClientRect());
      }
      return startResize(dialog, event, openSizes.get(dialog));
    },
    applyResize,
    remember,
  );

  return {
    dragProps: { ...drag, "data-dialog-drag": "" },
    gripProps: grip,
    keepInside: () => {
      const dialog = dialogRef.current;
      if (!dialog) return;
      keepInWindow(dialog, topLimit());
      remember(dialog);
    },
  };
}
