/**
 * The Aurora Studio: the curator's own Studio page for the Aurora assistant,
 * in a window over Mirabelle. Every change is the floating fruit's look at
 * once (auroraStore), kept in this browser.
 *
 * Left, the fruit on its dark stage with the move bar under it: drag to turn
 * it, pinch or scroll to zoom, tap for the energy pulse, double-click to put
 * the view back. Right, the Field, Color, Layers and Motion pages. Along the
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

import { setAssistantLook, useAssistantLook } from "../assistantLook";
import { MoveSymbol, placeSymbol, useMotionReduced } from "./AuroraFruit";
import { drawFieldThumbnail } from "./auroraFields";
import {
  FIELDS,
  MOTIONS,
  PALETTES,
  SLIDERS,
  SWITCH_GROUPS,
  leafColor,
  lookColors,
  mixColor,
  shellColor,
} from "./auroraLook";
import { createAuroraLoop } from "./auroraLoop";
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
  { id: "motion", label: "Motion", icon: "animation" },
]);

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
    if (pinchBefore) scene.zoomBy(spread() / pinchBefore);
    else scene.dragBy(event.clientX - last[0], event.clientY - last[1]);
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
    if (pointers.current.size === 0) sceneRef.current?.hold(false);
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

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const scene = sceneRef.current;
    const size = sizeRef.current;
    if (!canvas || !scene || !size?.width || !size.height) return;
    const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
    const width = Math.round(size.width * ratio);
    const height = Math.round(size.height * ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const unit = stageUnit(size.width, size.height);
    scene.paint(canvas.getContext("2d"), {
      unit,
      ratio,
      glassPixels: scene.glassPixelsFor(unit, ratio),
    });
    const symbol = symbolRef.current;
    if (symbol)
      symbol.style.width = `${Math.max(18, Math.min(56, unit * 0.2))}px`;
    placeSymbol(symbol, scene.symbolPlacement(size.width, size.height, unit));
    shownRef.current(scene.motion, scene.field);
  }, []);

  // Before the first paint, so the stage never shows empty.
  useLayoutEffect(() => {
    const scene = createAuroraScene({ look: lookRef.current, detail: "full" });
    scene.restart();
    sceneRef.current = scene;
    const loop = createAuroraLoop({ scene, draw });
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
  }, [draw]);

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
        ref={canvasRef}
        className="aurora-studio-canvas"
        aria-hidden="true"
      />
      <MoveSymbol ref={symbolRef} motion={shownMotion} />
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
  const [page, setPage] = useState("field");
  const [paused, setPaused] = useState(false);
  // The move and field on screen, which "Cycle" switches move on by themselves.
  const [shown, setShown] = useState({ motion: look.motion, field: look.mode });
  const [toast, showToast] = useToast();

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
    setPaused(false);
  }

  function resetView() {
    stage.current?.resetView();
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

  function recall() {
    if (!bookmark) return;
    changeAuroraLook(bookmark.look);
    stage.current?.setView(bookmark.view);
    stage.current?.setMotion(bookmark.look.motion);
    setPaused(false);
    showToast("Saved look restored");
  }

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
    if (pressedOnBackdrop.current && event.target === dialogRef.current) {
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
          {/* Keyed so each page starts scrolled to the top. */}
          <div key={page} className="aurora-studio-page">
            {page === "field" && <FieldPage look={look} />}
            {page === "color" && <ColorPage look={look} />}
            {page === "layers" && <LayersPage look={look} />}
            {page === "motion" && (
              <MotionPage
                look={look}
                shownMotion={shown.motion}
                onPickMotion={pickMotion}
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
