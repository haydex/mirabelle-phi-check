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
import { cappedPixelRatio, getGraphicsProfile } from "@/lib/graphicsQuality";
import { getSavingOptions, subscribeSavingOptions } from "@/lib/savingOptions";

import { LIGHT_FPS, noteFullFrame, useLightDrawing } from "./auroraDrawing";
import { MOTIONS, SUCCESS_SPARKLE, symbolStyle } from "./auroraLook";
import { createAuroraLoop, motionIsReduced } from "./auroraLoop";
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
// Smooth enough for a slow glow, at half the work of a 60 Hz screen.
const MAX_FPS = 30;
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
 */
export default function AuroraFruit({
  size,
  plumRef,
  awake = false,
  paused = false,
  still = false,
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
  const light = useLightDrawing();
  const lightRef = useRef(light);
  const runningRef = useRef(false);
  const reduced = useMotionReduced();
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

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const scene = sceneRef.current;
    if (!canvas || !scene) return;
    const ratio = cappedPixelRatio(
      Math.min(MAX_PIXEL_RATIO, getGraphicsProfile().pixelRatio),
    );
    const side = sizeRef.current * CANVAS_SCALE;
    const unit = sizeRef.current / UNITS_ACROSS;
    const pixels = Math.round(side * ratio);
    if (canvas.width !== pixels) {
      canvas.width = pixels;
      canvas.height = pixels;
    }
    const started = performance.now();
    scene.paint(canvas.getContext("2d"), {
      unit,
      ratio,
      glassPixels: scene.glassPixelsFor(unit, ratio),
      lift: LIFT,
      backdrop: false,
      light: lightRef.current,
    });
    // For Auto: how long this computer takes over a moving full frame.
    if (runningRef.current && !lightRef.current) {
      noteFullFrame(performance.now() - started);
    }
    placeSymbol(
      symbolRef.current,
      scene.symbolPlacement(side, side, unit, LIFT),
    );
    if (plateRef.current || lensRef.current) {
      placeBackdrop(
        [plateRef.current, lensRef.current],
        scene.bodyPlacement(side, side, unit, LIFT),
      );
    }
    setShownMotion(scene.motion);
  }, []);

  useEffect(() => {
    let cancelled = false;
    import("./auroraScene")
      .then(({ createAuroraScene }) => {
        if (cancelled) return;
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
          // Graphics quality can ask for fewer (Settings > Graphics), and
          // so does the light drawing.
          maxFps: () =>
            Math.min(
              lightRef.current ? LIGHT_FPS : MAX_FPS,
              getGraphicsProfile().fps,
            ),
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
      loopRef.current?.stop();
      loopRef.current = null;
      sceneRef.current = null;
    };
  }, [draw]);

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
  const mayMove = ready && !paused && !still && !reduced;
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
