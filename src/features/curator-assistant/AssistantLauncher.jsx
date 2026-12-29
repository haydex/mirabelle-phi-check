import React, {
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import FrameRateTag from "@/components/FrameRateTag";
import { useFrameRateShown } from "@/features/settings/settingsStore";
import {
  defaultChoice,
  forgetChoice,
  readSavedChoice,
  saveChoice,
} from "@/lib/savedChoice";

import AuroraFruit from "./aurora/AuroraFruit";
import { floatingFrames } from "./aurora/auroraFrames";
import AuroraMessage from "./aurora/AuroraMessage";
import { MIRABELLE_LOOK, randomSaying, randomTip } from "./aurora/auroraLook";
import { useAuroraLook } from "./aurora/auroraStore";
import { openAuroraStudio } from "./aurora/openAuroraStudio";
import { openSettings } from "@/features/settings/openSettings";

import { useAssistantLook } from "./assistantLook";
import { useAssistantOptions } from "./assistantOptions";
import {
  publishAssistantState,
  setAssistantCommandHandler,
} from "./assistantRemote";
import LauncherGlyph from "./LauncherGlyph";
import MirabellePlum, { plumFrames } from "./MirabellePlum";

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
// this browser too. Only the size is read back on load; the place is still
// written for saved setups, but each load starts at the bottom right.
const POSITION_STORAGE_KEY = "mirabelle.assistant.position";
const SIZE_STORAGE_KEY = "mirabelle.assistant.size";
// Aurora's greeting: on the side of the fruit's box the look asks for, as
// far from it as the look asks, and at least CAPTION_MARGIN inside the window.
const CAPTION_MARGIN = 4;
const OPPOSITE_SIDE = Object.freeze({
  below: "above",
  above: "below",
  left: "right",
  right: "left",
});
// How near the ends of a side the tail may point, in px.
const TAIL_INSET = 14;
// The row of buttons under the assistant (AssistantLauncher.css): from the
// box's edge to the row's far side, plus a little air, in px. Without that
// room below the box, as at the bottom of the window, the row goes above it.
const BUTTON_ROW_ROOM = 38;
// The frame-rate label (FrameRateTag) stands over the assistant, or under it
// when the window has no room above: clear of its picture, which reaches
// past the box by this share of it (the canvas is 1.6 boxes wide for Aurora,
// CANVAS_SCALE in AuroraFruit.jsx, and 1.4 for the plum, PLUM_CANVAS_SCALE
// in plumScene.js), and of the buttons round the corners (the lowest reach
// 14 px out) or in their row. It takes this much room, with a little air.
const AURORA_REACH = 0.3;
const PLUM_REACH = 0.2;
const TAG_GAP_PAST_CORNERS = 18;
const TAG_ROOM = 22;
// How long the greeting keeps playing after the pointer leaves: as long as
// it takes to fade (AssistantLauncher.css), so crossing to a button doesn't
// start its writing over or jump its shimmer back.
const GREETING_LINGER_MS = 660;
// How long a bubble Mira speaks by herself stays up.
const SAYING_SHOWN_MS = 6000;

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
  // Every load starts in the window's bottom-right corner (user's choice): a
  // place it was dragged to lasts only until the page is reloaded.
  return { size, position: initialPosition(size), chosen: false };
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

const clamp = (value, min, max) => Math.max(min, Math.min(value, max));

/** Whether a caption this big fits on `side` of the fruit's box. */
function captionFits(side, box, width, height, gap) {
  const room = {
    below: window.innerHeight - (box.y + box.size + gap),
    above: box.y - gap,
    left: box.x - gap,
    right: window.innerWidth - (box.x + box.size + gap),
  }[side];
  const needed = side === "left" || side === "right" ? width : height;
  return needed + CAPTION_MARGIN <= room;
}

/**
 * The side the look asks for, else its opposite, else below or above, else
 * the side asked for anyway. `gapFor(side)` is the distance on that side.
 */
function chooseCaptionSide(preferred, box, width, height, gapFor) {
  const order = [preferred, OPPOSITE_SIDE[preferred], "below", "above"];
  return (
    order.find((side) => captionFits(side, box, width, height, gapFor(side))) ??
    preferred
  );
}

/** The caption's top-left corner in the window, kept inside it. */
function captionCorner(side, box, width, height, gap) {
  const middle = { x: box.x + box.size / 2, y: box.y + box.size / 2 };
  const corner = {
    below: { x: middle.x - width / 2, y: box.y + box.size + gap },
    above: { x: middle.x - width / 2, y: box.y - gap - height },
    left: { x: box.x - gap - width, y: middle.y - height / 2 },
    right: { x: box.x + box.size + gap, y: middle.y - height / 2 },
  }[side];
  return {
    x: clamp(
      corner.x,
      CAPTION_MARGIN,
      window.innerWidth - width - CAPTION_MARGIN,
    ),
    y: clamp(
      corner.y,
      CAPTION_MARGIN,
      window.innerHeight - height - CAPTION_MARGIN,
    ),
  };
}

/**
 * Where the frame-rate label stands: its side of the box, and how far from
 * the box. `reach` is how far the assistant's picture goes past the box, and
 * `buttonRow` the side the row of buttons is on, or null when they sit round
 * the corners.
 */
function tagPlace(position, reach, buttonRow) {
  const gapOn = (side) => {
    if (buttonRow === null) return Math.max(reach, TAG_GAP_PAST_CORNERS);
    return Math.max(reach, side === buttonRow ? BUTTON_ROW_ROOM : 0);
  };
  const fitsAbove = position.y >= gapOn("above") + TAG_ROOM;
  const side = fitsAbove ? "above" : "below";
  return { side, gap: gapOn(side) };
}

/**
 * Puts the greeting on the look's side of the fruit (the other side when the
 * window has no room), slid along to stay inside the window, with its tail
 * aimed at the fruit's middle. On the side the row of buttons is on
 * (`buttonRow`, or null) it keeps clear of the row, and on the frame-rate
 * label's side (`tag`, or null) clear of the label. Returns the side it
 * went on.
 */
function placeCaption(caption, position, size, look, buttonRow, tag) {
  const width = caption.offsetWidth;
  const height = caption.offsetHeight;
  const gapFor = (side) =>
    Math.max(
      look.messageGap,
      side === buttonRow ? BUTTON_ROW_ROOM : 0,
      side === tag?.side ? tag.gap + TAG_ROOM : 0,
    );
  const box = { ...position, size };
  const side = chooseCaptionSide(look.messagePlace, box, width, height, gapFor);
  const corner = captionCorner(side, box, width, height, gapFor(side));
  const tailX = position.x + size / 2 - corner.x;
  const tailY = position.y + size / 2 - corner.y;
  caption.style.left = `${corner.x - position.x}px`;
  caption.style.top = `${corner.y - position.y}px`;
  caption.style.setProperty(
    "--msg-tail-x",
    `${clamp(tailX, TAIL_INSET, width - TAIL_INSET)}px`,
  );
  caption.style.setProperty(
    "--msg-tail-y",
    `${clamp(tailY, TAIL_INSET, height - TAIL_INSET)}px`,
  );
  caption.dataset.side = side;
  return side;
}

/**
 * The room the assistant keeps under its box, in px: the window's edge, its
 * row of buttons (Under it), and a message placed below, clear of the row.
 * `caption` is the message's node, or null when there is none.
 */
function roomBelow(options, caption, look) {
  const row = options.buttons === "under" ? BUTTON_ROW_ROOM : 0;
  const message =
    caption && look.messagePlace === "below"
      ? Math.max(look.messageGap, row) + caption.offsetHeight + CAPTION_MARGIN
      : 0;
  return Math.max(EDGE, row, message);
}

/**
 * How far the row of `count` buttons moves sideways from the box's middle to
 * stay inside the window, in px (0 when it fits). Each button is 24 px with
 * 6 px between (AssistantLauncher.css).
 */
function buttonRowShift(position, size, count) {
  const width = count * 24 + (count - 1) * 6;
  const left = position.x + size / 2 - width / 2;
  const kept = clamp(
    left,
    CAPTION_MARGIN,
    window.innerWidth - width - CAPTION_MARGIN,
  );
  return Math.round(kept - left);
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
  const auroraLook = useAuroraLook();
  const options = useAssistantOptions();
  // Where the row of buttons sits: under the box, or over it when the window
  // has no room below; null when they sit round its corners.
  const buttonRow =
    options.buttons !== "under"
      ? null
      : position.y + size + BUTTON_ROW_ROOM <= window.innerHeight
        ? "below"
        : "above";
  const rowShift = buttonRow ? buttonRowShift(position, size, 5) : 0;
  // How fast it is drawn, on a label by it (Settings > 3D); none when hidden.
  const frameRateShown = useFrameRateShown();
  const reach = size * (aurora ? AURORA_REACH : PLUM_REACH);
  const tag =
    frameRateShown && !stowed ? tagPlace(position, reach, buttonRow) : null;
  const caption = useRef(null);
  // The side of the fruit the greeting went on, so its tail points back.
  const [captionSide, setCaptionSide] = useState("below");
  // The greeting plays while the pointer or keyboard is on the assistant,
  // and a moment after (GREETING_LINGER_MS).
  const [greeting, setGreeting] = useState(false);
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

  // After every render, since a resized window renders again (keepInView),
  // and the words' new size needs measuring. The side is set only when it
  // changes, so this settles after one more render at most.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (caption.current) {
      setCaptionSide(
        placeCaption(
          caption.current,
          position,
          size,
          auroraLook,
          buttonRow,
          tag,
        ),
      );
    }
  });

  // At the window's bottom the assistant rises until its row of buttons and
  // a message placed below fit under it, so they stay under it. It only ever
  // rises: when the message goes (the box opens), it stays where it is.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const room = roomBelow(options, caption.current, auroraLook);
    const lowest = Math.max(EDGE, window.innerHeight - size - room);
    if (position.y > lowest) {
      setPosition((previous) =>
        previous.y > lowest ? { ...previous, y: lowest } : previous,
      );
    }
  });

  const lookedAt = hovered || keyboardFocus;
  // With "Random tips", Mira's greeting shows first (in the intro, or on the
  // first hover when there is none), then a new tip each time the pointer or
  // keyboard arrives; it stays while the message lingers after. `tip` is null
  // while the greeting is the one to show.
  const [tip, setTip] = useState(null);
  const greetingSeen = useRef(false);
  useEffect(() => {
    if (lookedAt) {
      if (greetingSeen.current) setTip((previous) => randomTip(previous));
      greetingSeen.current = true;
      setGreeting(true);
      return undefined;
    }
    const timer = setTimeout(() => setGreeting(false), GREETING_LINGER_MS);
    return () => clearTimeout(timer);
  }, [lookedAt]);

  // With "On hover", Aurora's message also shows by itself for the look's
  // first seconds when the assistant appears, and again when that time is
  // changed, to show it.
  const [introducing, setIntroducing] = useState(true);
  const firstSeconds = auroraLook.messageFirst;
  useEffect(() => {
    if (!aurora || stowed || firstSeconds === 0) return undefined;
    setIntroducing(true);
    const timer = setTimeout(() => {
      setIntroducing(false);
      greetingSeen.current = true;
    }, firstSeconds * 1000);
    return () => clearTimeout(timer);
  }, [aurora, stowed, firstSeconds]);
  const introOn = introducing && firstSeconds > 0;

  // Left alone, Aurora speaks by herself every few seconds (the look's
  // "Speaks by herself every"): a saying or a tip, up for SAYING_SHOWN_MS.
  // Pointed at, moved, opened or hidden, she stops, and her own words return.
  const [saying, setSaying] = useState(null);
  const [speaking, setSpeaking] = useState(false);
  const lastSaying = useRef(null);
  const speaksEvery = auroraLook.messageIdle;
  const leftAlone =
    aurora &&
    !stowed &&
    !expanded &&
    !lookedAt &&
    !dragging &&
    !resizing &&
    !rotating &&
    !introOn &&
    auroraLook.messageShow !== "off" &&
    speaksEvery > 0;
  useEffect(() => {
    if (!leftAlone) {
      setSpeaking(false);
      setSaying(null);
      return undefined;
    }
    const timers = [];
    function speak() {
      // Not behind another tab or window, where nobody would read it.
      if (document.hidden) return;
      lastSaying.current = randomSaying(lastSaying.current);
      setSaying(lastSaying.current);
      setSpeaking(true);
      timers.push(
        setTimeout(() => setSpeaking(false), SAYING_SHOWN_MS),
        // Her own words come back once the bubble has faded.
        setTimeout(() => setSaying(null), SAYING_SHOWN_MS + GREETING_LINGER_MS),
      );
    }
    const every = setInterval(
      speak,
      speaksEvery * 1000 + SAYING_SHOWN_MS + GREETING_LINGER_MS,
    );
    return () => {
      clearInterval(every);
      timers.forEach(clearTimeout);
    };
  }, [leftAlone, speaksEvery]);
  // The curator's words are the greeting; empty, the usual one stands in.
  const greetingWords = auroraLook.messageText.trim()
    ? auroraLook.messageText
    : MIRABELLE_LOOK.messageText;
  const ownWords =
    auroraLook.messageWords === "tips"
      ? (tip ?? greetingWords)
      : auroraLook.messageText;
  const messageWords = saying ?? ownWords;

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

  // Settings works the same buttons (assistantRemote.js). The handler is
  // set on every render so it always sees the current state.
  setAssistantCommandHandler((command, value) => {
    if (command === "reset") resetView();
    else if (command === "toggleStowed") toggleStowed();
    else if (command === "turn") plum.current?.spin(QUARTER_TURN);
    else if (command === "size") changeSizeAboutCenter(value);
    else console.warn(`[assistant] unknown command "${command}"`);
  });
  useEffect(() => {
    publishAssistantState({ stowed, size, min: MIN_SIZE, max: MAX_SIZE });
  }, [stowed, size]);
  useEffect(
    () => () => {
      setAssistantCommandHandler(null);
      publishAssistantState(null);
    },
    [],
  );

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
      data-movement={options.movement}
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
            ? "Close Mira Assistant messages"
            : "Open Mira Assistant"
        }
        aria-expanded={expanded}
        aria-haspopup="dialog"
        aria-controls="curator-assistant-panel"
        aria-describedby={descriptionId}
        // Aurora greets the curator instead (the caption below).
        title={aurora ? undefined : "Ask Mirabelle · drag to move"}
        // An empty data-tip keeps the app tooltip (aria-label) off it too.
        data-tip={aurora ? "" : undefined}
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
              still={options.movement === "paused"}
            />
          ) : (
            <MirabellePlum
              size={size}
              plumRef={plum}
              paused={options.movement === "paused"}
              xray={options.xray}
            />
          ))}
      </button>
      {tag && (
        <span
          className={`curator-frame-rate is-${tag.side}`}
          style={{ "--curator-tag-gap": `${tag.gap}px` }}
        >
          <FrameRateTag counter={aurora ? floatingFrames : plumFrames} />
        </span>
      )}
      {/* Aurora's message: on hover, always, or never (Aurora studio). */}
      {aurora &&
        !stowed &&
        !expanded &&
        auroraLook.messageShow !== "off" &&
        messageWords.trim() && (
          <span
            ref={caption}
            className={`curator-launcher-caption${auroraLook.messageShow === "always" ? " is-always" : ""}${introOn || speaking ? " is-intro" : ""}${auroraLook.messageLayer === "behind" ? " is-behind" : ""}${auroraLook.messageDrag === "hide" ? " is-drag-hide" : ""}`}
            aria-hidden="true"
          >
            <AuroraMessage
              look={auroraLook}
              text={messageWords}
              side={captionSide}
              playing={greeting || introOn || speaking}
            />
          </span>
        )}
      {/* The small buttons: in a row under the assistant (over it at the
          window's bottom), or round its corners (Settings › Assistant). */}
      <div
        className={`curator-handles is-${buttonRow ? "row" : "around"}`}
        data-row={buttonRow ?? undefined}
        style={
          rowShift ? { "--curator-row-shift": `${rowShift}px` } : undefined
        }
      >
        {/* Both looks keep a way to their settings: Aurora's studio, and for
            the plum Settings › Assistant, where the look is switched back. */}
        <button
          type="button"
          className="curator-handle curator-studio-handle"
          aria-label={aurora ? "Open Aurora studio" : "Assistant settings"}
          title={aurora ? "Aurora studio" : "Assistant settings"}
          onPointerDown={stopPointer}
          onKeyDown={stopKey}
          onKeyUp={stopKey}
          onKeyPress={stopKey}
          onClick={(event) => {
            event.stopPropagation();
            if (aurora) openAuroraStudio();
            else openSettings("assistant");
          }}
        >
          <LauncherGlyph name="studio" />
        </button>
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
      </div>
      <span id={descriptionId} className="curator-sr-only">
        Mirabelle assistant. Click to ask for help. Drag it to move it, or use
        Alt and the arrow keys. Drag the Turn button to turn it, or use the
        arrow keys; Reset 3D view puts back its pose and size. Drag the size
        handle or scroll over the plum to resize it, or press plus and minus,
        from {MIN_SIZE} to {MAX_SIZE} pixels. Press Home or Escape to reset its
        position. Hide Mirabelle puts it away until it is shown again.
        {aurora && " Aurora studio changes how it looks."}
      </span>
    </div>
  );
}
