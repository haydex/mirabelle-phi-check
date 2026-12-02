/**
 * Black boxes on the page, before its picture is taken, which can be drawn, moved,
 * resized and deleted.
 *
 * The page can move after they're drawn: the browser's sharing bar makes it shorter
 * and panes redraw at a new size. So each corner of a box is tied to what's under
 * it, in world coordinates on an image pane and relative to the element anywhere
 * else, and the box follows. Left where it was drawn, it could slide off its target.
 */

import { useLayoutEffect, useRef, useState } from "react";

import { viewportOfElement } from "@/engine";

import { editedRect } from "./boxGeometry";

// A press that moves less than this is a click, not a drag.
const MIN_DRAG_PX = 4;
const MIN_BOX_PX = 8;

// The page is inert while it's frozen, and inert elements can't be hit. This is one
// synchronous look, so nothing gets a chance to reach the page.
function appElementAt(x, y) {
  const app = document.getElementById("root");
  app.inert = false;
  const element = document
    .elementsFromPoint(x, y)
    .find((found) => found !== app && app.contains(found));
  app.inert = true;
  return element ?? app;
}

function viewportHolding(element) {
  const pane = element.closest(".viewport");
  // Cornerstone's pane or Mirabelle's own.
  return pane ? viewportOfElement(pane) : undefined;
}

function anchorAt(x, y) {
  const element = appElementAt(x, y);
  const viewport = viewportHolding(element);
  if (viewport) {
    const canvas = viewport.canvas.getBoundingClientRect();
    const world = viewport.canvasToWorld([x - canvas.left, y - canvas.top]);
    return { viewport, world };
  }
  const rect = element.getBoundingClientRect();
  return { element, offsetX: x - rect.left, offsetY: y - rect.top };
}

function pointOf({ viewport, world, element, offsetX, offsetY }) {
  if (viewport) {
    const canvas = viewport.canvas.getBoundingClientRect();
    const [x, y] = viewport.worldToCanvas(world);
    return { x: canvas.left + x, y: canvas.top + y };
  }
  const rect = element.getBoundingClientRect();
  return { x: rect.left + offsetX, y: rect.top + offsetY };
}

// Rounded outwards, so a box never leaves a sliver of what it was drawn over.
function rectBetween(a, b) {
  const left = Math.floor(Math.min(a.x, b.x));
  const top = Math.floor(Math.min(a.y, b.y));
  return {
    left,
    top,
    width: Math.ceil(Math.max(a.x, b.x)) - left,
    height: Math.ceil(Math.max(a.y, b.y)) - top,
  };
}

function placeBox(element, { left, top, right, bottom }) {
  const placed = rectBetween({ x: left, y: top }, { x: right, y: bottom });
  element.style.left = `${placed.left}px`;
  element.style.top = `${placed.top}px`;
  element.style.width = `${placed.width}px`;
  element.style.height = `${placed.height}px`;
}

// Where a box is on screen now, from what its corners are tied to.
function currentRect({ from, to }) {
  const a = pointOf(from);
  const b = pointOf(to);
  return {
    left: Math.min(a.x, b.x),
    top: Math.min(a.y, b.y),
    right: Math.max(a.x, b.x),
    bottom: Math.max(a.y, b.y),
  };
}

const cornersOf = ({ left, top, right, bottom }) => ({
  from: anchorAt(left, top),
  to: anchorAt(right, bottom),
});

const windowBounds = () => ({
  left: 0,
  top: 0,
  right: window.innerWidth,
  bottom: window.innerHeight,
});

const pointerPoint = ({ clientX, clientY }) => ({
  x: Math.min(Math.max(clientX, 0), window.innerWidth),
  y: Math.min(Math.max(clientY, 0), window.innerHeight),
});

const hasMoved = (from, to) =>
  Math.hypot(to.x - from.x, to.y - from.y) >= MIN_DRAG_PX;

/**
 * @param {(edit: {undo: () => void, redo: () => void}) => void} onEdit told how to
 *   undo and redo each change
 * @param {object} options
 * @param {boolean} options.canDraw whether a drag on the page draws a box
 * @param {(x: number, y: number) => object | null} options.liftBlackoutsAt when not
 *   drawing, what a press on the page takes to edit: see useBlackoutRemoval
 * @returns {object} the boxes, handlers for the page, each box and each handle, and
 *   the selection controls
 */
