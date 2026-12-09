import { useRef } from "react";

/**
 * Lets a dialog be dragged by its header and made a bit smaller or larger
 * from its bottom-right corner (DialogResizeGrip).
 *
 * The move goes in the dialog's inline `translate`, apart from `transform`, so
 * its own centring and pop-in animation keep working. Everything is written
 * straight onto the element, not through React state, so a drag doesn't
 * re-render the dialog's contents. The dialogs mount afresh on every open, so
 * each opens where and how big its CSS says.
 */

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

/** How far the dialog may move each way and stay inside the window. */
function moveLimits(rect) {
  return {
    minX: Math.min(0, SCREEN_GAP_PX - rect.left),
    maxX: Math.max(0, window.innerWidth - SCREEN_GAP_PX - rect.right),
    minY: Math.min(0, SCREEN_GAP_PX - rect.top),
    maxY: Math.max(0, window.innerHeight - SCREEN_GAP_PX - rect.bottom),
  };
}

function startMove(dialog, event) {
  const rect = dialog.getBoundingClientRect();
  return {
    pointerX: event.clientX,
    pointerY: event.clientY,
    from: readTranslate(dialog),
    ...moveLimits(rect),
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

/** Pointer handlers that follow one press with `onStart` and `onMove`. */
function usePress(dialogRef, onStart, onMove, canStart = () => true) {
  const pressRef = useRef(null);
  const letGo = () => {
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
 * @returns {{ dragProps: object, gripProps: object }} `dragProps` go on the
 *   header the dialog is dragged by; `gripProps` on its DialogResizeGrip.
 */
export default function useMovableDialog(dialogRef) {
  const drag = usePress(
    dialogRef,
    startMove,
    applyMove,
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
  );

  return {
    dragProps: { ...drag, "data-dialog-drag": "" },
    gripProps: grip,
  };
}
