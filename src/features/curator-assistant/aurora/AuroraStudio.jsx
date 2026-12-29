/**
 * The Aurora Studio: the curator's own Studio page for the Aurora assistant,
 * in a window over Mirabelle. Every change is the floating fruit's look at
 * once (auroraStore), kept in this browser.
 *
 * Left, the fruit on its dark stage with the move bar under it: drag to turn
 * it, pinch or scroll to zoom, tap for the energy pulse, double-click to put
 * the view back. Right, the Field, Color, Layers, Glasses, Motion and Message
 * pages, the last with a preview of the message on the stage. Along the
 * bottom, Shuffle, Reset all, and one look kept to come back to.
 *
 * Loaded only when it is first opened (AuroraStudioHost).
 */
import React, {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import DialogResizeGrip from "@/components/DialogResizeGrip";
import MaterialIcon from "@/components/MaterialIcon";
import useMovableDialog from "@/hooks/useMovableDialog";
import {
  backdropClickCloses,
  useDialogScroll,
  useDialogTab,
} from "@/lib/dialogMemory";
import { createFrameCounter } from "@/lib/frameCounter";

import { setAssistantLook, useAssistantLook } from "../assistantLook";
import {
  DRAWINGS,
  PAINTERS,
  changeAssistantOptions,
  useAssistantOptions,
} from "../assistantOptions";
import {
  DRAWING_HINT,
  drawingNote,
  PAINTER_HINT,
  painterNote,
  useAutoDrawing,
  useCardPainter,
} from "./auroraDrawing";
import { MoveSymbol, placeSymbol, useMotionReduced } from "./AuroraFruit";
import { drawFieldThumbnail } from "./auroraFields";
import {
  SKETCH_BOX,
  frameTones,
  glassesSketch,
  lensTint,
} from "./auroraGlasses";
import {
  BACKDROP_COLORS,
  BACKDROP_RIMS,
  BACKDROP_SHAPES,
  BACKDROP_SHOW,
  FIELDS,
  GLASSES_FACINGS,
  GLASSES_FITS,
  GLASSES_FRAMES,
  GLASSES_LENSES,
  GLASSES_SHAPES,
  GLASSES_STYLES,
  LENS_SHAPES,
  FONT_NAME_LIMIT,
  LOOP_CHOICES,
  MESSAGE_ALIGN,
  MESSAGE_BORDERS,
  MESSAGE_FILLS,
  MESSAGE_FONTS,
  MESSAGE_INKS,
  MESSAGE_LAYERS,
  MESSAGE_DRAG,
  MESSAGE_LINES,
  MESSAGE_PLACES,
  MESSAGE_SHAPES,
  MESSAGE_SHOW,
  MESSAGE_STYLES,
  MESSAGE_TAILS,
  MESSAGE_TEXT_LIMIT,
  MESSAGE_WORDS,
  MIRA_TIPS,
  MIRABELLE_LOOK,
  MOTIONS,
  PALETTES,
  backdropColor,
  SLIDERS,
  SWITCH_GROUPS,
  leafColor,
  lookColors,
  messageColor,
  messageFontStack,
  mixColor,
  randomTip,
  shellColor,
} from "./auroraLook";
import {
  AuroraLookFileError,
  LOOK_NAME_LIMIT,
  deleteLook,
  exportCurrentLook,
  exportLook,
  importLookFile,
  nextLookName,
  overwriteLook,
  renameLook,
  saveCurrentLook,
  useAuroraLooks,
} from "./auroraLooks";
import {
  chooseLookFolder,
  filePickerSupported,
  folderPickerSupported,
  forgetLookFolder,
  openLookFileFolder,
  pickLookFile,
  useLookFolderName,
} from "./auroraLookFolder";
import AuroraMessage from "./AuroraMessage";
import { tellFloatingFruit } from "./stageActions";
import { createAuroraLoop } from "./auroraLoop";
import { auroraContext, releaseAuroraContext } from "./auroraPainter";
import StageFrameRate from "./StageFrameRate";
import { createAuroraScene, stageUnit } from "./auroraScene";
import {
  changeAuroraLook,
  getAuroraLook,
  resetAuroraLook,
  saveAuroraBookmark,
  shuffleAuroraLook,
  useAuroraBookmark,
  useAuroraLook,
} from "./auroraStore";

import "./AuroraStudio.css";

const MAX_PIXEL_RATIO = 2;
// A press that moves less than this many pixels is a tap: the energy pulse.
const TAP_SLOP = 7;
const WHEEL_ZOOM_RATE = 0.0012;
const TOAST_MS = 2100;
const FRONT_VIEW = Object.freeze({ pitch: 0, yaw: 0, zoom: 1 });

const PAGES = Object.freeze([
  { id: "field", label: "Field", icon: "waves" },
  { id: "color", label: "Color", icon: "palette" },
  { id: "layers", label: "Layers", icon: "layers" },
  { id: "glasses", label: "Glasses", icon: "eyeglasses" },
  { id: "motion", label: "Motion", icon: "animation" },
  { id: "message", label: "Message", icon: "chat_bubble" },
  { id: "backdrop", label: "Backdrop", icon: "contrast" },
  { id: "saved", label: "Saved", icon: "bookmarks" },
]);

const isStudioPage = (id) => PAGES.some((page) => page.id === id);

// How the floating assistant moved before the Studio's Pause stopped it, to go
// back to on Play (assistantOptions' MOVEMENTS).
let movementBeforePause = "float";

const LOOP_NOTES = Object.freeze({
  once: "The floating assistant plays its move once, then rests until you point at it.",
  while:
    "It moves for about 12 seconds, then rests, unless the Memory panel's “Rest the assistant button” is off.",
  forever: "It never stops moving, unless motion is reduced.",
});

// What a font's name may hold (auroraLook's FONT_NAME); anything else is
// left out as it is typed.
const NOT_IN_FONT_NAME = /[^\p{L}\p{N} .-]/gu;

// ————— The stage —————

/** The stage's dark sky, tinted by the palette's middle colour. */
function stageBackground(look) {
  if (look.black) return "#000";
  const glow = mixColor("#04081b", lookColors(look).mid, 0.124);
  return `radial-gradient(ellipse at 44% 39%, ${glow}, #050718 64%, #030511)`;
}

function useStagePointer(sceneRef, loopRef, onTap) {
  const pointers = useRef(new Map());
  const tapFrom = useRef(null);

  const spread = () => {
    const [a, b] = [...pointers.current.values()];
    return Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
  };

  function onPointerDown(event) {
    const scene = sceneRef.current;
    if (!scene || (event.pointerType === "mouse" && event.button !== 0)) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    tapFrom.current = pointers.current.size
      ? null
      : [event.clientX, event.clientY];
    pointers.current.set(event.pointerId, [event.clientX, event.clientY]);
    // Held, the fruit stops gliding and spinning, and cycles nothing.
    scene.stop();
    scene.hold(true);
    // The floating assistant is held, turned and let go with it.
    tellFloatingFruit({ kind: "press" });
    loopRef.current?.invalidate();
  }

  function onPointerMove(event) {
    const last = pointers.current.get(event.pointerId);
    const scene = sceneRef.current;
    if (!last || !scene) return;
    const from = tapFrom.current;
    if (
      from &&
      Math.hypot(event.clientX - from[0], event.clientY - from[1]) > TAP_SLOP
    ) {
      tapFrom.current = null;
    }
    const pinchBefore = pointers.current.size === 2 ? spread() : 0;
    pointers.current.set(event.pointerId, [event.clientX, event.clientY]);
    if (pinchBefore) {
      scene.zoomBy(spread() / pinchBefore);
    } else {
      const dx = event.clientX - last[0];
      const dy = event.clientY - last[1];
      scene.dragBy(dx, dy);
      tellFloatingFruit({ kind: "drag", dx, dy });
    }
    loopRef.current?.invalidate();
  }

  function onPointerEnd(event) {
    if (!pointers.current.delete(event.pointerId)) return;
    const from = tapFrom.current;
    const tapped =
      event.type === "pointerup" &&
      from &&
      Math.hypot(event.clientX - from[0], event.clientY - from[1]) < TAP_SLOP;
    tapFrom.current = null;
    if (pointers.current.size === 0) {
      sceneRef.current?.hold(false);
      tellFloatingFruit({ kind: "release" });
    }
    if (tapped) onTap();
    loopRef.current?.invalidate();
  }

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp: onPointerEnd,
    onPointerCancel: onPointerEnd,
    onLostPointerCapture: onPointerEnd,
  };
}

