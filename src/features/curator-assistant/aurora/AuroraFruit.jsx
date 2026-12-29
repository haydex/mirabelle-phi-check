import React, {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { describeError } from "@/lib/describeError";
import {
  cappedPixelRatio,
  getGraphicsProfile,
  subscribeGraphics,
} from "@/lib/graphicsQuality";
import { getSavingOptions, subscribeSavingOptions } from "@/lib/savingOptions";

import {
  floatingMaxFps,
  noteCardGone,
  noteFullFrame,
  noteWorkerGone,
  useCardPainter,
  useFloatingDrawing,
  useWorkerAllowed,
} from "./auroraDrawing";
import { floatingFrames } from "./auroraFrames";
import { MOTIONS, SUCCESS_SPARKLE, symbolStyle } from "./auroraLook";
import { createAuroraLoop, motionIsReduced } from "./auroraLoop";
import { canDrawRemotely, createRemoteFruit } from "./auroraRemote";
import { useAuroraLook } from "./auroraStore";
import FruitBackdrop, { placeBackdrop } from "./FruitBackdrop";
import { onStageAction } from "./stageActions";

import "./AuroraFruit.css";

// The canvas reaches past the launcher on every side (CANVAS_SCALE, also in
// AuroraFruit.css), so the glow, leaf and rings have room while the fruit's
// body fills the launcher: the launcher is UNITS_ACROSS of the fruit's units
// wide, and the picture is raised by LIFT units to centre the body in it.
const CANVAS_SCALE = 1.6;
const UNITS_ACROSS = 2.25;
const LIFT = 0.3;
// How long it moves after it appears or is let go of, then rests until the
// pointer comes back: the look's loop "A while" (under the Memory panel's
// "Rest the assistant button"), or "Once", one beat of its move at its speed.
const REST_AFTER_MS = 12000;
const BEAT_MS = 3800;
// The light drawing (auroraDrawing) moves for one beat and this long more,
// in which an idle move blends back into her own move and settles.
const SETTLE_MS = 1400;
const MAX_PIXEL_RATIO = 2;

/** Whether motion is reduced, by the system or Appearance, kept up to date. */
export function useMotionReduced() {
  const [reduced, setReduced] = useState(motionIsReduced);
  useEffect(() => {
    const update = () => setReduced(motionIsReduced());
    const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    media?.addEventListener?.("change", update);
    // Appearance's Reduced motion setting is an attribute on the page.
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-motion"],
    });
    return () => {
      media?.removeEventListener?.("change", update);
      observer.disconnect();
    };
  }, []);
  return reduced;
}

/**
 * Whether the page is on show, not in a hidden tab, kept up to date. A hidden
 * page gets no frames of its own, but her worker might: she is stopped.
 */
