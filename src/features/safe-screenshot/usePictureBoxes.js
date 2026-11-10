/**
 * Black boxes on the captured picture, which can be drawn, moved, resized and
 * deleted. They're painted into the canvas that gets saved, so what's under one is
 * gone from the file.
 */

import { useEffect, useLayoutEffect, useRef, useState } from "react";

import {
  editedRect,
  handlePoint,
  HANDLES,
  rectContainsPoint,
} from "./boxGeometry";
import { canvasToPng } from "./captureThisTab";

// A press that moves less than this on screen is a click, not a drag.
const MIN_DRAG_CSS_PX = 4;
const MIN_BOX_CSS_PX = 8;
const HANDLE_CSS_PX = 10;
// A handle is easier to catch than it is to see.
const HANDLE_REACH_CSS_PX = 9;
const RESIZE_CURSORS = {
  nw: "nwse-resize",
  se: "nwse-resize",
  ne: "nesw-resize",
  sw: "nesw-resize",
  n: "ns-resize",
  s: "ns-resize",
  e: "ew-resize",
  w: "ew-resize",
};

const clamp = (value, max) => Math.min(Math.max(value, 0), max);

// How many of the picture's pixels one CSS pixel covers. The picture is letterboxed
// in its element by object-fit, and the window can resize, so it's worked out fresh.
function picturePixelsPerCssPixel(canvas) {
  return Math.max(
    canvas.width / canvas.clientWidth,
    canvas.height / canvas.clientHeight,
  );
}

// Where the pointer is in the picture's own pixels.
function picturePoint(canvas, { clientX, clientY }) {
  const element = canvas.getBoundingClientRect();
  const perCss = picturePixelsPerCssPixel(canvas);
  const left =
    element.left +
    canvas.clientLeft +
    (canvas.clientWidth - canvas.width / perCss) / 2;
  const top =
    element.top +
    canvas.clientTop +
    (canvas.clientHeight - canvas.height / perCss) / 2;
  return {
    x: clamp((clientX - left) * perCss, canvas.width),
    y: clamp((clientY - top) * perCss, canvas.height),
  };
}

// Rounded outwards, so a box never leaves a sliver of what it was drawn over.
const roundedOutwards = ({ left, top, right, bottom }) => ({
  left: Math.floor(left),
  top: Math.floor(top),
  right: Math.ceil(right),
  bottom: Math.ceil(bottom),
});

const rectBetween = (a, b) =>
  roundedOutwards({
    left: Math.min(a.x, b.x),
    top: Math.min(a.y, b.y),
    right: Math.max(a.x, b.x),
    bottom: Math.max(a.y, b.y),
  });

const movedEnough = (press, { clientX, clientY }) =>
  Math.hypot(clientX - press.clientX, clientY - press.clientY) >=
  MIN_DRAG_CSS_PX;

function handleAt(canvas, box, point) {
  const reach = HANDLE_REACH_CSS_PX * picturePixelsPerCssPixel(canvas);
  return HANDLES.find((handle) => {
    const { x, y } = handlePoint(box, handle);
    return Math.abs(point.x - x) <= reach && Math.abs(point.y - y) <= reach;
  });
}

function paintBox(context, { left, top, right, bottom }) {
  context.fillRect(left, top, right - left, bottom - top);
}

function outlineBox(context, { left, top, right, bottom }) {
  context.strokeRect(left, top, right - left, bottom - top);
}

// Handles and outlines are for whoever's editing, and never go in what's saved.
function paintEditingMarks(canvas, context, boxBeingDrawn, selectedBox) {
  const perCss = picturePixelsPerCssPixel(canvas);
  context.lineWidth = Math.ceil(perCss);
  context.strokeStyle = "#fff";
  if (boxBeingDrawn) outlineBox(context, boxBeingDrawn);
  if (!selectedBox) return;
  outlineBox(context, selectedBox);
  const size = HANDLE_CSS_PX * perCss;
  context.fillStyle = "#fff";
  HANDLES.forEach((handle) => {
    const { x, y } = handlePoint(selectedBox, handle);
    context.fillRect(x - size / 2, y - size / 2, size, size);
  });
}

function paintPicture(
  canvas,
  bitmap,
  boxColor,
  boxes,
  boxBeingDrawn,
  selectedBox,
) {
  const context = canvas.getContext("2d");
  context.drawImage(bitmap, 0, 0);
  context.fillStyle = boxColor;
  boxes.forEach((box) => paintBox(context, box));
  if (boxBeingDrawn) paintBox(context, boxBeingDrawn);
  paintEditingMarks(canvas, context, boxBeingDrawn, selectedBox);
}

/**
 * @param {Blob} blob the captured picture
 * @param {string} boxColor what boxes are painted in, opaque
 * @param {(error: Error) => void} onFailed the picture couldn't be decoded
 * @returns {object} `canvasRef` and `handlers` for a canvas, `exportPng()` once
 *   `isReady`, and the selection, undo and redo controls
 */