/**
 * The fruit, drawn at the stage's size on every frame while it plays.
 * `controlsRef` receives what the move bar and the footer do to it.
 */
function AuroraStage({
  look,
  paused,
  shownMotion,
  controlsRef,
  onShown,
  onTap,
  onViewReset,
}) {
  const boxRef = useRef(null);
  const canvasRef = useRef(null);
  const symbolRef = useRef(null);
  const sceneRef = useRef(null);
  const loopRef = useRef(null);
  const sizeRef = useRef(null);
  const lookRef = useRef(look);
  const shownRef = useRef(onShown);
  shownRef.current = onShown;
  const reduced = useMotionReduced();
  const pointer = useStagePointer(sceneRef, loopRef, onTap);
  const [frameCounter] = useState(createFrameCounter);
  // The graphics card's time over a frame lately, for the readout.
  const cardTimeRef = useRef(null);
  const onCard = useCardPainter();
  const onCardRef = useRef(onCard);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const scene = sceneRef.current;
    const size = sizeRef.current;
    if (!canvas || !scene || !size?.width || !size.height) return;
    // None from a canvas that is about to be replaced (auroraPainter).
    const context = auroraContext(canvas, onCardRef.current);
    if (!context) return;
    const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
    const width = Math.round(size.width * ratio);
    const height = Math.round(size.height * ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const unit = stageUnit(size.width, size.height);
    scene.paint(context, {
      unit,
      ratio,
      glassPixels: scene.glassPixelsFor(unit, ratio),
    });
    cardTimeRef.current = context.cardTime ?? null;
    const symbol = symbolRef.current;
    if (symbol)
      symbol.style.width = `${Math.max(18, Math.min(56, unit * 0.2))}px`;
    placeSymbol(symbol, scene.symbolPlacement(size.width, size.height, unit));
    shownRef.current(scene.motion, scene.field);
  }, []);

  // Another painter paints on a new canvas (its key below): a canvas keeps
  // the kind of context it first gave. Drawn before the browser paints.
  useLayoutEffect(() => {
    onCardRef.current = onCard;
    const canvas = canvasRef.current;
    draw();
    return () => releaseAuroraContext(canvas);
  }, [onCard, draw]);

  // Before the first paint, so the stage never shows empty.
  useLayoutEffect(() => {
    const scene = createAuroraScene({ look: lookRef.current, detail: "full" });
    scene.restart();
    sceneRef.current = scene;
    const loop = createAuroraLoop({
      scene,
      draw,
      onFrame: (time, work) =>
        frameCounter.note(time, work, cardTimeRef.current),
    });
    loopRef.current = loop;
    // A resized canvas is empty until drawn, so it is drawn at once.
    const observer = new ResizeObserver(([entry]) => {
      sizeRef.current = entry.contentRect;
      draw();
    });
    observer.observe(boxRef.current);
    return () => {
      observer.disconnect();
      loop.stop();
      sceneRef.current = null;
      loopRef.current = null;
    };
  }, [draw, frameCounter]);

  useEffect(() => {
    lookRef.current = look;
    sceneRef.current?.setLook(look);
    loopRef.current?.invalidate();
  }, [look]);

  useEffect(() => {
    loopRef.current?.setRunning(!paused && !reduced);
    loopRef.current?.invalidate();
  }, [paused, reduced]);

  // React's wheel listeners are passive; zooming has to stop the scroll.
  useEffect(() => {
    const box = boxRef.current;
    function zoomWithWheel(event) {
      event.preventDefault();
      sceneRef.current?.zoomBy(Math.exp(-event.deltaY * WHEEL_ZOOM_RATE));
      loopRef.current?.invalidate();
    }
    box.addEventListener("wheel", zoomWithWheel, { passive: false });
    return () => box.removeEventListener("wheel", zoomWithWheel);
  }, []);

  useImperativeHandle(controlsRef, () => {
    const redraw = (change) => {
      const scene = sceneRef.current;
      if (!scene) return;
      change(scene);
      loopRef.current?.invalidate();
    };
    return {
      get motion() {
        return sceneRef.current?.motion ?? lookRef.current.motion;
      },
      get view() {
        return sceneRef.current?.view ?? FRONT_VIEW;
      },
      focus: () => boxRef.current?.focus({ preventScroll: true }),
      setMotion: (motion) => redraw((scene) => scene.setMotion(motion)),
      pulse: () => redraw((scene) => scene.pulse()),
      resetView: () => redraw((scene) => scene.resetView()),
      setView: (view) => redraw((scene) => scene.setView(view)),
      /** As on a fresh page: `look` from its first moment, seen from the front. */
      restart: (fresh) =>
        redraw((scene) => {
          scene.setLook(fresh);
          scene.restart();
          scene.resetView();
        }),
    };
  }, []);

  return (
    <div
      ref={boxRef}
      className="aurora-studio-stage"
      role="img"
      aria-label="Aurora preview. Drag to turn it, scroll or pinch to zoom, tap for an energy pulse, double-click to reset the view."
      tabIndex={-1}
      onDoubleClick={onViewReset}
      {...pointer}
    >
      <canvas
        key={onCard ? "card" : "canvas"}
        ref={canvasRef}
        className="aurora-studio-canvas"
        aria-hidden="true"
      />
      <MoveSymbol ref={symbolRef} motion={shownMotion} />
      <StageFrameRate
        counter={frameCounter}
        still={paused || reduced}
        onCard={onCard}
      />
    </div>
  );
}

function RackButton({ icon, label, pressed, onClick }) {
  return (
    <button
      type="button"
      className="aurora-studio-rack-button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      onClick={onClick}
    >
      <MaterialIcon icon={icon} />
    </button>
  );
}

/** The bar under the fruit: step through the moves, pause, spin, pulse. */
function MoveBar({
  motion,
  paused,
  spin,
  onStep,
  onPause,
  onSpin,
  onSurge,
  onResetView,
}) {
  return (
    <div className="aurora-studio-rack" role="group" aria-label="Move">
      <RackButton
        icon="chevron_left"
        label="Previous move"
        onClick={() => onStep(-1)}
      />
      <span className="aurora-studio-rack-name">{MOTIONS[motion].name}</span>
      <RackButton
        icon="chevron_right"
        label="Next move"
        onClick={() => onStep(1)}
      />
      <span className="aurora-studio-rack-gap" aria-hidden="true" />
      <RackButton
        icon={paused ? "play_arrow" : "pause"}
        label={paused ? "Play" : "Pause"}
        onClick={onPause}
      />
      <RackButton icon="360" label="Spin" pressed={spin} onClick={onSpin} />
      <RackButton icon="bolt" label="Energy pulse" onClick={onSurge} />
      <RackButton
        icon="center_focus_strong"
        label="Reset view"
        onClick={onResetView}
      />
    </div>
  );
}

// ————— The pages' controls —————

function Group({ title, children }) {
  return (
    <section className="aurora-studio-group" aria-label={title}>
      <h3>{title}</h3>
      {children}
    </section>
  );
}