function usePageShown() {
  const [shown, setShown] = useState(() => !document.hidden);
  useEffect(() => {
    const update = () => setShown(!document.hidden);
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  return shown;
}

function useRestAnimations() {
  return useSyncExternalStore(subscribeSavingOptions, getSavingOptions)
    .restAnimations;
}

/**
 * How long the floating fruit moves, in milliseconds, after it appears or is
 * let go of, before it rests: one beat of its move for the loop "Once", a
 * beat and time to settle for the light drawing, else a while.
 */
function moveTime(look, light) {
  const beat = (BEAT_MS * 100) / look.rate;
  if (light) return beat + (SETTLE_MS * 100) / look.rate;
  return look.loop === "once" ? beat : REST_AFTER_MS;
}

/**
 * What a frame of a fruit `size` CSS pixels across is drawn to: the canvas's
 * side in CSS pixels and in its own, and the fruit's unit.
 */
function viewOf(size, light) {
  const ratio = cappedPixelRatio(
    Math.min(MAX_PIXEL_RATIO, getGraphicsProfile().pixelRatio),
  );
  const side = size * CANVAS_SCALE;
  return {
    side,
    unit: size / UNITS_ACROSS,
    ratio,
    pixels: Math.round(side * ratio),
    lift: LIFT,
    light,
  };
}

/** Puts the move's symbol where the scene placed it, or hides it (null). */
export function placeSymbol(node, place) {
  if (!node) return;
  if (!place) {
    node.style.visibility = "hidden";
    return;
  }
  node.style.visibility = "visible";
  node.style.left = `${place.left}px`;
  node.style.top = `${place.top}px`;
  node.style.transform = `translate(-50%, -50%) rotate(${place.rotate}deg) scale(${place.scale})`;
}

/** The move's reaction symbol, in its colour and glow, placed by placeSymbol. */
export function MoveSymbol({ motion, width, ref }) {
  return (
    <svg
      ref={ref}
      className="aurora-fruit-symbol"
      viewBox="-3 -3 30 30"
      aria-hidden="true"
      focusable="false"
      style={{ width, ...symbolStyle(motion) }}
    >
      <path d={MOTIONS[motion].symbol} />
      {motion === 1 && <path d={SUCCESS_SPARKLE} fill="white" />}
    </svg>
  );
}

/**
 * Does to `scene` what the curator did to the fruit on the Studio's stage
 * (stageActions). `moving` is false for a fruit that is a still picture: it
 * turns with the drag, but neither glides on afterwards nor pulses.
 */
function applyStageAction(scene, action, moving) {
  switch (action.kind) {
    case "press":
      scene.stop();
      scene.hold(true);
      break;
    case "drag":
      scene.dragBy(action.dx, action.dy);
      // A still fruit never spends the drag's speed, so it would glide on
      // from it the moment it played again.
      if (!moving) scene.stop();
      break;
    case "release":
      scene.hold(false);
      break;
    case "reset":
      scene.resetView();
      break;
    case "pulse":
      if (moving) scene.pulse();
      break;
    default:
      break;
  }
}

/**
 * The Aurora assistant: the curator's fruit of light, drawn on a canvas.
 *
 * @param {object} props
 * @param {number} props.size - The launcher's size in CSS pixels.
 * @param {React.Ref} [props.plumRef] - Receives the same controls as the 3D
 *   plum's (rotateBy, glide, spin, stop, resetOrientation), with hold and
 *   pulse.
 * @param {boolean} [props.awake] - Pointer or keyboard on it: keep moving.
 * @param {boolean} [props.paused] - Out of sight: draw nothing new.
 * @param {boolean} [props.still] - A picture only, never moving.
 * @param {boolean} [props.card] - False keeps it on the 2D canvas whatever
 *   the painter: for a small picture that never moves, which isn't worth one
 *   of the few contexts a graphics card gives a page.
 */
export default function AuroraFruit({
  size,
  plumRef,
  awake = false,
  paused = false,
  still = false,
  card = true,
}) {
  const canvasRef = useRef(null);
  const symbolRef = useRef(null);
  const plateRef = useRef(null);
  const lensRef = useRef(null);
  const sceneRef = useRef(null);
  const loopRef = useRef(null);
  const sizeRef = useRef(size);
  const restTimer = useRef(0);
  const look = useAuroraLook();
  const lookRef = useRef(look);
  const drawing = useFloatingDrawing();
  const light = drawing === "light";
  const lightRef = useRef(light);
  const onCard = useCardPainter() && card;
  const workerAllowed = useWorkerAllowed();
  // Where she is drawn. The graphics card's painter works in a worker of its
  // own wherever the browser can ("worker"), so that she takes none of the
  // page's time; else on the page ("card"), as the 2D canvas's painter always
  // does ("canvas"). A canvas keeps to the kind it first served, so each has
  // its own (the key below).
  const drawnBy = !onCard
    ? "canvas"
    : workerAllowed && canDrawRemotely()
      ? "worker"
      : "card";
  const drawnByRef = useRef(drawnBy);
  // auroraPainter, loaded with the scene when the page draws her.
  const painterRef = useRef(null);
  // What the last frame showed, for a backdrop that has just appeared.
  const drawnRef = useRef(null);
  // The graphics card's time over a frame lately, when the page draws her.
  const cardTimeRef = useRef(null);
  const runningRef = useRef(false);
  const reduced = useMotionReduced();
  const pageShown = usePageShown();
  const restAnimations = useRestAnimations();
  const [ready, setReady] = useState(false);
  const [lively, setLively] = useState(true);
  const [shownMotion, setShownMotion] = useState(look.motion);

  const restAfter = useRef(REST_AFTER_MS);
  // Before the effects below, which wake it with this time.
  useLayoutEffect(() => {
    restAfter.current = moveTime(look, light);
  }, [look, light]);

  const wake = useCallback(() => {
    setLively(true);
    clearTimeout(restTimer.current);
    restTimer.current = setTimeout(() => setLively(false), restAfter.current);
  }, []);

  /** Puts her symbol and her backdrop where a frame showed her. */
  const showDrawn = useCallback((drawn) => {
    drawnRef.current = drawn;
    placeSymbol(symbolRef.current, drawn.symbol);
    if (plateRef.current || lensRef.current) {
      placeBackdrop([plateRef.current, lensRef.current], drawn.body);
    }
    setShownMotion(drawn.motion);
  }, []);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const scene = sceneRef.current;
    if (!canvas || !scene) return;
    // Her worker draws her, and tells what each frame showed (startRemote).
    if (scene.remote) {
      loopRef.current.invalidate();
      if (drawnRef.current) showDrawn(drawnRef.current);
      return;
    }
    // None from a canvas that is about to be replaced (auroraPainter).
    const context = painterRef.current.auroraContext(
      canvas,
      drawnByRef.current === "card",
    );
    if (!context) return;
    const {
      side,
      unit,
      ratio,
      pixels,
      lift,
      light: isLight,
    } = viewOf(sizeRef.current, lightRef.current);
    if (canvas.width !== pixels) {
      canvas.width = pixels;
      canvas.height = pixels;
    }
    const started = performance.now();
    scene.paint(context, {
      unit,
      ratio,
      glassPixels: scene.glassPixelsFor(unit, ratio),
      lift,
      backdrop: false,
      light: isLight,
    });
    // For Auto: how long this computer takes over a moving full frame.
    if (runningRef.current && !isLight) {
      noteFullFrame(performance.now() - started);
    }
    cardTimeRef.current = context.cardTime ?? null;
    showDrawn({
      motion: scene.motion,
      symbol: scene.symbolPlacement(side, side, unit, lift),
      body: scene.bodyPlacement(side, side, unit, lift),
    });
  }, [showDrawn]);

  /**
   * Has a worker draw her on `canvas`, off the page's thread. The page keeps
   * stand-ins for her scene and her loop, which pass on what it asks.
   */
  const startRemote = useCallback(
    (canvas) => {
      const fruit = createRemoteFruit(canvas, {
        look: lookRef.current,
        detail: "small",
        idles: true,
        view: () => viewOf(sizeRef.current, lightRef.current),
        onReady: () => setReady(true),
        onFrame(frame) {
          showDrawn(frame);
          // Drawn at rest: no speed to tell of.
          if (frame.time === undefined) return;
          floatingFrames.note(frame.time, frame.work, frame.card);
          if (!lightRef.current) noteFullFrame(frame.paint);
        },
        onIdled: wake,
        onGone: (why) => (why === "card" ? noteCardGone() : noteWorkerGone()),
      });
      if (!fruit) {
        noteWorkerGone();
        return;
      }
      sceneRef.current = fruit.scene;
      loopRef.current = fruit.loop;
      // Its first picture, also for a fruit that never moves.
      fruit.loop.invalidate();
    },
    [showDrawn, wake],
  );

  /** Draws her on the page's own thread. Returns what calls it off. */
  const startLocal = useCallback(() => {
    let cancelled = false;
    Promise.all([import("./auroraScene"), import("./auroraPainter")])
      .then(([{ createAuroraScene }, painter]) => {
        if (cancelled) return;
        painterRef.current = painter;
        const scene = createAuroraScene({
          look: lookRef.current,
          detail: "small",
          idles: true,
        });
        scene.restart();
        sceneRef.current = scene;
        loopRef.current = createAuroraLoop({
          scene,
          draw,
          // The screen's own frames up to 60 a second, as on the Studio's
          // stage; fewer for the light drawing, the 2D canvas, and from Auto
          // on a computer that takes long over each one (auroraDrawing).
          maxFps: () =>
            floatingMaxFps(lightRef.current, drawnByRef.current === "card"),
          // For the Studio's readout, where she is compared with its stage.
          onFrame: (time, work) =>
            floatingFrames.note(time, work, cardTimeRef.current),
        });
        // Its first picture, also for a fruit that never moves (still, or
        // reduced motion).
        loopRef.current.invalidate();
        setReady(true);
      })
      .catch((error) => {
        console.warn(
          "[assistant] the Aurora fruit couldn't start:",
          describeError(error),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [draw]);

  // Her scene and her loop for the canvas in use. Another way of drawing her
  // has a new canvas (its key below) and starts afresh. Before the browser
  // paints, and ahead of the other effects that draw, so none paints the new
  // canvas the old way.
  useLayoutEffect(() => {
    drawnByRef.current = drawnBy;
    const canvas = canvasRef.current;
    const callOff = drawnBy === "worker" ? startRemote(canvas) : startLocal();
    return () => {
      callOff?.();
      loopRef.current?.stop();
      loopRef.current = null;
      sceneRef.current = null;
      painterRef.current?.releaseAuroraContext(canvas);
      setReady(false);
    };
  }, [drawnBy, startRemote, startLocal]);

  // Her worker is told how many frames she may have, and draws to what it was
  // last told: the page tells it again when the screen's pixels or Graphics
  // quality change. (On the page, her loop asks both at every frame.)
  useEffect(() => {
    loopRef.current?.setPace?.(floatingMaxFps(light, true));
  }, [light, drawing, ready]);
  useEffect(() => {
    const redraw = () => loopRef.current?.invalidate();
    window.addEventListener("resize", redraw);
    const unsubscribe = subscribeGraphics(redraw);
    return () => {
      window.removeEventListener("resize", redraw);
      unsubscribe();
    };
  }, []);

  // Moves for a while on arriving, as the plum floats a few times, and again
  // when its loop or its drawing is changed, to show it.
  useEffect(() => {
    wake();
    return () => clearTimeout(restTimer.current);
  }, [wake, look.loop, light]);

  // The other drawing shows at once, moving or resting.
  useLayoutEffect(() => {
    lightRef.current = light;
    loopRef.current?.invalidate();
  }, [light]);

  // A changed look is drawn at once, moving or resting. Before the browser
  // paints, so a backdrop that has just appeared is already in its place.
  useLayoutEffect(() => {
    lookRef.current = look;
    sceneRef.current?.setLook(look);
    loopRef.current?.invalidate();
    draw();
  }, [look, draw]);

  // Pointed at, it shows its moves and turns freely (the scene's setAwake).
  useEffect(() => {
    if (!ready) return;
    sceneRef.current?.setAwake(awake && !still);
    loopRef.current?.invalidate();
  }, [awake, still, ready]);

  // Rests a while after the pointer leaves, not at once.
  const wasAwake = useRef(awake);
  useEffect(() => {
    if (wasAwake.current && !awake) wake();
    wasAwake.current = awake;
  }, [awake, wake]);

  // Turned, let go, reset and pulsed with the fruit on the Studio's stage.
  useEffect(
    () =>
      onStageAction((action) => {
        const scene = sceneRef.current;
        if (!scene) return;
        const moving = !still && !motionIsReduced();
        applyStageAction(scene, action, moving);
        loopRef.current?.invalidate();
        if (moving) wake();
      }),
    [still, wake],
  );

  // "Forever" never rests; "A while" rests under the Memory panel's switch.
  // The light drawing always rests between her moves.
  const rests =
    light || look.loop === "once" || (look.loop === "while" && restAnimations);
  const mayMove = ready && !paused && !still && !reduced && pageShown;
  const running = mayMove && (!rests || awake || lively);
  useEffect(() => {
    runningRef.current = running;
    loopRef.current?.setRunning(running);
    if (!running) loopRef.current?.invalidate();
  }, [running]);

  // Resting, the light drawing's clock stands still, so the scene can't count
  // the seconds to her next idle move: a timer wakes her for each one.
  const idlesAtRest =
    light && mayMove && !running && look.idleMoves && !look.cycle;
  useEffect(() => {
    if (!idlesAtRest) return undefined;
    const timer = setTimeout(() => {
      if (sceneRef.current?.idleNow()) wake();
    }, look.idleEvery * 1000);
    return () => clearTimeout(timer);
  }, [idlesAtRest, look.idleEvery, wake]);

  // Before the browser paints: a resized canvas is empty until drawn.
  useLayoutEffect(() => {
    sizeRef.current = size;
    draw();
  }, [size, draw]);

  useImperativeHandle(
    plumRef,
    () => ({
      rotateBy(yaw, pitch) {
        sceneRef.current?.rotateBy(yaw, pitch);
        loopRef.current?.invalidate();
      },
      glide(yawSpeed) {
        if (motionIsReduced() || still || !sceneRef.current) return;
        sceneRef.current.glide(yawSpeed);
        wake();
      },
      // Still, nothing draws a turn over time, so it turns at once.
      spin(yaw) {
        const scene = sceneRef.current;
        if (!scene) return;
        if (motionIsReduced() || still) {
          scene.rotateBy(yaw, 0);
          loopRef.current?.invalidate();
          return;
        }
        scene.spin(yaw);
        wake();
      },
      stop: () => sceneRef.current?.stop(),
      hold: (isHeld) => sceneRef.current?.hold(isHeld),
      resetOrientation() {
        sceneRef.current?.resetView();
        loopRef.current?.invalidate();
      },
      pulse() {
        if (motionIsReduced() || still || !sceneRef.current) return;
        sceneRef.current.pulse();
        wake();
      },
    }),
    [wake, still],
  );

  return (
    <span className="aurora-fruit" data-ready={ready}>
      <FruitBackdrop
        look={look}
        radius={size / UNITS_ACROSS}
        awake={awake}
        plateRef={plateRef}
        lensRef={lensRef}
      />
      <canvas
        key={drawnBy}
        ref={canvasRef}
        className="aurora-fruit-canvas"
        aria-hidden="true"
        style={{ opacity: look.fruitOpacity / 100 }}
      />
      <MoveSymbol
        ref={symbolRef}
        motion={shownMotion}
        width={Math.max(12, Math.min(84, size * CANVAS_SCALE * 0.13))}
      />
    </span>
  );
}
