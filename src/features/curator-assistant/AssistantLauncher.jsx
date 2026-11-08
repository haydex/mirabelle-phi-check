import React, {
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import MirabelleCharacter from "./MirabelleCharacter";

import "./AssistantLauncher.css";

const DEFAULT_SIZE = 64;
const MIN_SIZE = 48;
const MAX_SIZE = 96;
const EDGE = 8;
const DRAG_THRESHOLD = 6;

function contain(point, size = DEFAULT_SIZE) {
  return {
    x: Math.max(EDGE, Math.min(point.x, window.innerWidth - size - EDGE)),
    y: Math.max(EDGE, Math.min(point.y, window.innerHeight - size - EDGE)),
  };
}

function initialPosition(size = DEFAULT_SIZE) {
  return contain(
    {
      x: window.innerWidth - size - 40,
      y: window.innerHeight - size - 48,
    },
    size,
  );
}

function stopKey(event) {
  event.stopPropagation();
}

export default function AssistantLauncher({
  onOpen,
  launcherRef,
  hidden = false,
  expanded = false,
  onGeometryChange,
  movementRef,
}) {
  const [position, setPosition] = useState(initialPosition);
  const [size, setSize] = useState(DEFAULT_SIZE);
  const [dragging, setDragging] = useState(false);
  const [resizing, setResizing] = useState(false);
  const drag = useRef(null);
  const suppressClick = useRef(false);
  const descriptionId = useId();

  useImperativeHandle(
    movementRef,
    () => ({
      moveTo(point) {
        setPosition(contain(point, size));
      },
    }),
    [size],
  );

  useLayoutEffect(() => {
    onGeometryChange?.({ x: position.x, y: position.y, size });
  }, [position.x, position.y, size, onGeometryChange]);

  useEffect(() => {
    function keepInView() {
      // Viewport bounds, position, and size stay in this local UI component.
      // None becomes help-engine input or persisted state.
      setPosition((previous) => contain(previous, size));
    }
    window.addEventListener("resize", keepInView);
    window.visualViewport?.addEventListener("resize", keepInView);
    return () => {
      window.removeEventListener("resize", keepInView);
      window.visualViewport?.removeEventListener("resize", keepInView);
    };
  }, [size]);

  useEffect(() => {
    if (!hidden || !drag.current) return;
    const { pointerId, node } = drag.current;
    drag.current = null;
    setDragging(false);
    setResizing(false);
    if (node.hasPointerCapture?.(pointerId)) {
      node.releasePointerCapture(pointerId);
    }
  }, [hidden, launcherRef]);

  function resetPosition() {
    setPosition(initialPosition(size));
    launcherRef.current?.focus({ preventScroll: true });
  }

  function changeSize(candidate) {
    const next = Math.round(Math.max(MIN_SIZE, Math.min(candidate, MAX_SIZE)));
    setSize(next);
    setPosition((previous) => contain(previous, next));
  }

  function pointerDown(event, kind = "move") {
    event.stopPropagation();
    if (event.button !== 0 || event.isPrimary === false || drag.current) return;
    suppressClick.current = false;
    drag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      origin: position,
      initialSize: size,
      kind,
      node: event.currentTarget,
      moved: false,
    };
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function pointerMove(event) {
    const gesture = drag.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    event.stopPropagation();
    const dx = event.clientX - gesture.startX;
    const dy = event.clientY - gesture.startY;
    if (!gesture.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    event.preventDefault();
    gesture.moved = true;
    if (gesture.kind === "resize") {
      setResizing(true);
      changeSize(gesture.initialSize + (dx + dy) / 2);
    } else {
      setDragging(true);
      setPosition(
        contain({ x: gesture.origin.x + dx, y: gesture.origin.y + dy }, size),
      );
    }
  }

  function finishPointer(event, cancelled = false) {
    const gesture = drag.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    event.stopPropagation();
    drag.current = null;
    suppressClick.current =
      gesture.kind === "move" && (gesture.moved || cancelled);
    setDragging(false);
    setResizing(false);
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function keyDown(event) {
    stopKey(event);
    if (event.key === "Home" || event.key === "Escape") {
      event.preventDefault();
      resetPosition();
      return;
    }
    const directions = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    if (event.altKey && Object.hasOwn(directions, event.key)) {
      event.preventDefault();
      const [dx, dy] = directions[event.key];
      setPosition((previous) =>
        contain({ x: previous.x + dx * 20, y: previous.y + dy * 20 }, size),
      );
    }
    if (event.key === "Enter" || event.key === " ")
      suppressClick.current = false;
  }

  function resizeKeyDown(event) {
    stopKey(event);
    const increments = {
      ArrowRight: 4,
      ArrowUp: 4,
      ArrowLeft: -4,
      ArrowDown: -4,
    };
    if (Object.hasOwn(increments, event.key)) {
      event.preventDefault();
      changeSize(size + increments[event.key]);
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      changeSize(event.key === "Home" ? MIN_SIZE : MAX_SIZE);
    } else if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
    }
  }

  return (
    <div
      className={`curator-launcher-anchor is-floating${dragging ? " is-dragging" : ""}${resizing ? " is-resizing" : ""}`}
      data-floating="true"
      data-dragging={dragging}
      style={{
        left: position.x,
        top: position.y,
        "--curator-launcher-size": `${size}px`,
      }}
      hidden={hidden}
    >
      <button
        type="button"
        className="curator-launcher"
        aria-label={
          expanded
            ? "Close curator assistant messages"
            : "Open curator assistant"
        }
        aria-expanded={expanded}
        aria-haspopup="dialog"
        aria-controls="curator-assistant-panel"
        aria-describedby={descriptionId}
        title="Ask Mirabelle · drag to move"
        ref={launcherRef}
        onPointerDown={(event) => pointerDown(event)}
        onPointerMove={pointerMove}
        onPointerUp={finishPointer}
        onPointerCancel={(event) => finishPointer(event, true)}
        onLostPointerCapture={(event) => finishPointer(event, true)}
        onKeyDown={keyDown}
        onKeyUp={stopKey}
        onKeyPress={stopKey}
        onClick={(event) => {
          event.stopPropagation();
          if (suppressClick.current) {
            suppressClick.current = false;
            event.preventDefault();
            return;
          }
          onOpen();
        }}
      >
        <MirabelleCharacter />
      </button>
      <div
        className="curator-resize-handle"
        role="slider"
        tabIndex={0}
        aria-label="Assistant size"
        aria-valuemin={MIN_SIZE}
        aria-valuemax={MAX_SIZE}
        aria-valuenow={size}
        aria-valuetext={`${size} pixels`}
        aria-orientation="horizontal"
        title="Drag to resize (48–96 px)"
        onPointerDown={(event) => pointerDown(event, "resize")}
        onPointerMove={pointerMove}
        onPointerUp={finishPointer}
        onPointerCancel={(event) => finishPointer(event, true)}
        onLostPointerCapture={(event) => finishPointer(event, true)}
        onKeyDown={resizeKeyDown}
        onKeyUp={stopKey}
        onKeyPress={stopKey}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        <svg viewBox="0 0 12 12" aria-hidden="true" focusable="false">
          <path d="M3 9 9 3M7 9l2-2" />
        </svg>
      </div>
      <span id={descriptionId} className="curator-sr-only">
        Mirabelle assistant. Click to ask for help. Drag to move, or use
        Alt and arrow keys. Press Home or Escape to reset its floating position.
        Drag the corner handle to resize, or focus Assistant size and use the
        arrow keys. Size ranges from 48 to 96 pixels.
      </span>
    </div>
  );
}
