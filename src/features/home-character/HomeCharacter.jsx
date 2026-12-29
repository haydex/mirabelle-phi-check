import React, {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import skeletonPoster from "@/assets/home-skeleton-poster.png";
import FrameRateTag from "@/components/FrameRateTag";
import { getAppearance, subscribeAppearance } from "@/lib/appearance";
import { describeError } from "@/lib/describeError";
import { createDrawnCounter } from "@/lib/frameCounter";
import { getGraphicsProfile } from "@/lib/graphicsQuality";
import {
  defaultChoice,
  isBoolean,
  readSavedChoice,
  saveChoice,
  useSavedChoice,
} from "@/lib/savedChoice";
import {
  characterKeyAction,
  constrainCharacterView,
  DEFAULT_CHARACTER_VIEW,
  moveCharacterView,
} from "./characterInteraction";
import "./HomeCharacter.css";

// Whether it turns by itself, whether its mask outline shows, and how near
// it is, kept for this browser. Only the Rotate button and Space change the
// first: a grab stops the turning for this visit only.
const ROTATE_STORAGE_KEY = "mirabelle.homeCharacter.rotate";
const MASK_STORAGE_KEY = "mirabelle.homeCharacter.mask";
const ZOOM_STORAGE_KEY = "mirabelle.homeCharacter.zoom";

function startingView() {
  const zoom = readSavedChoice(
    ZOOM_STORAGE_KEY,
    DEFAULT_CHARACTER_VIEW.zoom,
    Number.isFinite,
  );
  return constrainCharacterView({ ...DEFAULT_CHARACTER_VIEW, zoom });
}

/** Reset's view, as near as Mirabelle's default setup has it. */
function homeView() {
  const zoom = defaultChoice(
    ZOOM_STORAGE_KEY,
    DEFAULT_CHARACTER_VIEW.zoom,
    Number.isFinite,
  );
  return constrainCharacterView({ ...DEFAULT_CHARACTER_VIEW, zoom });
}

const modelCreditsUrl = new URL(
  "../../assets/home-skeleton.LICENSE.md",
  import.meta.url,
).href;

// The frames the figure drew lately, for its label (FrameRateTag).
const frames = createDrawnCounter();

export default function HomeCharacter() {
  const appearance = useSyncExternalStore(
    subscribeAppearance,
    getAppearance,
    getAppearance,
  );
  const rootRef = useRef(null);
  const canvasRef = useRef(null);
  const sceneRef = useRef(null);
  const pointers = useRef(new Map());
  const [startView] = useState(startingView);
  const viewRef = useRef(startView);
  const instructionsId = useId();
  const [status, setStatus] = useState("loading");
  const [visible, setVisible] = useState(true);
  const [hasEntered, setHasEntered] = useState(
    !globalThis.IntersectionObserver,
  );
  const [pageVisible, setPageVisible] = useState(!document.hidden);
  const [wantsRotation, setRotating] = useState(() =>
    readSavedChoice(ROTATE_STORAGE_KEY, true, isBoolean),
  );
  const [maskVisible, setMaskVisible] = useSavedChoice(
    MASK_STORAGE_KEY,
    true,
    isBoolean,
  );
  const [zoom, setZoom] = useState(startView.zoom);
  const [systemReducedMotion, setSystemReducedMotion] = useState(
    () =>
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false,
  );
  const reducedMotion =
    appearance.motion === "reduced" ||
    (appearance.motion !== "full" && systemReducedMotion);
  const rotating = wantsRotation && !reducedMotion;

  const move = useCallback((action) => {
    const next =
      action === "reset"
        ? homeView()
        : moveCharacterView(viewRef.current, action);
    if (next.zoom !== viewRef.current.zoom) {
      saveChoice(ZOOM_STORAGE_KEY, next.zoom);
    }
    viewRef.current = next;
    sceneRef.current?.setView(next);
    setZoom(next.zoom);
  }, []);

  useEffect(() => {
    const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const onChange = () => setSystemReducedMotion(media.matches);
    media?.addEventListener?.("change", onChange);
    return () => media?.removeEventListener?.("change", onChange);
  }, []);

  useEffect(() => {
    const onVisibility = () => setPageVisible(!document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    const observer =
      globalThis.IntersectionObserver &&
      new IntersectionObserver(
        ([entry]) => {
          setVisible(entry.isIntersecting);
          if (entry.isIntersecting) setHasEntered(true);
        },
        { threshold: 0.01 },
      );
    observer?.observe(rootRef.current);
    return () => {
      observer?.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  useEffect(() => {
    if (!hasEntered) return;
    let cancelled = false;
    let resizeObserver;
    let scene;
    const controller = new AbortController();
    function unavailable(error) {
      if (cancelled) return;
      if (error)
        console.warn("3D character preview unavailable:", describeError(error));
      try {
        scene?.dispose();
      } catch (cleanupError) {
        console.warn(
          "3D character cleanup failed:",
          describeError(cleanupError),
        );
      }
      sceneRef.current = null;
      setRotating(false);
      setStatus("unavailable");
    }
    function resize() {
      sceneRef.current?.resize();
    }
    import("./characterScene")
      .then(async ({ createCharacterScene }) => {
        if (cancelled) return;
        const loadedScene = await createCharacterScene(canvasRef.current, {
          onUnavailable: unavailable,
          signal: controller.signal,
          onDrawn: frames.drawn,
        });
        if (cancelled) {
          loadedScene.dispose();
          return;
        }
        scene = loadedScene;
        sceneRef.current = scene;
        scene.setView(viewRef.current);
        // Before the first frame, so a light page never flashes the dark look.
        scene.setColors(getAppearance().resolvedTheme);
        setStatus("ready");
        if (globalThis.ResizeObserver) {
          resizeObserver = new ResizeObserver(resize);
          resizeObserver.observe(canvasRef.current);
        } else {
          window.addEventListener("resize", resize);
        }
      })
      .catch(unavailable);
    return () => {
      cancelled = true;
      controller.abort();
      resizeObserver?.disconnect();
      window.removeEventListener("resize", resize);
      scene?.dispose();
      sceneRef.current = null;
    };
  }, [hasEntered]);

  useEffect(() => {
    sceneRef.current?.setColors(appearance.resolvedTheme);
  }, [appearance, status]);
  useEffect(() => {
    sceneRef.current?.setMaskVisible(maskVisible);
  }, [maskVisible, status]);

  useEffect(() => {
    if (
      !rotating ||
      reducedMotion ||
      !visible ||
      !pageVisible ||
      status !== "ready"
    )
      return;
    let frame;
    let previous;
    function animate(time) {
      const gap = Math.max(32, 1000 / getGraphicsProfile().fps);
      if (previous !== undefined && time - previous >= gap) {
        // Cap the delta after a delayed frame so returning to the tab never
        // makes the model jump around the scene.
        move({ yaw: Math.min(time - previous, 80) * 0.000105 });
        previous = time;
      } else if (previous === undefined) previous = time;
      frame = requestAnimationFrame(animate);
    }
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [rotating, reducedMotion, visible, pageVisible, status, move]);

  function manualMove(action) {
    setRotating(false);
    move(action);
  }

  function toggleRotation() {
    setRotating((value) => {
      saveChoice(ROTATE_STORAGE_KEY, !value);
      return !value;
    });
  }

  function releasePointer(event) {
    pointers.current.delete(event.pointerId);
    if (event.currentTarget.hasPointerCapture?.(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  }

  const ready = status === "ready";

  return (
    <div className="home-character" ref={rootRef}>
      <div
        className={`home-character-stage${ready ? " home-character-stage--ready" : ""}`}
        tabIndex={ready ? 0 : -1}
        role="group"
        aria-label="Interactive 3D privacy character"
        aria-describedby={instructionsId}
        onKeyDown={(event) => {
          if (!ready || event.altKey || event.ctrlKey || event.metaKey) return;
          const action = characterKeyAction(event.key);
          if (!action) return;
          event.preventDefault();
          if (action === "rotate") {
            if (!reducedMotion) toggleRotation();
          } else manualMove(action);
        }}
        onPointerDown={(event) => {
          if (!ready || (event.pointerType === "mouse" && event.button !== 0))
            return;
          setRotating(false);
          event.currentTarget.focus({ preventScroll: true });
          event.currentTarget.setPointerCapture?.(event.pointerId);
          pointers.current.set(event.pointerId, {
            x: event.clientX,
            y: event.clientY,
          });
        }}
        onPointerMove={(event) => {
          const previous = pointers.current.get(event.pointerId);
          if (!previous || !ready) return;
          const before = [...pointers.current.values()];
          pointers.current.set(event.pointerId, {
            x: event.clientX,
            y: event.clientY,
          });
          const after = [...pointers.current.values()];
          if (after.length === 1) {
            move({
              yaw: (event.clientX - previous.x) * 0.009,
              pitch: (event.clientY - previous.y) * 0.006,
            });
          } else if (after.length === 2) {
            const distance = (points) =>
              Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
            const oldDistance = distance(before);
            if (oldDistance > 0) move({ zoom: distance(after) / oldDistance });
          }
        }}
        onPointerUp={releasePointer}
        onPointerCancel={releasePointer}
        onLostPointerCapture={(event) =>
          pointers.current.delete(event.pointerId)
        }
        onBlur={() => pointers.current.clear()}
      >
        <div
          className="home-character-canvas"
          ref={canvasRef}
          hidden={status === "unavailable"}
        />
        {!ready && (
          <img
            className="home-character-fallback"
            src={skeletonPoster}
            alt="An anatomical skeleton inside a translucent body, with the head removed."
            width="768"
            height="1024"
            draggable={false}
          />
        )}
        <span className="home-character-badge" aria-hidden="true">
          <span />
          {ready ? "Live anatomy" : "Anatomy in focus"}
        </span>
        {ready && (
          <FrameRateTag
            counter={frames}
            className="home-character-frame-rate"
          />
        )}
      </div>
      <div
        className="home-character-toolbar"
        role="group"
        aria-label="3D character controls"
      >
        <button
          type="button"
          onClick={() => manualMove({ zoom: 1 / 1.1 })}
          disabled={!ready || zoom <= 0.7}
          aria-label="Zoom out character"
          title="Zoom out (−)"
        >
          −
        </button>
        <span
          className="home-character-zoom"
          aria-label={`Character zoom ${Math.round(zoom * 100)} percent`}
        >
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          onClick={() => manualMove({ zoom: 1.1 })}
          disabled={!ready || zoom >= 1.65}
          aria-label="Zoom in character"
          title="Zoom in (+)"
        >
          +
        </button>
        <span className="home-character-divider" aria-hidden="true" />
        <button
          type="button"
          onClick={toggleRotation}
          disabled={!ready || reducedMotion}
          aria-pressed={rotating}
          title={
            reducedMotion
              ? "Automatic rotation is off with reduced motion. Change Motion in Appearance to enable it."
              : "Play or pause automatic rotation (Space)"
          }
        >
          {rotating ? "Pause" : "Rotate"}
        </button>
        <button
          type="button"
          onClick={() => manualMove("reset")}
          disabled={!ready}
          title="Reset view (R or Home)"
        >
          Reset
        </button>
        <button
          type="button"
          onClick={() => setMaskVisible((value) => !value)}
          disabled={!ready}
          aria-pressed={maskVisible}
          title="Show or hide the head-region mask outline"
        >
          Mask
        </button>
      </div>
      <p
        id={instructionsId}
        className="home-character-instructions"
        aria-live="polite"
      >
        {ready
          ? "Drag to turn · Pinch to zoom · Arrow keys to explore"
          : status === "loading"
            ? "Preparing your 3D character…"
            : "3D preview unavailable on this device · Showing illustration"}
      </p>
      <p className="home-character-credit">
        Anatomy adapted from{" "}
        <a
          href="https://github.com/Charleeh/ecorche"
          target="_blank"
          rel="noreferrer"
        >
          Écorché
        </a>{" "}
        ·{" "}
        <a
          href="https://creativecommons.org/licenses/by-sa/4.0/"
          target="_blank"
          rel="noreferrer"
        >
          CC BY-SA 4.0
        </a>
        {" · "}
        <a href={modelCreditsUrl} download="Mirabelle anatomy model credits.md">
          Model credits
        </a>
      </p>
    </div>
  );
}
