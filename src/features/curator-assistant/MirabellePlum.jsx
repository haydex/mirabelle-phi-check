import React, {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import plumPoster from "@/assets/mirabelle-plum-poster.png";
import { describeError } from "@/lib/describeError";
import { createDrawnCounter } from "@/lib/frameCounter";

import "./MirabellePlum.css";

/** The frames the plum drew lately, for its label (AssistantLauncher). */
export const plumFrames = createDrawnCounter();

/** True under the app's Reduced motion setting (motion.css sets the scale). */
function motionIsReduced() {
  const scale = getComputedStyle(document.documentElement)
    .getPropertyValue("--motion-scale")
    .trim();
  return scale === "0";
}

/**
 * The assistant's 3D mirabelle. A still picture of it shows at once; the model
 * replaces it when loaded, and the picture stays if 3D can't start.
 *
 * @param {object} props
 * @param {number} props.size - The launcher's size in CSS pixels.
 * @param {React.Ref} props.plumRef - Receives rotateBy, glide, spin, stop and
 *   resetOrientation, which do nothing until the model is on screen.
 * @param {boolean} [props.paused] - Never turns by itself: no turn on arriving
 *   and no glide after a drag. Dragging and spin (the Turn button) still turn.
 * @param {"off" | "inside" | "film"} [props.xray] - The skin as it is,
 *   see-through to the stone, or the whole plum as an X-ray.
 */
export default function MirabellePlum({
  size,
  plumRef,
  paused = false,
  xray = "off",
}) {
  const canvasHostRef = useRef(null);
  const sceneRef = useRef(null);
  const [live, setLive] = useState(false);
  // Read when the model arrives, without loading it again on a change.
  const pausedRef = useRef(paused);

  useImperativeHandle(
    plumRef,
    () => ({
      rotateBy: (yaw, pitch) => sceneRef.current?.rotateBy(yaw, pitch),
      glide(yawSpeed, pitchSpeed) {
        if (motionIsReduced() || pausedRef.current) return;
        sceneRef.current?.glide(yawSpeed, pitchSpeed);
      },
      spin(yaw) {
        if (motionIsReduced()) sceneRef.current?.rotateBy(yaw, 0);
        else sceneRef.current?.spin(yaw);
      },
      stop: () => sceneRef.current?.stop(),
      resetOrientation: () => sceneRef.current?.resetOrientation(),
    }),
    [],
  );

  useEffect(() => {
    const loading = new AbortController();

    function showStillPicture(error) {
      if (loading.signal.aborted) return;
      console.warn("[assistant] showing the still plum:", describeError(error));
      sceneRef.current = null;
      setLive(false);
    }

    import("./plumScene")
      .then(({ createPlumScene }) =>
        createPlumScene(canvasHostRef.current, {
          signal: loading.signal,
          onUnavailable: showStillPicture,
          onDrawn: plumFrames.drawn,
        }),
      )
      .then((scene) => {
        sceneRef.current = scene;
        setLive(true);
        if (!motionIsReduced() && !pausedRef.current) scene.turnOnce();
      })
      .catch(showStillPicture);

    return () => {
      loading.abort();
      sceneRef.current = null;
    };
  }, []);

  // Paused mid-turn, it stops where it is.
  useEffect(() => {
    pausedRef.current = paused;
    if (paused) sceneRef.current?.stop();
  }, [paused]);

  // Once the model is on screen, and on each change of view.
  useEffect(() => {
    if (live) sceneRef.current?.setXray(xray);
  }, [live, xray]);

  // In a layout effect, so the canvas is redrawn at its new size before the
  // browser paints: a resized canvas is empty until drawn.
  useLayoutEffect(() => {
    sceneRef.current?.resize();
  }, [size]);

  return (
    <span className="mirabelle-plum" data-live={live}>
      {!live && (
        <img
          className="mirabelle-plum-poster"
          src={plumPoster}
          alt=""
          draggable={false}
        />
      )}
      <span className="mirabelle-plum-canvas" ref={canvasHostRef} />
    </span>
  );
}
