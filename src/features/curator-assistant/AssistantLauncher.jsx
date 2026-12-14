import React, {
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  defaultChoice,
  forgetChoice,
  readSavedChoice,
  saveChoice,
} from "@/lib/savedChoice";

import AuroraFruit from "./aurora/AuroraFruit";
import { openAuroraStudio } from "./aurora/openAuroraStudio";
import { useAssistantLook } from "./assistantLook";
import LauncherGlyph from "./LauncherGlyph";
import MirabellePlum from "./MirabellePlum";

import "./AssistantLauncher.css";

const DEFAULT_SIZE = 80;
const MIN_SIZE = 48;
const MAX_SIZE = 240;
// Room at the screen's edge for the small controls around the plum.
const EDGE = 16;
const DRAG_THRESHOLD = 6;
const KEY_TURN = Math.PI / 12;
const QUARTER_TURN = Math.PI / 2;
const KEY_SIZE_STEP = 8;
// Where each arrow key points on the screen: right and down are positive.
const ARROW_DIRECTIONS = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
// One notch of a mouse wheel (100 px) scales the plum by about 16%.
const WHEEL_SIZE_RATE = 0.0015;
const WHEEL_LINE_PIXELS = 33;
// A released turn glides at the speed of the pointer's last moments.
const GLIDE_SAMPLE_MS = 90;
const GLIDE_SAMPLES = 8;
// Whether the curator has hidden the assistant, kept for this browser.
const STOWED_STORAGE_KEY = "mirabelle.assistantHidden";
// Where the curator left the plum ({ x, y } in px) and its size, kept for
// this browser too. The place is pulled back inside the window when read.
const POSITION_STORAGE_KEY = "mirabelle.assistant.position";
const SIZE_STORAGE_KEY = "mirabelle.assistant.size";
// Aurora's greeting: this far under the fruit's box, clear of the handles
// below it, and at least CAPTION_MARGIN inside the window.
const CAPTION_GAP = 18;
const CAPTION_MARGIN = 4;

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

const isPoint = (value) =>
  Boolean(value) && Number.isFinite(value.x) && Number.isFinite(value.y);

function readPlace() {
  const size = clampSize(
    readSavedChoice(SIZE_STORAGE_KEY, DEFAULT_SIZE, Number.isFinite),
  );
  const saved = readSavedChoice(POSITION_STORAGE_KEY, null, isPoint);
  return {
    size,
    position: saved ? contain(saved, size) : initialPosition(size),
    // Until a place is chosen, the plum keeps to the window's corner, worked
    // out again on each visit.
    chosen: Boolean(saved),
  };
}

/** Where Reset puts it: the default setup's place, else the bottom right. */
function homePosition(size) {
  const home = defaultChoice(POSITION_STORAGE_KEY, null, isPoint);
  return home ? contain(home, size) : initialPosition(size);
}

function homeSize() {
  return clampSize(
    defaultChoice(SIZE_STORAGE_KEY, DEFAULT_SIZE, Number.isFinite),
  );
}

function stopKey(event) {
  event.stopPropagation();
}

function stopPointer(event) {
  event.stopPropagation();
}

function readStowed() {
  try {
    return localStorage.getItem(STOWED_STORAGE_KEY) === "1";
  } catch (error) {
    console.warn("[assistant] couldn't read whether it is hidden:", error);
    return false;
  }
}

function saveStowed(stowed) {
  try {
    if (stowed) localStorage.setItem(STOWED_STORAGE_KEY, "1");
    else localStorage.removeItem(STOWED_STORAGE_KEY);
  } catch (error) {
    // It still hides or shows in this tab.
    console.warn("[assistant] couldn't save whether it is hidden:", error);
  }
}

function clampSize(candidate) {
  return Math.round(Math.max(MIN_SIZE, Math.min(candidate, MAX_SIZE)));
}

function wheelPixels(event) {
  const inLines = event.deltaMode === 1;
  return inLines ? event.deltaY * WHEEL_LINE_PIXELS : event.deltaY;
}

/**
 * Centres the greeting under the fruit, or over it when the window has no
 * room below, and slides it sideways to keep it inside the window.
 */
