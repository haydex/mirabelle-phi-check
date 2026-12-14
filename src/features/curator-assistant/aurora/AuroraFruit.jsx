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
import { getSavingOptions, subscribeSavingOptions } from "@/lib/savingOptions";

import { MOTIONS, SUCCESS_SPARKLE, symbolStyle } from "./auroraLook";
import { createAuroraLoop, motionIsReduced } from "./auroraLoop";
import { useAuroraLook } from "./auroraStore";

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
// Under "Rest the assistant button" (Memory panel) it moves this long after
// it appears or is let go of, then rests until the pointer comes back.
const REST_AFTER_MS = 12000;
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
  const sceneRef = useRef(null);
  const loopRef = useRef(null);
  const sizeRef = useRef(size);
  const restTimer = useRef(0);
  const look = useAuroraLook();
  const lookRef = useRef(look);
  const reduced = useMotionReduced();
  const restAnimations = useRestAnimations();
  const [ready, setReady] = useState(false);
  const [lively, setLively] = useState(true);
  const [shownMotion, setShownMotion] = useState(look.motion);

  const wake = useCallback(() => {
    setLively(true);
    clearTimeout(restTimer.current);
    restTimer.current = setTimeout(() => setLively(false), REST_AFTER_MS);
  }, []);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const scene = sceneRef.current;
    if (!canvas || !scene) return;
    const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
    const side = sizeRef.current * CANVAS_SCALE;
    const unit = sizeRef.current / UNITS_ACROSS;
    const pixels = Math.round(side * ratio);
    if (canvas.width !== pixels) {
      canvas.width = pixels;
      canvas.height = pixels;
    }
    scene.paint(canvas.getContext("2d"), {
      unit,
      ratio,
      glassPixels: scene.glassPixelsFor(unit, ratio),
      lift: LIFT,
      backdrop: false,
    });
    placeSymbol(
      symbolRef.current,
      scene.symbolPlacement(side, side, unit, LIFT),
    );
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
        });
        scene.restart();
        sceneRef.current = scene;
        loopRef.current = createAuroraLoop({ scene, draw, maxFps: MAX_FPS });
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

  // Moves for a while on arriving, as the plum floats a few times.
  useEffect(() => {
    wake();
    return () => clearTimeout(restTimer.current);
  }, [wake]);

  // A changed look is drawn at once, moving or resting.
  useEffect(() => {
    lookRef.current = look;
    sceneRef.current?.setLook(look);
    loopRef.current?.invalidate();
  }, [look]);

  // Rests a while after the pointer leaves, not at once.
  const wasAwake = useRef(awake);
  useEffect(() => {
    if (wasAwake.current && !awake) wake();
    wasAwake.current = awake;
  }, [awake, wake]);

  const running =
    ready &&
    !paused &&
    !still &&
    !reduced &&
    (!restAnimations || awake || lively);
  useEffect(() => {
    loopRef.current?.setRunning(running);
    if (!running) loopRef.current?.invalidate();
  }, [running]);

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
        if (motionIsReduced() || !sceneRef.current) return;
        sceneRef.current.glide(yawSpeed);
        wake();
      },
      spin(yaw) {
        const scene = sceneRef.current;
        if (!scene) return;
        if (motionIsReduced()) {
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
        if (motionIsReduced() || !sceneRef.current) return;
        sceneRef.current.pulse();
        wake();
      },
    }),
    [wake],
  );

  return (
    <span className="aurora-fruit" data-ready={ready}>
      <canvas
        ref={canvasRef}
        className="aurora-fruit-canvas"
        aria-hidden="true"
      />
      <MoveSymbol
        ref={symbolRef}
        motion={shownMotion}
        width={Math.max(12, Math.min(84, size * CANVAS_SCALE * 0.13))}
      />
    </span>
  );
}