const formatSlider = (value, unit) =>
  unit === "×" ? `${Number((value / 100).toFixed(2))}×` : `${value}${unit}`;

/** A slider for the look's `name` key; `alsoSets` goes with every change. */
function Slider({ name, look, alsoSets }) {
  const { label, min, max, step, unit } = SLIDERS[name];
  return (
    <label className="aurora-studio-slider">
      <span>{label}</span>
      <output>{formatSlider(look[name], unit)}</output>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={look[name]}
        onChange={(event) =>
          changeAuroraLook({ [name]: Number(event.target.value), ...alsoSets })
        }
      />
    </label>
  );
}

function Switch({ label, checked, onChange, className = "" }) {
  return (
    <label className={`aurora-studio-switch ${className}`}>
      <span>{label}</span>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="aurora-studio-switch-track" aria-hidden="true" />
    </label>
  );
}

/** One of SWITCH_GROUPS' groups of switches. */
function Switches({ group, look }) {
  return (
    <div className="aurora-studio-switches">
      {Object.entries(SWITCH_GROUPS[group]).map(([key, label]) => (
        <Switch
          key={key}
          label={label}
          checked={look[key]}
          onChange={(on) => changeAuroraLook({ [key]: on })}
        />
      ))}
    </div>
  );
}

/** One of a few words for the look's `name` key, as a segmented switch. */
function Choices({ name, label, options, look }) {
  return (
    <div className="aurora-studio-choices" role="group" aria-label={label}>
      {options.map(({ value, label: text }) => (
        <button
          key={value}
          type="button"
          className="aurora-studio-choice"
          aria-pressed={look[name] === value}
          onClick={() => changeAuroraLook({ [name]: value })}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

function FieldTile({ field, colors, pressed }) {
  const canvasRef = useRef(null);
  const colorKey = colors.join();
  useEffect(() => {
    drawFieldThumbnail(canvasRef.current, field, colorKey.split(","));
  }, [field, colorKey]);
  return (
    <button
      type="button"
      className="aurora-studio-tile"
      aria-pressed={pressed}
      onClick={() => changeAuroraLook({ mode: field, core: true })}
    >
      <canvas ref={canvasRef} aria-hidden="true" />
      {FIELDS[field]}
    </button>
  );
}

function ColorChip({ label, value, onChange }) {
  return (
    <label className="aurora-studio-chip">
      <i style={{ background: value }} aria-hidden="true" />
      {label}
      <input
        type="color"
        aria-label={`${label} color`}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

/**
 * A shell or leaf colour of its own: while they follow the palette, both
 * first take the palette's, so the other one doesn't jump.
 */
const ownShellOrLeaf = (look, change) =>
  look.match
    ? { body: look.colors[1], petal: look.colors[2], match: false, ...change }
    : change;

function FieldPage({ look }) {
  return (
    <>
      <Group title="Pattern">
        <div className="aurora-studio-tiles">
          {FIELDS.map((name, field) => (
            <FieldTile
              key={name}
              field={field}
              colors={look.colors}
              pressed={look.core && look.mode === field}
            />
          ))}
        </div>
      </Group>
      <Group title="Power">
        <Slider name="size" look={look} />
        <Slider name="gain" look={look} />
        <Slider name="complexity" look={look} />
      </Group>
    </>
  );
}

function ColorPage({ look }) {
  const setPaletteColor = (index, value) => {
    const colors = [...look.colors];
    colors[index] = value;
    changeAuroraLook({ colors, scheme: -1 });
  };
  return (
    <>
      <Group title="Palette">
        <div className="aurora-studio-picks">
          {PALETTES.map(({ name, colors }, scheme) => (
            <button
              key={name}
              type="button"
              className="aurora-studio-pick"
              aria-pressed={look.scheme === scheme}
              onClick={() => changeAuroraLook({ colors, scheme, match: true })}
            >
              <i
                className="aurora-studio-swatch"
                style={{
                  background: `linear-gradient(112deg, ${colors.join(", ")})`,
                }}
                aria-hidden="true"
              />
              {name}
            </button>
          ))}
        </div>
      </Group>
      <Group title="Custom">
        <div className="aurora-studio-chips">
          {["Start", "Center", "End"].map((label, index) => (
            <ColorChip
              key={label}
              label={label}
              value={look.colors[index]}
              onChange={(value) => setPaletteColor(index, value)}
            />
          ))}
          <ColorChip
            label="Shell"
            value={shellColor(look)}
            onChange={(value) =>
              changeAuroraLook(ownShellOrLeaf(look, { body: value }))
            }
          />
          <ColorChip
            label="Leaf"
            value={leafColor(look)}
            onChange={(value) =>
              changeAuroraLook(ownShellOrLeaf(look, { petal: value }))
            }
          />
        </div>
      </Group>
      <Group title="Tones">
        <Switches group="tones" look={look} />
      </Group>
    </>
  );
}

function LayersPage({ look }) {
  return (
    <>
      <Group title="Inside">
        <Switches group="interior" look={look} />
      </Group>
      <Group title="Outside">
        <Switches group="exterior" look={look} />
      </Group>
      <Group title="Around">
        <Switches group="surround" look={look} />
      </Group>
      <Group title="Effects">
        <Switches group="effects" look={look} />
        <Slider name="effects" look={look} />
      </Group>
      <Group title="Second field">
        <select
          className="aurora-studio-select"
          aria-label="Second field"
          value={look.overlay}
          onChange={(event) =>
            changeAuroraLook({ overlay: Number(event.target.value) })
          }
        >
          <option value={-1}>None</option>
          {FIELDS.map((name, field) => (
            <option key={name} value={field}>
              {name}
            </option>
          ))}
        </select>
        {look.overlay >= 0 && <Slider name="opacity" look={look} />}
      </Group>
    </>
  );
}

/**
 * How hard the floating assistant's drawing works the computer: the same
 * choice as Settings › Assistant › Drawing. It is this browser's, not a part
 * of the look, so a look saved on a fast computer doesn't carry it to a slow
 * one.
 */
function DrawingChoice() {
  const { drawing } = useAssistantOptions();
  const auto = useAutoDrawing();
  return (
    <Group title="Drawing">
      <div
        className="aurora-studio-choices"
        role="group"
        aria-label="How hard the floating assistant's drawing works the computer"
      >
        {DRAWINGS.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            className="aurora-studio-choice"
            aria-pressed={drawing === value}
            onClick={() => changeAssistantOptions({ drawing: value })}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="aurora-studio-hint">
        {DRAWING_HINT} {drawingNote(drawing, auto)} It changes the floating
        assistant, not this stage.
      </p>
    </Group>
  );
}

/**
 * What paints her, here and floating on the page: the same choice as
 * Settings › Assistant › Painter, and this browser's for the same reason.
 */
function PainterChoice() {
  const { painter } = useAssistantOptions();
  const onCard = useCardPainter();
  return (
    <Group title="Painter">
      <div
        className="aurora-studio-choices"
        role="group"
        aria-label="What paints the assistant"
      >
        {PAINTERS.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            className="aurora-studio-choice"
            aria-pressed={painter === value}
            onClick={() => changeAssistantOptions({ painter: value })}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="aurora-studio-hint">
        {PAINTER_HINT} {painterNote(painter, onCard)} The stage&rsquo;s frames a
        second show the difference.
      </p>
    </Group>
  );
}

function MotionPage({ look, shownMotion, onPickMotion }) {
  return (
    <>
      <Group title="Moves">
        <div className="aurora-studio-picks">
          {MOTIONS.map(({ name, symbol }, motion) => (
            <button
              key={name}
              type="button"
              className="aurora-studio-pick"
              aria-pressed={shownMotion === motion}
              onClick={() => onPickMotion(motion)}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d={symbol} />
              </svg>
              {name}
            </button>
          ))}
        </div>
      </Group>
      <Group title="Loop">
        <Choices
          name="loop"
          label="How long the assistant moves"
          options={LOOP_CHOICES}
          look={look}
        />
        <p className="aurora-studio-hint">{LOOP_NOTES[look.loop]}</p>
        <Switch
          label="Smooth changes"
          checked={look.smooth}
          onChange={(on) => changeAuroraLook({ smooth: on })}
        />
        <p className="aurora-studio-hint">
          {look.smooth
            ? "A new move or field blends in, without a jump."
            : "A new move or field starts at once, as on the Studio page."}
        </p>
        <Switch
          label="Show moves on hover"
          checked={look.hoverMoves}
          onChange={(on) => changeAuroraLook({ hoverMoves: on })}
        />
        <p className="aurora-studio-hint">
          {look.hoverMoves
            ? "Point at the floating assistant and she goes through her moves, then back to her own."
            : "Pointed at, she keeps to her own move."}
        </p>
      </Group>
      <Group title="When left alone">
        <Switch
          label="Idle moves"
          checked={look.idleMoves}
          onChange={(on) => changeAuroraLook({ idleMoves: on })}
        />
        {look.idleMoves && <Slider name="idleEvery" look={look} />}
        <p className="aurora-studio-hint">
          {look.idleMoves
            ? "Not pointed at, the floating assistant looks around, nods, peeks or waves now and then, then goes back to her own move."
            : "Left alone, she keeps to her own move."}
        </p>
      </Group>
      <DrawingChoice />
      <PainterChoice />
      <Group title="Timing">
        <Slider name="rate" look={look} />
        {/* Choosing a spin speed starts the spin, as on the Studio page. */}
        <Slider name="rotation" look={look} alsoSets={{ spin: true }} />
      </Group>
      <Group title="By itself">
        <Switches group="auto" look={look} />
      </Group>
    </>
  );
}

function SubLabel({ children }) {
  return <p className="aurora-studio-sublabel">{children}</p>;
}

/** What a colour choice's dot shows: its colour, the blend, or a mark. */
function swatchBackground(look, value, own) {
  if (value === "gradient") {
    return `linear-gradient(135deg, ${look.colors.join(", ")})`;
  }
  return messageColor(look, value, own) ?? undefined;
}

const SWATCH_MARKS = Object.freeze({ style: "auto_awesome", none: "block" });

/**
 * One of MESSAGE_INKS' or MESSAGE_FILLS' colours for the look's `name` key,
 * as a row of dots; the last opens a colour picker for `colorName`.
 */
function ColorPicks({
  name,
  colorName,
  label,
  options,
  look,
  colorOf = swatchBackground,
}) {
  return (
    <div className="aurora-studio-swatches" role="group" aria-label={label}>
      {options.map(({ value, label: text }) => {
        const pressed = look[name] === value;
        const dot = (
          <i
            className={`aurora-studio-dot${value === "custom" ? " is-own" : ""}`}
            style={
              value === "custom"
                ? { "--own": look[colorName] }
                : { background: colorOf(look, value, look[colorName]) }
            }
          >
            {SWATCH_MARKS[value] && <MaterialIcon icon={SWATCH_MARKS[value]} />}
          </i>
        );
        if (value === "custom") {
          return (
            <label
              key={value}
              className="aurora-studio-swatch-pick"
              data-pressed={pressed ? "" : undefined}
              title={text}
            >
              {dot}
              <input
                type="color"
                aria-label={text}
                value={look[colorName]}
                onClick={() => changeAuroraLook({ [name]: "custom" })}
                onChange={(event) =>
                  changeAuroraLook({
                    [name]: "custom",
                    [colorName]: event.target.value,
                  })
                }
              />
            </label>
          );
        }
        return (
          <button
            key={value}
            type="button"
            className="aurora-studio-swatch-pick"
            aria-label={text}
            aria-pressed={pressed}
            data-pressed={pressed ? "" : undefined}
            title={text}
            onClick={() => changeAuroraLook({ [name]: value })}
          >
            {dot}
          </button>
        );
      })}
    </div>
  );
}

/** A backdrop colour's dot: its colour, or the palette glow. */
function backdropSwatch(look, value) {
  const shown = { ...look, backdropColor: value };
  if (value === "glow") {
    return `radial-gradient(closest-side, ${backdropColor(shown)}, #02030a)`;
  }
  return backdropColor(shown);
}

/** A frame's dot: its metal, from highlight to shadow. */
function frameSwatch(look, value) {
  const { light, base, dark } = frameTones(look, value);
  return `linear-gradient(135deg, ${light}, ${base} 45%, ${dark})`;
}

/** A lens's dot: its tint from top to bottom. */
function lensSwatch(look, value) {
  const tint = lensTint(look, value);
  return tint ? `linear-gradient(160deg, ${tint.stops.join(", ")})` : undefined;
}

const FACING_NOTES = Object.freeze({
  free: "She spins and turns as she does without glasses, so they are out of sight at times.",
  idle: "Left alone she faces you: no spin, and her moves only sway. Point at her and she turns freely; afterwards she comes back.",
  always:
    "She always faces you and can't be turned; her moves keep their bounce and lean.",
});

const GLASSES_NOTES = Object.freeze({
  wear: "Worn round the fruit: they turn with it, and go out of sight when it turns its back.",
  face: "Flat on the picture: they always face you, whichever way the fruit turns.",
});

function GlassesTile({ shape, label, pressed }) {
  const { frame, brow } = glassesSketch(shape);
  return (
    <button
      type="button"
      className="aurora-studio-tile aurora-studio-frame"
      aria-pressed={pressed}
      onClick={() => changeAuroraLook({ glassesShape: shape, glasses: true })}
    >
      <svg
        viewBox={`0 0 ${SKETCH_BOX.width} ${SKETCH_BOX.height}`}
        aria-hidden="true"
        focusable="false"
      >
        <path d={frame} />
        {brow && <path className="is-brow" d={brow} />}
      </svg>
      {label}
    </button>
  );
}

/** The fruit's glasses: the frame, how it is drawn and worn, its colours. */
function GlassesPage({ look }) {
  return (
    <>
      <Group title="Glasses">
        <Switch
          label="Wear glasses"
          checked={look.glasses}
          onChange={(on) => changeAuroraLook({ glasses: on })}
        />
        <div className="aurora-studio-tiles aurora-studio-frames">
          {GLASSES_SHAPES.map(({ value, label }) => (
            <GlassesTile
              key={value}
              shape={value}
              label={label}
              pressed={look.glasses && look.glassesShape === value}
            />
          ))}
        </div>
      </Group>
      {look.glasses && (
        <>
          <Group title="Style">
            <Choices
              name="glassesStyle"
              label="How the glasses are drawn"
              options={GLASSES_STYLES}
              look={look}
            />
            <SubLabel>On the fruit</SubLabel>
            <Choices
              name="glassesFit"
              label="How the glasses sit"
              options={GLASSES_FITS}
              look={look}
            />
            <p className="aurora-studio-hint">
              {GLASSES_NOTES[look.glassesFit]}
            </p>
            {look.glassesFit === "wear" && (
              <Switch
                label="Arms"
                checked={look.glassesArms}
                onChange={(on) => changeAuroraLook({ glassesArms: on })}
              />
            )}
            <Switch
              label="Bridge between the lenses"
              checked={look.glassesBridge}
              onChange={(on) => changeAuroraLook({ glassesBridge: on })}
            />
          </Group>
          <Group title="Facing">
            <Choices
              name="glassesFacing"
              label="Which way she faces in glasses"
              options={GLASSES_FACINGS}
              look={look}
            />
            <p className="aurora-studio-hint">
              {FACING_NOTES[look.glassesFacing]}
            </p>
            {look.glassesFacing === "idle" && (
              <>
                <Slider name="glassesSway" look={look} />
                <Slider name="glassesReturn" look={look} />
              </>
            )}
          </Group>
          <Group title="Frame">
            <ColorPicks
              name="glassesFrame"
              colorName="glassesFrameOwn"
              label="Frame colour"
              options={GLASSES_FRAMES}
              look={look}
              colorOf={frameSwatch}
            />
            <Slider name="glassesThickness" look={look} />
          </Group>
          <Group title="Lenses">
            <ColorPicks
              name="glassesLens"
              colorName="glassesLensOwn"
              label="Lens colour"
              options={GLASSES_LENSES}
              look={look}
              colorOf={lensSwatch}
            />
            {look.glassesLens !== "none" && (
              <Slider name="glassesTint" look={look} />
            )}
          </Group>
          <Group title="Fit">
            <Slider name="glassesSize" look={look} />
            <Slider name="glassesHeight" look={look} />
          </Group>
        </>
      )}
    </>
  );
}

/**
 * The backdrop behind the floating fruit, and its glass. Turning up a bend,
 * fringe or frost on a solid body also opens the body, or nothing would show.
 */
function BackdropPage({ look }) {
  const plate = look.backdrop !== "none";
  const opens = look.clarity === 0 ? { clarity: 60 } : undefined;
  return (
    <>
      <p className="aurora-studio-sublabel">
        These show on the floating assistant, over the page; the stage here is
        always dark.
      </p>
      <Group title="Backdrop">
        <Choices
          name="backdrop"
          label="Backdrop shape"
          options={BACKDROP_SHAPES}
          look={look}
        />
        {plate && (
          <>
            <SubLabel>Show</SubLabel>
            <Choices
              name="backdropShow"
              label="When the backdrop shows"
              options={BACKDROP_SHOW}
              look={look}
            />
            <SubLabel>Colour</SubLabel>
            <ColorPicks
              name="backdropColor"
              colorName="backdropColorOwn"
              label="Backdrop colour"
              options={BACKDROP_COLORS}
              look={look}
              colorOf={backdropSwatch}
            />
            <Slider name="backdropAlpha" look={look} />
            <Slider name="backdropSize" look={look} />
            <Slider name="backdropSoftness" look={look} />
            <SubLabel>Rim</SubLabel>
            <Choices
              name="backdropRim"
              label="Backdrop rim"
              options={BACKDROP_RIMS}
              look={look}
            />
          </>
        )}
      </Group>
      {plate && (
        <Group title="The picture behind">
          <Slider name="backdropBlur" look={look} />
          <Slider name="backdropDim" look={look} />
          <Slider name="backdropMute" look={look} />
        </Group>
      )}
      <Group title="Glass">
        <Slider name="fruitOpacity" look={look} />
        <Slider name="clarity" look={look} />
        <Slider name="shine" look={look} />
      </Group>
      <Group title="Refraction">
        <Slider name="refraction" look={look} alsoSets={opens} />
        <SubLabel>Lens</SubLabel>
        <Choices name="lens" label="Lens" options={LENS_SHAPES} look={look} />
        <Slider name="fringe" look={look} alsoSets={opens} />
        <Slider name="frost" look={look} alsoSets={opens} />
      </Group>
    </>
  );
}

/** The curator's own words, with replay and back-to-usual buttons. */
function MyWords({ look, onReplay }) {
  return (
    <>
      <div className="aurora-studio-field">
        <textarea
          className="aurora-studio-input aurora-studio-words"
          aria-label="Message"
          placeholder="Nothing shows without words"
          rows={2}
          maxLength={MESSAGE_TEXT_LIMIT}
          value={look.messageText}
          onChange={(event) =>
            changeAuroraLook({ messageText: event.target.value })
          }
        />
        <button
          type="button"
          className="aurora-studio-icon-button"
          aria-label="Write it out again"
          title="Write it out again"
          onClick={onReplay}
        >
          <MaterialIcon icon="replay" />
        </button>
        <button
          type="button"
          className="aurora-studio-icon-button"
          aria-label="Back to the usual words"
          title="Back to the usual words"
          disabled={look.messageText === MIRABELLE_LOOK.messageText}
          onClick={() =>
            changeAuroraLook({ messageText: MIRABELLE_LOOK.messageText })
          }
        >
          <MaterialIcon icon="restart_alt" />
        </button>
      </div>
      <p className="aurora-studio-hint">
        {look.messageText.length} of {MESSAGE_TEXT_LIMIT} letters. Enter starts
        a new line{look.messageLines === "one" && " (Wrap shows it)"}.
      </p>
    </>
  );
}

/** The tips "Random tips" picks from; shuffle shows another in the preview. */
function TipList({ onReplay }) {
  return (
    <>
      <div className="aurora-studio-field">
        <p className="aurora-studio-hint aurora-studio-tips-hint">
          The words above greet you first, then a different tip each time the
          message shows.
        </p>
        <button
          type="button"
          className="aurora-studio-icon-button"
          aria-label="Show another tip"
          title="Show another tip"
          onClick={onReplay}
        >
          <MaterialIcon icon="shuffle" />
        </button>
      </div>
      <ul className="aurora-studio-tips">
        {MIRA_TIPS.map((tip) => (
          <li key={tip}>{tip}</li>
        ))}
      </ul>
    </>
  );
}

function MessagePage({ look, onReplay }) {
  const custom = look.messageFont === "custom";
  return (
    <>
      <Group title="Show">
        <Choices
          name="messageShow"
          label="When the message shows"
          options={MESSAGE_SHOW}
          look={look}
        />
        {look.messageShow === "hover" && (
          <Slider name="messageFirst" look={look} />
        )}
        {look.messageShow !== "off" && (
          <>
            <Slider name="messageIdle" look={look} />
            <p className="aurora-studio-hint">
              {look.messageIdle > 0
                ? "Left alone, she says something or gives a tip in her bubble for a few seconds."
                : "At 0 she never speaks by herself."}
            </p>
          </>
        )}
      </Group>
      <Group title="Words">
        <Choices
          name="messageWords"
          label="Whose words"
          options={MESSAGE_WORDS}
          look={look}
        />
        <MyWords look={look} onReplay={onReplay} />
        {look.messageWords === "tips" && <TipList onReplay={onReplay} />}
      </Group>
      <Group title="Lines">
        <Choices
          name="messageLines"
          label="Lines"
          options={MESSAGE_LINES}
          look={look}
        />
        {look.messageLines === "wrap" && (
          <Slider name="messageWidth" look={look} />
        )}
        <SubLabel>Align</SubLabel>
        <Choices
          name="messageAlign"
          label="Align"
          options={MESSAGE_ALIGN}
          look={look}
        />
      </Group>
      <Group title="Place">
        <Choices
          name="messagePlace"
          label="Side of the assistant"
          options={MESSAGE_PLACES}
          look={look}
        />
        <Slider name="messageGap" look={look} />
        <p className="aurora-studio-hint">
          It goes to the other side when the window has no room, and keeps clear
          of the assistant's buttons.
        </p>
        <SubLabel>Layer</SubLabel>
        <Choices
          name="messageLayer"
          label="Layer"
          options={MESSAGE_LAYERS}
          look={look}
        />
        <p className="aurora-studio-hint">
          {look.messageLayer === "behind"
            ? "Behind the assistant: its glow lies over the words."
            : "In front of the assistant's glow."}
        </p>
        <SubLabel>While dragging</SubLabel>
        <Choices
          name="messageDrag"
          label="While dragging"
          options={MESSAGE_DRAG}
          look={look}
        />
      </Group>
      <Group title="Style">
        <div className="aurora-studio-tiles">
          {MESSAGE_STYLES.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              className="aurora-studio-tile"
              aria-pressed={look.messageStyle === value}
              onClick={() => changeAuroraLook({ messageStyle: value })}
            >
              <span className="aurora-studio-style-sample" aria-hidden="true">
                <AuroraMessage
                  look={{
                    ...look,
                    messageStyle: value,
                    messageSize: 85,
                    messageTail: "none",
                  }}
                  text="Hello"
                />
              </span>
              {label}
            </button>
          ))}
        </div>
      </Group>
      <Group title="Bubble">
        <SubLabel>Shape</SubLabel>
        <Choices
          name="messageShape"
          label="Shape"
          options={MESSAGE_SHAPES}
          look={look}
        />
        <SubLabel>Tail</SubLabel>
        <Choices
          name="messageTail"
          label="Tail"
          options={MESSAGE_TAILS}
          look={look}
        />
        <SubLabel>Border</SubLabel>
        <Choices
          name="messageBorder"
          label="Border"
          options={MESSAGE_BORDERS}
          look={look}
        />
      </Group>
      <Group title="Colors">
        <SubLabel>Text</SubLabel>
        <ColorPicks
          name="messageInk"
          colorName="messageInkColor"
          label="Text color"
          options={MESSAGE_INKS}
          look={look}
        />
        <SubLabel>Background</SubLabel>
        <ColorPicks
          name="messageFill"
          colorName="messageFillColor"
          label="Background color"
          options={MESSAGE_FILLS}
          look={look}
        />
        {look.messageFill !== "style" && look.messageFill !== "none" && (
          <Slider name="messageFillAlpha" look={look} />
        )}
      </Group>
      <Group title="Font">
        <div className="aurora-studio-picks">
          {MESSAGE_FONTS.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              className="aurora-studio-pick aurora-studio-font"
              aria-pressed={look.messageFont === value}
              style={{
                fontFamily: messageFontStack({ ...look, messageFont: value }),
              }}
              onClick={() => changeAuroraLook({ messageFont: value })}
            >
              {label}
            </button>
          ))}
        </div>
        {custom && (
          <>
            <input
              type="text"
              className="aurora-studio-input aurora-studio-font-name"
              aria-label="Font name"
              placeholder="A font on this computer, such as Avenir Next"
              maxLength={FONT_NAME_LIMIT}
              value={look.messageFontCustom}
              onChange={(event) =>
                changeAuroraLook({
                  messageFontCustom: event.target.value.replace(
                    NOT_IN_FONT_NAME,
                    "",
                  ),
                })
              }
            />
            <p className="aurora-studio-hint">
              Any font installed on this computer, by its name. Nothing is
              downloaded; a name it doesn't have shows the usual font.
            </p>
          </>
        )}
      </Group>
      <Group title="Text">
        <Slider name="messageSize" look={look} />
        <div className="aurora-studio-switches">
          <Switch
            label="Bold"
            checked={look.messageBold}
            onChange={(on) => changeAuroraLook({ messageBold: on })}
          />
          <Switch
            label="Italic"
            checked={look.messageItalic}
            onChange={(on) => changeAuroraLook({ messageItalic: on })}
          />
          <Switch
            label="Write itself out"
            checked={look.messageType}
            onChange={(on) => changeAuroraLook({ messageType: on })}
          />
        </div>
      </Group>
    </>
  );
}

// ————— The saved looks page —————

const savedTime = (savedAt) =>
  new Date(savedAt).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

/** "Downloads", a picked folder's name, or null when a page can't know. */
function fileFolderLabel(file) {
  if (!file.folderKnown) return null;
  return file.folder ?? "Downloads";
}

function LookNameInput({ value, placeholder, label, onChange, onEnter }) {
  return (
    <input
      type="text"
      className="aurora-studio-input"
      aria-label={label}
      placeholder={placeholder}
      maxLength={LOOK_NAME_LIMIT}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter") onEnter();
      }}
    />
  );
}

const exportedNote = ({ fileName, folderName }) =>
  folderName
    ? `Saved ${fileName} in “${folderName}”`
    : `Downloaded ${fileName} to your Downloads folder`;

/** Exports, then says where the file went. */
async function exportAndTell(exporting, showToast) {
  try {
    showToast(exportedNote(await exporting));
  } catch (error) {
    console.error("[AuroraStudio] couldn't export a look:", error);
    showToast("Couldn't export that look.");
  }
}

/** Adds a look from a picked file, then says what happened. */
async function importAndTell(file, showToast) {
  try {
    const saved = await importLookFile(file);
    showToast(`Imported “${saved.name}”. Apply it to use it.`);
  } catch (error) {
    if (!(error instanceof AuroraLookFileError)) {
      console.error("[AuroraStudio] couldn't import a look:", error);
    }
    showToast(
      error instanceof AuroraLookFileError
        ? error.message
        : "Couldn't read that file.",
    );
  }
}

/**
 * Opens a folder in the browser's file picker (a page can't open Finder);
 * a look file picked there is imported.
 */
async function openFolderAndTell(opening, showToast) {
  try {
    const file = await opening;
    if (file) await importAndTell(file, showToast);
  } catch (error) {
    console.error("[AuroraStudio] couldn't open the folder:", error);
    showToast("Couldn't open that folder.");
  }
}

/** Where exports go and imports start: a picked folder, or Downloads. */
function LookFolder({ showToast }) {
  const folderName = useLookFolderName();

  async function choose() {
    try {
      const name = await chooseLookFolder();
      if (name) showToast(`Look files now go to “${name}”`);
    } catch (error) {
      console.error("[AuroraStudio] couldn't pick a folder:", error);
      showToast("Couldn't use that folder.");
    }
  }

  async function forget() {
    try {
      await forgetLookFolder();
      showToast("Look files go to your Downloads folder");
    } catch (error) {
      console.error("[AuroraStudio] couldn't forget the folder:", error);
    }
  }

  return (
    <div className="aurora-studio-look-folder">
      <MaterialIcon icon="folder" />
      <span className="aurora-studio-look-folder-place">
        <small>Files go to</small>
        <span title={folderName ?? undefined}>
          {folderName ?? "Your browser's Downloads folder"}
        </span>
      </span>
      {filePickerSupported && (
        <IconButton
          icon="open_in_new"
          label="Open this folder"
          onClick={() => openFolderAndTell(pickLookFile(), showToast)}
        />
      )}
      {folderPickerSupported && (
        <>
          <FooterButton
            icon="folder_open"
            label={folderName ? "Change…" : "Choose folder…"}
            onClick={choose}
          />
          {folderName && (
            <IconButton
              icon="close"
              label="Use the Downloads folder again"
              onClick={forget}
            />
          )}
        </>
      )}
    </div>
  );
}

function IconButton({ icon, label, onClick }) {
  return (
    <button
      type="button"
      className="aurora-studio-icon-button"
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <MaterialIcon icon={icon} />
    </button>
  );
}

/** Save the look on screen by name, or download it as a file. */
function SaveThisLook({ getView, showToast }) {
  const [name, setName] = useState("");

  function save() {
    const saved = saveCurrentLook(name, getView());
    setName("");
    showToast(`Saved “${saved.name}”`);
  }

  return (
    <Group title="This look">
      <div className="aurora-studio-field">
        <LookNameInput
          value={name}
          placeholder={nextLookName()}
          label="Name for this look"
          onChange={setName}
          onEnter={save}
        />
        <FooterButton icon="bookmark_add" label="Save" onClick={save} />
      </div>
      <div className="aurora-studio-saved-files">
        <FooterButton
          icon="download"
          label="Export as file"
          onClick={() =>
            exportAndTell(exportCurrentLook(name, getView()), showToast)
          }
        />
        <ImportButton showToast={showToast} />
      </div>
      <LookFolder showToast={showToast} />
      <p className="aurora-studio-hint">
        Saved looks stay in this browser. Export makes a .json file you can
        import later, or on another computer. A web page only sees a folder's
        name, never its full path.
      </p>
    </Group>
  );
}

function ImportButton({ showToast }) {
  const picker = useRef(null);

  function fromInput(event) {
    const [file] = event.target.files;
    // The same file can be picked again.
    event.target.value = "";
    if (file) importFile(file);
  }

  // Chrome's picker opens in the look folder; others use the plain input.
  async function pick() {
    try {
      const file = await pickLookFile();
      if (file === undefined) picker.current?.click();
      else if (file) importFile(file);
    } catch (error) {
      console.error("[AuroraStudio] couldn't open the file picker:", error);
      picker.current?.click();
    }
  }

  function importFile(file) {
    return importAndTell(file, showToast);
  }

  return (
    <>
      <FooterButton icon="upload" label="Import a file…" onClick={pick} />
      <input
        ref={picker}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={fromInput}
      />
    </>
  );
}

/** "Downloads / file.json" or "Imported from file.json"; folder opens. */
function SavedLookFile({ saved, showToast }) {
  const { file } = saved;
  if (!file) {
    return (
      <span className="aurora-studio-saved-file">
        Only in this browser · not exported yet
      </span>
    );
  }
  const folder = fileFolderLabel(file);
  const when = `${file.imported ? "Imported" : "Exported"} ${savedTime(file.at)}`;
  return (
    <span className="aurora-studio-saved-file" title={when}>
      {folder && filePickerSupported ? (
        <button
          type="button"
          className="aurora-studio-saved-folder"
          title={`Open “${folder}”`}
          onClick={() =>
            openFolderAndTell(openLookFileFolder(saved.id), showToast)
          }
        >
          <MaterialIcon icon="folder_open" />
          {folder}
        </button>
      ) : (
        <span className="aurora-studio-saved-folder-text">
          {folder ?? "Imported from"}
        </span>
      )}
      <span className="aurora-studio-saved-file-name">/ {file.name}</span>
    </span>
  );
}

function SavedLookRow({ saved, getView, onApply, showToast }) {
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(saved.name);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  function finishRename() {
    setRenaming(false);
    if (draft.trim() && draft !== saved.name) {
      setDraft(renameLook(saved.id, draft));
    } else {
      setDraft(saved.name);
    }
  }

  return (
    <li className="aurora-studio-saved-look">
      {renaming ? (
        <LookNameInput
          value={draft}
          label={`New name for ${saved.name}`}
          onChange={setDraft}
          onEnter={finishRename}
        />
      ) : (
        <div className="aurora-studio-saved-info">
          <button
            type="button"
            className="aurora-studio-saved-name"
            title="Apply this look"
            onClick={() => onApply(saved)}
          >
            <span>{saved.name}</span>
            <small>Saved {savedTime(saved.savedAt)}</small>
          </button>
          <SavedLookFile saved={saved} showToast={showToast} />
        </div>
      )}
      {renaming ? (
        <IconButton icon="check" label="Done" onClick={finishRename} />
      ) : confirmingDelete ? (
        <>
          <FooterButton
            icon="delete"
            label="Delete"
            onClick={() => {
              deleteLook(saved.id);
              showToast(`Deleted “${saved.name}”`);
            }}
          />
          <IconButton
            icon="close"
            label="Keep it"
            onClick={() => setConfirmingDelete(false)}
          />
        </>
      ) : (
        <>
          <FooterButton
            icon="check"
            label="Apply"
            onClick={() => onApply(saved)}
          />
          <IconButton
            icon="save"
            label="Replace with the look now"
            onClick={() => {
              overwriteLook(saved.id, getView());
              showToast(`Updated “${saved.name}”`);
            }}
          />
          <IconButton
            icon="download"
            label="Export as file"
            onClick={() => exportAndTell(exportLook(saved), showToast)}
          />
          <IconButton
            icon="edit"
            label="Rename"
            onClick={() => {
              setDraft(saved.name);
              setRenaming(true);
            }}
          />
          <IconButton
            icon="delete"
            label="Delete"
            onClick={() => setConfirmingDelete(true)}
          />
        </>
      )}
    </li>
  );
}

function SavedPage({ getView, onApply, showToast }) {
  const looks = useAuroraLooks();
  return (
    <>
      <SaveThisLook getView={getView} showToast={showToast} />
      <Group title={`Saved looks · ${looks.length}`}>
        {looks.length === 0 ? (
          <p className="aurora-studio-hint">
            None yet. Save this look, or import a file.
          </p>
        ) : (
          <ul className="aurora-studio-saved-list">
            {looks.map((saved) => (
              <SavedLookRow
                key={saved.id}
                saved={saved}
                getView={getView}
                onApply={onApply}
                showToast={showToast}
              />
            ))}
          </ul>
        )}
      </Group>
    </>
  );
}

function FooterButton({ icon, label, disabled, onClick }) {
  return (
    <button
      type="button"
      className="aurora-studio-action"
      disabled={disabled}
      onClick={onClick}
    >
      <MaterialIcon icon={icon} />
      {label}
    </button>
  );
}

// ————— The window —————

function useToast() {
  const [toast, setToast] = useState(null);
  const timer = useRef(0);
  const showToast = useCallback((text) => {
    clearTimeout(timer.current);
    // A fresh object each time, so the same words show again.
    setToast({ text });
    timer.current = setTimeout(() => setToast(null), TOAST_MS);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return [toast, showToast];
}

/**
 * A modal <dialog> keeps the keyboard inside itself and makes the page
 * behind it inert. The stage takes the focus, so the move keys work at once.
 */
function useShownAsModal(dialogRef, stage) {
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    stage.current?.focus();
    return () => dialog.close();
  }, [dialogRef, stage]);
}

const isTyping = (target) =>
  Boolean(target.closest?.("input, select, textarea"));

/**
 * @param {object} props
 * @param {() => void} props.onClose
 */
export default function AuroraStudio({ onClose }) {
  const dialogRef = useRef(null);
  const stage = useRef(null);
  const pressedOnBackdrop = useRef(false);
  const titleId = useId();
  useShownAsModal(dialogRef, stage);
  const { dragProps, gripProps } = useMovableDialog(dialogRef, "auroraStudio");
  const look = useAuroraLook();
  const bookmark = useAuroraBookmark();
  const inUse = useAssistantLook() === "aurora";
  // The last page comes back with Appearance > Reopen dialogs: As left.
  const [page, setPage] = useDialogTab("auroraStudio", "field", isStudioPage);
  // And how far down that page was left.
  const pageRef = useRef(null);
  useDialogScroll(pageRef, "auroraStudio", page);
  // Pause and Play are the floating assistant's too, while Aurora is the
  // assistant: its Movement option (Settings > Assistant), so it stops and
  // starts with the stage. Otherwise they are the stage's alone.
  const { movement } = useAssistantOptions();
  const [stagePaused, setStagePaused] = useState(false);
  const paused = inUse ? movement === "paused" : stagePaused;

  /** Pauses or plays: `change` is the new state, or works it out from the old. */
  function setPaused(change) {
    const next = typeof change === "function" ? change(paused) : change;
    if (next === paused) return;
    if (!inUse) {
      setStagePaused(next);
      return;
    }
    if (next) movementBeforePause = movement;
    changeAssistantOptions({ movement: next ? "paused" : movementBeforePause });
  }

  // The move and field on screen, which "Cycle" switches move on by themselves.
  const [shown, setShown] = useState({ motion: look.motion, field: look.mode });
  const [toast, showToast] = useToast();
  // Bumped to write the message preview out again.
  const [replays, setReplays] = useState(0);
  // The tip the preview shows with "Random tips"; replay picks another.
  const [previewTip, setPreviewTip] = useState(() => randomTip());

  const onShown = useCallback((motion, field) => {
    setShown((was) =>
      was.motion === motion && was.field === field ? was : { motion, field },
    );
  }, []);

  function pickMotion(motion) {
    changeAuroraLook({ motion });
    // Again from its start, even when it is the move already showing.
    stage.current?.setMotion(motion);
    setPaused(false);
  }

  function stepMotion(step) {
    const from = stage.current?.motion ?? look.motion;
    pickMotion((from + step + MOTIONS.length) % MOTIONS.length);
  }

  function surge() {
    stage.current?.pulse();
    tellFloatingFruit({ kind: "pulse" });
    setPaused(false);
  }

  function resetView() {
    stage.current?.resetView();
    tellFloatingFruit({ kind: "reset" });
    showToast("View reset");
  }

  function shuffle() {
    showToast(shuffleAuroraLook());
    setPaused(false);
  }

  function resetAll() {
    resetAuroraLook();
    stage.current?.restart(getAuroraLook());
    setPaused(false);
    showToast("Default look restored");
  }

  function saveLook() {
    saveAuroraBookmark(stage.current?.view ?? FRONT_VIEW);
    showToast("Look saved on this device");
  }

  // A look and the view it was seen from: the bookmark or a saved look.
  function applySaved({ look: savedLook, view }) {
    changeAuroraLook(savedLook);
    stage.current?.setView(view);
    stage.current?.setMotion(savedLook.motion);
    setPaused(false);
  }

  function recall() {
    if (!bookmark) return;
    applySaved(bookmark);
    showToast("Saved look restored");
  }

  const getView = () => stage.current?.view ?? FRONT_VIEW;

  // Keys pressed here must not work the page's own shortcuts. The Studio's:
  // 1-9 and the arrows pick a move, Space pauses.
  function studioKeys(event) {
    event.stopPropagation();
    if (
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      isTyping(event.target)
    ) {
      return;
    }
    if (/^[1-9]$/.test(event.key)) {
      pickMotion(Number(event.key) - 1);
    } else if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      stepMotion(event.key === "ArrowRight" ? 1 : -1);
    } else if (event.key === " " && event.target.tagName !== "BUTTON") {
      event.preventDefault();
      setPaused((was) => !was);
    }
  }

  function closeOnEscape(event) {
    // Escape asks the browser to close the dialog; closing is the host's to do.
    event.preventDefault();
    onClose();
  }

  // The dialog has no padding, so only its backdrop reports itself.
  function notePressOnBackdrop(event) {
    pressedOnBackdrop.current = event.target === dialogRef.current;
  }

  // A drag that ends outside the window also ends as a click on the backdrop,
  // and must not close it.
  function closeOnBackdropClick(event) {
    if (
      backdropClickCloses() &&
      pressedOnBackdrop.current &&
      event.target === dialogRef.current
    ) {
      onClose();
    }
  }

  const fieldName = look.core ? FIELDS[shown.field] : "Off";
  const paletteName = PALETTES[look.scheme]?.name ?? "Custom";

  // In <body>, so no page layout can hide it.
  return createPortal(
    <dialog
      ref={dialogRef}
      className="aurora-studio"
      aria-labelledby={titleId}
      onCancel={closeOnEscape}
      onMouseDown={notePressOnBackdrop}
      onClick={closeOnBackdropClick}
      onKeyDown={studioKeys}
      onKeyUp={(event) => event.stopPropagation()}
    >
      <header className="aurora-studio-bar" {...dragProps}>
        <h2 id={titleId} className="aurora-studio-title">
          <MaterialIcon icon="auto_awesome" />
          Aurora studio
        </h2>
        <p className="aurora-studio-note">
          {inUse
            ? "Changes show on the assistant at once."
            : "The assistant is the 3D plum. Switch it on below to use Aurora."}
        </p>
        <button
          type="button"
          className="aurora-studio-icon-button"
          aria-label="Close Aurora studio"
          title="Close"
          onClick={onClose}
        >
          <MaterialIcon icon="close" />
        </button>
      </header>
      <div className="aurora-studio-body">
        <div
          className="aurora-studio-view"
          style={{ background: stageBackground(look) }}
        >
          <AuroraStage
            look={look}
            paused={paused}
            shownMotion={shown.motion}
            controlsRef={stage}
            onShown={onShown}
            onTap={surge}
            onViewReset={resetView}
          />
          <p className="aurora-studio-names" aria-hidden="true">
            {fieldName} · {paletteName}
          </p>
          <p
            className="aurora-studio-toast"
            role="status"
            data-shown={toast ? "" : undefined}
          >
            {toast?.text}
          </p>
          {page === "message" && look.messageShow !== "off" && (
            <div
              className="aurora-studio-preview"
              data-place={look.messagePlace}
              aria-hidden="true"
            >
              <AuroraMessage
                key={`${look.messageStyle} ${look.messageType} ${replays}`}
                look={look}
                text={
                  look.messageWords === "tips" ? previewTip : look.messageText
                }
                playing
              />
            </div>
          )}
          <MoveBar
            motion={shown.motion}
            paused={paused}
            spin={look.spin}
            onStep={stepMotion}
            onPause={() => setPaused((was) => !was)}
            onSpin={() => changeAuroraLook({ spin: !look.spin })}
            onSurge={surge}
            onResetView={resetView}
          />
        </div>
        <div className="aurora-studio-side">
          <div
            className="aurora-studio-pages"
            role="group"
            aria-label="Studio pages"
          >
            {PAGES.map(({ id, label, icon }) => (
              <button
                key={id}
                type="button"
                className="aurora-studio-page-button"
                aria-pressed={page === id}
                onClick={() => setPage(id)}
              >
                <MaterialIcon icon={icon} />
                {label}
              </button>
            ))}
          </div>
          {/* Keyed so each page starts at the top, unless reopened on it. */}
          <div key={page} ref={pageRef} className="aurora-studio-page">
            {page === "field" && <FieldPage look={look} />}
            {page === "color" && <ColorPage look={look} />}
            {page === "layers" && <LayersPage look={look} />}
            {page === "glasses" && <GlassesPage look={look} />}
            {page === "motion" && (
              <MotionPage
                look={look}
                shownMotion={shown.motion}
                onPickMotion={pickMotion}
              />
            )}
            {page === "backdrop" && <BackdropPage look={look} />}
            {page === "saved" && (
              <SavedPage
                getView={getView}
                onApply={(saved) => {
                  applySaved(saved);
                  showToast(`Applied “${saved.name}”`);
                }}
                showToast={showToast}
              />
            )}
            {page === "message" && (
              <MessagePage
                look={look}
                onReplay={() => {
                  setReplays((count) => count + 1);
                  setPreviewTip((previous) => randomTip(previous));
                }}
              />
            )}
          </div>
        </div>
      </div>
      <footer className="aurora-studio-footer">
        <Switch
          className="aurora-studio-use"
          label="Use Aurora as the assistant"
          checked={inUse}
          onChange={(on) => setAssistantLook(on ? "aurora" : "plum")}
        />
        <div className="aurora-studio-actions">
          <FooterButton icon="shuffle" label="Shuffle" onClick={shuffle} />
          <FooterButton
            icon="restart_alt"
            label="Reset all"
            onClick={resetAll}
          />
          <FooterButton
            icon="bookmark_add"
            label="Save look"
            onClick={saveLook}
          />
          <FooterButton
            icon="history"
            label="Recall"
            disabled={!bookmark}
            onClick={recall}
          />
        </div>
      </footer>
      <DialogResizeGrip {...gripProps} />
    </dialog>,
    document.body,
  );
}