export function usePageBoxes(onEdit, { canDraw, liftBlackoutsAt }) {
  const [boxes, setBoxes] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [boxBeingDrawn, setBoxBeingDrawn] = useState(null);
  const gestureRef = useRef(null);
  const nextIdRef = useRef(1);
  const elementsRef = useRef(new Map());

  const selectedBox = boxes.find(({ id }) => id === selectedId) ?? null;

  // Every frame, because anything can move a page: a resize, a redraw, a mask.
  useLayoutEffect(() => {
    if (boxes.length === 0) return undefined;
    let frame = 0;
    const followThePage = () => {
      boxes.forEach((box) => {
        const gesture = gestureRef.current;
        const isDragged = gesture?.box?.id === box.id && gesture.rect;
        placeBox(
          elementsRef.current.get(box.id),
          isDragged ? gesture.rect : currentRect(box),
        );
      });
      frame = requestAnimationFrame(followThePage);
    };
    followThePage();
    return () => cancelAnimationFrame(frame);
  }, [boxes]);

  const setBoxElement = (id, element) => {
    if (element) elementsRef.current.set(id, element);
    else elementsRef.current.delete(id);
  };

  const replaceBox = (box) => {
    setBoxes((current) =>
      current.map((each) => (each.id === box.id ? box : each)),
    );
  };

  const showBox = (box) => setBoxes((current) => [...current, box]);

  const hideBox = (box) => {
    setBoxes((current) => current.filter(({ id }) => id !== box.id));
  };

  // `lifted` is the automatic black-outs this box stands in for, if any.
  const addBox = (rect, lifted) => {
    const box = { id: nextIdRef.current++, ...cornersOf(rect) };
    showBox(box);
    setSelectedId(box.id);
    onEdit({
      undo: () => {
        hideBox(box);
        lifted?.putBack();
      },
      redo: () => {
        showBox(box);
        lifted?.liftAgain();
      },
    });
    return box;
  };

  const deleteSelected = () => {
    if (!selectedBox) return;
    const box = selectedBox;
    hideBox(box);
    setSelectedId(null);
    onEdit({ undo: () => showBox(box), redo: () => hideBox(box) });
  };

  const startGesture = (event, gesture) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    gestureRef.current = { ...gesture, press: pointerPoint(event) };
  };

  const startEditing = (event, box, grip) => {
    setSelectedId(box.id);
    startGesture(event, { box, grip, startRect: currentRect(box) });
  };

  const pressPage = (event) => {
    if (event.button !== 0) return;
    setSelectedId(null);
    if (canDraw) {
      startGesture(event, {});
      return;
    }
    const { x, y } = pointerPoint(event);
    const lifted = liftBlackoutsAt(x, y);
    if (lifted) startEditing(event, addBox(lifted.rect, lifted), "move");
  };

  const pressBox = (event, box) => {
    if (event.button === 0) startEditing(event, box, "move");
  };

  const pressHandle = (event, box, handle) => {
    event.stopPropagation();
    if (event.button === 0) startEditing(event, box, handle);
  };

  const followEdit = (gesture, point) => {
    const { press, startRect, grip } = gesture;
    gesture.rect = editedRect(
      startRect,
      grip,
      point.x - press.x,
      point.y - press.y,
      windowBounds(),
      MIN_BOX_PX,
    );
  };

  const onPointerMove = (event) => {
    const gesture = gestureRef.current;
    if (!gesture) return;
    const point = pointerPoint(event);
    const moved = hasMoved(gesture.press, point);
    if (gesture.box) {
      if (moved || gesture.rect) followEdit(gesture, point);
    } else {
      setBoxBeingDrawn(moved ? rectBetween(gesture.press, point) : null);
    }
  };

  const stopGesture = () => {
    gestureRef.current = null;
    setBoxBeingDrawn(null);
  };

  const finishEdit = ({ box, rect }) => {
    const edited = { ...box, ...cornersOf(rect) };
    replaceBox(edited);
    onEdit({ undo: () => replaceBox(box), redo: () => replaceBox(edited) });
  };

  const finishDrawing = (press, release) => {
    if (!hasMoved(press, release)) return;
    const { left, top, width, height } = rectBetween(press, release);
    addBox({ left, top, right: left + width, bottom: top + height });
  };

  const onPointerUp = (event) => {
    const gesture = gestureRef.current;
    if (!gesture) return;
    if (gesture.box) {
      if (gesture.rect) finishEdit(gesture);
    } else {
      finishDrawing(gesture.press, pointerPoint(event));
    }
    stopGesture();
  };

  const following = {
    onPointerMove,
    onPointerUp,
    onPointerCancel: stopGesture,
  };

  return {
    boxes,
    selectedId: selectedBox?.id ?? null,
    boxBeingDrawn,
    pageHandlers: { ...following, onPointerDown: pressPage },
    boxHandlers: (box) => ({
      ...following,
      onPointerDown: (event) => pressBox(event, box),
    }),
    pressHandle,
    setBoxElement,
    hasSelection: selectedBox !== null,
    deselect: () => setSelectedId(null),
    deleteSelected,
    isMidGesture: () => gestureRef.current !== null,
  };
}