function placeCaption(caption, position, size) {
  const width = caption.offsetWidth;
  const centred = position.x + size / 2 - width / 2;
  const left = Math.max(
    CAPTION_MARGIN,
    Math.min(centred, window.innerWidth - width - CAPTION_MARGIN),
  );
  const bottom = position.y + size + CAPTION_GAP + caption.offsetHeight;
  caption.style.left = `${left - position.x}px`;
  caption.dataset.side =
    bottom + CAPTION_MARGIN <= window.innerHeight ? "below" : "above";
}

/**
 * The turning speed over the pointer's last moments, in radians per
 * millisecond, or null when it had stopped before letting go.
 */
function releaseSpeed(samples, now) {
  const recent = samples.filter(({ time }) => now - time <= GLIDE_SAMPLE_MS);
  if (recent.length < 2) return null;
  const span = Math.max(now - recent[0].time, 16);
  return {
    yaw: recent.reduce((sum, { yaw }) => sum + yaw, 0) / span,
    pitch: recent.reduce((sum, { pitch }) => sum + pitch, 0) / span,
  };
}

export default function AssistantLauncher({
  onOpen,
  launcherRef,
  hidden = false,
  expanded = false,
  onGeometryChange,
  movementRef,
}) {
  const [startPlace] = useState(readPlace);
  const [position, setPosition] = useState(startPlace.position);
  const [size, setSize] = useState(startPlace.size);
  const [dragging, setDragging] = useState(false);
  const [resizing, setResizing] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [stowed, setStowed] = useState(readStowed);
  // Pointer over it, or keyboard focus on it: Aurora keeps moving and greets.
  const [hovered, setHovered] = useState(false);
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  const aurora = useAssistantLook() === "aurora";
  const caption = useRef(null);
  const drag = useRef(null);
  const plum = useRef(null);
  const wheelRemainder = useRef(0);
  // The size as last set, which several wheel steps within one frame build on
  // before the next render brings `size` up to date.
  const latestSize = useRef(startPlace.size);
  // Whether the curator has placed or sized the plum, so it is kept.
  const placeChosen = useRef(startPlace.chosen);
  const sizeChosen = useRef(false);
  const suppressClick = useRef(false);
  const descriptionId = useId();

  useImperativeHandle(
    movementRef,
    () => ({
      moveTo(point) {
        placeChosen.current = true;
        setPosition(contain(point, size));
      },
    }),
    [size],
  );

  useLayoutEffect(() => {
    onGeometryChange?.({ x: position.x, y: position.y, size });
  }, [position.x, position.y, size, onGeometryChange]);

  // After every render, since a resized window renders again (keepInView).
  useLayoutEffect(() => {
    if (caption.current) placeCaption(caption.current, position, size);
  });

  // Kept once a move or resize has ended, not on every step of it.
  useEffect(() => {
    if (placeChosen.current && !dragging) {
      saveChoice(POSITION_STORAGE_KEY, position);
    }
  }, [position, dragging]);
  useEffect(() => {
    if (sizeChosen.current && !resizing) saveChoice(SIZE_STORAGE_KEY, size);
  }, [size, resizing]);

  useEffect(() => {
    function keepInView() {
      // Viewport bounds, position, and size stay in this local UI component.
      // None becomes help-engine input; only the place and size are kept.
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
    setRotating(false);
    plum.current?.hold?.(false);
    if (node.hasPointerCapture?.(pointerId)) {
      node.releasePointerCapture(pointerId);
    }
  }, [hidden, launcherRef]);

  // React's wheel listeners are passive; scaling has to stop the page scroll.
  useEffect(() => {
    const node = launcherRef.current;
    if (!node) return undefined;
    function scaleWithWheel(event) {
      event.preventDefault();
      event.stopPropagation();
      const factor = Math.exp(-wheelPixels(event) * WHEEL_SIZE_RATE);
      // Small trackpad steps add up until they amount to a whole pixel.
      wheelRemainder.current += latestSize.current * (factor - 1);
      const whole = Math.trunc(wheelRemainder.current);
      if (whole === 0) return;
      wheelRemainder.current -= whole;
      changeSizeAboutCenter(latestSize.current + whole);
    }
    node.addEventListener("wheel", scaleWithWheel, { passive: false });
    return () => node.removeEventListener("wheel", scaleWithWheel);
  });

  function resetPosition() {
    placeChosen.current = false;
    forgetChoice(POSITION_STORAGE_KEY);
    setPosition(homePosition(size));
    plum.current?.resetOrientation();
    launcherRef.current?.focus({ preventScroll: true });
  }

  /** Back to the resting pose and the starting size, where it stands. */
  function resetView() {
    plum.current?.resetOrientation();
    changeSizeAboutCenter(homeSize());
  }

  function toggleStowed() {
    setStowed(!stowed);
    saveStowed(!stowed);
  }

  function changeSize(candidate) {
    const next = clampSize(candidate);
    sizeChosen.current = true;
    latestSize.current = next;
    setSize(next);
    setPosition((previous) => contain(previous, next));
  }

  /** Grow or shrink in place, where the corner handle keeps the top left. */
  function changeSizeAboutCenter(candidate) {
    const next = clampSize(candidate);
    sizeChosen.current = true;
    const shift = (latestSize.current - next) / 2;
    latestSize.current = next;
    setSize(next);
    setPosition((previous) =>
      contain({ x: previous.x + shift, y: previous.y + shift }, next),
    );
  }

  /** Dragging by the plum's width turns it half way round. */
  function turnWithPointer(gesture, event) {
    const perPixel = Math.PI / size;
    const yaw = (event.clientX - gesture.lastX) * perPixel;
    const pitch = (event.clientY - gesture.lastY) * perPixel;
    gesture.lastX = event.clientX;
    gesture.lastY = event.clientY;
    gesture.samples.push({ time: event.timeStamp, yaw, pitch });
    if (gesture.samples.length > GLIDE_SAMPLES) gesture.samples.shift();
    plum.current?.rotateBy(yaw, pitch);
  }

  /** An arrow key turns the plum one step the way the arrow points. */
  function turnWithArrow(key) {
    const [right, down] = ARROW_DIRECTIONS[key];
    plum.current?.rotateBy(right * KEY_TURN, down * KEY_TURN);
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
      lastX: event.clientX,
      lastY: event.clientY,
      samples: [],
      kind,
      node: event.currentTarget,
      moved: false,
    };
    if (kind === "rotate") {
      plum.current?.stop();
      // Aurora's own spin and glide wait while it is held (the plum has none).
      plum.current?.hold?.(true);
    }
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
    if (!gesture.moved) {
      // The turn starts from here, so the plum doesn't jump by the threshold.
      gesture.lastX = event.clientX;
      gesture.lastY = event.clientY;
    }
    gesture.moved = true;
    if (gesture.kind === "rotate") {
      setRotating(true);
      turnWithPointer(gesture, event);
    } else if (gesture.kind === "resize") {
      setResizing(true);
      changeSize(gesture.initialSize + (dx + dy) / 2);
    } else {
      setDragging(true);
      placeChosen.current = true;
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
      gesture.kind !== "resize" && (gesture.moved || cancelled);
    const speed =
      gesture.kind === "rotate" && !cancelled
        ? releaseSpeed(gesture.samples, event.timeStamp)
        : null;
    if (gesture.kind === "rotate") plum.current?.hold?.(false);
    if (speed) plum.current?.glide(speed.yaw, speed.pitch);
    setDragging(false);
    setResizing(false);
    setRotating(false);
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
    if (Object.hasOwn(ARROW_DIRECTIONS, event.key)) {
      event.preventDefault();
      const [dx, dy] = ARROW_DIRECTIONS[event.key];
      if (event.altKey) {
        placeChosen.current = true;
        setPosition((previous) =>
          contain({ x: previous.x + dx * 20, y: previous.y + dy * 20 }, size),
        );
      } else {
        turnWithArrow(event.key);
      }
    }
    if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      changeSizeAboutCenter(latestSize.current + KEY_SIZE_STEP);
    }
    if (event.key === "-" || event.key === "_") {
      event.preventDefault();
      changeSizeAboutCenter(latestSize.current - KEY_SIZE_STEP);
    }
    if (event.key === "Enter" || event.key === " ")
      suppressClick.current = false;
  }

  function rotateKeyDown(event) {
    stopKey(event);
    if (Object.hasOwn(ARROW_DIRECTIONS, event.key)) {
      event.preventDefault();
      turnWithArrow(event.key);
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

  const awake = hovered || keyboardFocus || dragging || rotating || resizing;

  return (
    <div
      className={`curator-launcher-anchor is-floating${dragging ? " is-dragging" : ""}${resizing ? " is-resizing" : ""}${rotating ? " is-rotating" : ""}${stowed ? " is-stowed" : ""}${aurora ? " is-aurora" : ""}`}
      data-floating="true"
      data-dragging={dragging}
      style={{
        left: position.x,
        top: position.y,
        "--curator-launcher-size": `${size}px`,
      }}
      hidden={hidden}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={(event) =>
        setKeyboardFocus(event.target.matches(":focus-visible"))
      }
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setKeyboardFocus(false);
        }
      }}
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
        // Aurora greets the curator instead (the caption below).
        title={aurora ? undefined : "Ask Mirabelle · drag to move"}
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
          plum.current?.pulse?.();
          onOpen();
        }}
      >
        {/* Hidden, the plum is taken down, which frees its 3D memory. */}
        {!stowed &&
          (aurora ? (
            <AuroraFruit
              size={size}
              plumRef={plum}
              awake={awake}
              paused={hidden}
            />
          ) : (
            <MirabellePlum size={size} plumRef={plum} />
          ))}
      </button>
      {aurora && !stowed && !expanded && (
        <span
          ref={caption}
          className="curator-launcher-caption"
          aria-hidden="true"
        >
          How may I help you?
        </span>
      )}
      {aurora && (
        <button
          type="button"
          className="curator-handle curator-studio-handle"
          aria-label="Open Aurora studio"
          title="Aurora studio"
          onPointerDown={stopPointer}
          onKeyDown={stopKey}
          onKeyUp={stopKey}
          onKeyPress={stopKey}
          onClick={(event) => {
            event.stopPropagation();
            openAuroraStudio();
          }}
        >
          <LauncherGlyph name="studio" />
        </button>
      )}
      <button
        type="button"
        className="curator-handle curator-reset-view"
        aria-label="Reset 3D view"
        title="Reset 3D view"
        onPointerDown={stopPointer}
        onKeyDown={stopKey}
        onKeyUp={stopKey}
        onKeyPress={stopKey}
        onClick={(event) => {
          event.stopPropagation();
          resetView();
        }}
      >
        <LauncherGlyph name="reset" />
      </button>
      <button
        type="button"
        className="curator-handle curator-stow-toggle"
        aria-label={stowed ? "Show Mirabelle" : "Hide Mirabelle"}
        title={stowed ? "Show Mirabelle" : "Hide Mirabelle"}
        onPointerDown={stopPointer}
        onKeyDown={stopKey}
        onKeyUp={stopKey}
        onKeyPress={stopKey}
        onClick={(event) => {
          event.stopPropagation();
          toggleStowed();
        }}
      >
        <LauncherGlyph name={stowed ? "show" : "hide"} />
      </button>
      <button
        type="button"
        className="curator-handle curator-rotate-handle"
        aria-label="Turn Mirabelle"
        title="Drag to turn · click for a quarter turn"
        onPointerDown={(event) => pointerDown(event, "rotate")}
        onPointerMove={pointerMove}
        onPointerUp={finishPointer}
        onPointerCancel={(event) => finishPointer(event, true)}
        onLostPointerCapture={(event) => finishPointer(event, true)}
        onKeyDown={rotateKeyDown}
        onKeyUp={stopKey}
        onKeyPress={stopKey}
        onClick={(event) => {
          event.stopPropagation();
          if (suppressClick.current) {
            suppressClick.current = false;
            return;
          }
          plum.current?.spin(QUARTER_TURN);
        }}
      >
        <LauncherGlyph name="rotate" />
      </button>
      <div
        className="curator-handle curator-resize-handle"
        role="slider"
        tabIndex={0}
        aria-label="Assistant size"
        aria-valuemin={MIN_SIZE}
        aria-valuemax={MAX_SIZE}
        aria-valuenow={size}
        aria-valuetext={`${size} pixels`}
        aria-orientation="horizontal"
        title={`Drag to resize (${MIN_SIZE}–${MAX_SIZE} px)`}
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
        <LauncherGlyph name="resize" />
      </div>
      <span id={descriptionId} className="curator-sr-only">
        Mirabelle assistant. Click to ask for help. Drag it to move it, or use
        Alt and the arrow keys. Drag the Turn button to turn it, or use the
        arrow keys; Reset 3D view puts back its pose and size. Drag the corner
        handle or scroll over the plum to resize it, or press plus and minus,
        from {MIN_SIZE} to {MAX_SIZE} pixels. Press Home or Escape to reset its
        position. Hide Mirabelle puts it away until it is shown again.
        {aurora && " Aurora studio changes how it looks."}
      </span>
    </div>
  );
}