export function usePictureBoxes(blob, boxColor, onFailed) {
  const canvasRef = useRef(null);
  const gestureRef = useRef(null);
  const nextIdRef = useRef(1);
  const [bitmap, setBitmap] = useState(null);
  const [boxes, setBoxes] = useState([]);
  const [earlierBoxes, setEarlierBoxes] = useState([]);
  const [laterBoxes, setLaterBoxes] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [boxBeingDrawn, setBoxBeingDrawn] = useState(null);
  const [boxBeingEdited, setBoxBeingEdited] = useState(null);

  const shownBoxes = boxes.map((box) =>
    box.id === boxBeingEdited?.id ? boxBeingEdited : box,
  );
  const selectedBox = shownBoxes.find(({ id }) => id === selectedId) ?? null;

  const onFailedRef = useRef(onFailed);
  useLayoutEffect(() => {
    onFailedRef.current = onFailed;
  });

  useEffect(() => {
    let isCurrent = true;
    let decoded = null;
    createImageBitmap(blob)
      .then((result) => {
        if (!isCurrent) {
          result.close();
          return;
        }
        decoded = result;
        canvasRef.current.width = result.width;
        canvasRef.current.height = result.height;
        setBitmap(result);
      })
      .catch((error) => {
        if (isCurrent) onFailedRef.current(error);
      });
    return () => {
      isCurrent = false;
      decoded?.close();
    };
  }, [blob]);

  useLayoutEffect(() => {
    if (!bitmap) return;
    paintPicture(
      canvasRef.current,
      bitmap,
      boxColor,
      shownBoxes,
      boxBeingDrawn,
      selectedBox,
    );
  });

  const commitBoxes = (next) => {
    setEarlierBoxes((earlier) => [...earlier, boxes]);
    setLaterBoxes([]);
    setBoxes(next);
  };

  const showWhatAPressWouldDo = (canvas, point) => {
    const handle = selectedBox && handleAt(canvas, selectedBox, point);
    if (handle) canvas.style.cursor = RESIZE_CURSORS[handle];
    else if (boxes.some((box) => rectContainsPoint(box, point))) {
      canvas.style.cursor = "move";
    } else canvas.style.cursor = "crosshair";
  };

  const gripAt = (canvas, point) => {
    const handle = selectedBox && handleAt(canvas, selectedBox, point);
    if (handle) return { box: selectedBox, grip: handle };
    const box = boxes.findLast((each) => rectContainsPoint(each, point));
    return box ? { box, grip: "move" } : null;
  };

  const onPointerDown = (event) => {
    if (!bitmap || event.button !== 0) return;
    const canvas = event.currentTarget;
    canvas.setPointerCapture(event.pointerId);
    const start = picturePoint(canvas, event);
    const grabbed = gripAt(canvas, start);
    setSelectedId(grabbed?.box.id ?? null);
    gestureRef.current = {
      clientX: event.clientX,
      clientY: event.clientY,
      start,
      ...grabbed,
    };
  };

  const editedBox = (canvas, { box, grip, start }, point) => {
    const bounds = {
      left: 0,
      top: 0,
      right: canvas.width,
      bottom: canvas.height,
    };
    const minSize = MIN_BOX_CSS_PX * picturePixelsPerCssPixel(canvas);
    const dx = point.x - start.x;
    const dy = point.y - start.y;
    const rect = editedRect(box, grip, dx, dy, bounds, minSize);
    return { ...roundedOutwards(rect), id: box.id };
  };

  const onPointerMove = (event) => {
    if (!bitmap) return;
    const canvas = event.currentTarget;
    const point = picturePoint(canvas, event);
    const gesture = gestureRef.current;
    if (!gesture) {
      showWhatAPressWouldDo(canvas, point);
    } else if (!movedEnough(gesture, event)) {
      setBoxBeingDrawn(null);
      setBoxBeingEdited(null);
    } else if (gesture.box) {
      setBoxBeingEdited(editedBox(canvas, gesture, point));
    } else {
      setBoxBeingDrawn(rectBetween(gesture.start, point));
    }
  };

  const stopGesture = () => {
    gestureRef.current = null;
    setBoxBeingDrawn(null);
    setBoxBeingEdited(null);
  };

  const onPointerUp = (event) => {
    const gesture = gestureRef.current;
    if (!gesture) return;
    stopGesture();
    if (!movedEnough(gesture, event)) return;
    const canvas = event.currentTarget;
    const point = picturePoint(canvas, event);
    if (gesture.box) {
      const edited = editedBox(canvas, gesture, point);
      commitBoxes(boxes.map((box) => (box.id === edited.id ? edited : box)));
      return;
    }
    const id = nextIdRef.current++;
    commitBoxes([...boxes, { ...rectBetween(gesture.start, point), id }]);
    setSelectedId(id);
  };

  const deleteSelected = () => {
    if (!selectedBox) return;
    commitBoxes(boxes.filter(({ id }) => id !== selectedBox.id));
    setSelectedId(null);
  };

  const undo = () => {
    if (earlierBoxes.length === 0) return;
    setLaterBoxes([...laterBoxes, boxes]);
    setBoxes(earlierBoxes.at(-1));
    setEarlierBoxes(earlierBoxes.slice(0, -1));
  };

  const redo = () => {
    if (laterBoxes.length === 0) return;
    setEarlierBoxes([...earlierBoxes, boxes]);
    setBoxes(laterBoxes.at(-1));
    setLaterBoxes(laterBoxes.slice(0, -1));
  };

  // Repainted first, so the handles of a selected box aren't in the file.
  const exportPng = () => {
    paintPicture(canvasRef.current, bitmap, boxColor, boxes, null, null);
    return canvasToPng(canvasRef.current);
  };

  return {
    canvasRef,
    isReady: bitmap !== null,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel: stopGesture,
    },
    exportPng,
    canUndo: earlierBoxes.length > 0,
    undo,
    canRedo: laterBoxes.length > 0,
    redo,
    hasSelection: selectedBox !== null,
    deselect: () => setSelectedId(null),
    deleteSelected,
    isMidGesture: () => gestureRef.current !== null,
  };
}
