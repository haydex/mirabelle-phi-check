/**
 * Turns the 3D pane by itself, like a turntable, until the curator stops it.
 *
 * The pane turns about its own up direction, the way a sideways drag of the
 * rotate tool does. It keeps turning while the curator moves it, unless
 * Settings says to stop then. Resetting its camera, or a PHI
 * finding turning the view to itself, holds it still on that exam; the pane's button turns it again. The
 * button's choice carries on to the next exam for the rest of the tab.
 *
 * It holds still while a safe screenshot is open (the capture waits for the
 * panes to stop redrawing) and while the pane is off. The PHI check reads the
 * view as it turns (see phi3dMarks).
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { describeError } from "@/lib/describeError";
import { getAppearance, subscribeAppearance } from "@/lib/appearance";
import { getSavingOptions } from "@/lib/savingOptions";
import { getPhiSnapshot, subscribe } from "@/features/phi/phiStore";
import {
  defaultTurning,
  setSettingValue,
  settingValue,
} from "@/features/settings/settingsStore";

// The Explorer preview's pace, and this pane's at 1× in Settings > 3D view
// turning speed.
const SECONDS_PER_TURN = 27;
// After a stall (a long render, a tab in the background) carry on from where it
// was rather than jump.
const MAX_STEP_SECONDS = 0.1;
// An off pane is 1 px across. Turning it would only cost renders.
const MIN_TURNED_PANE_PX = 8;
// The pane turns on every frame the screen shows. With the Memory panel's "Limit
// the 3D view's turning to 30 frames a second" on, the loop sleeps this long
// after each frame and turns on the screen's next frame after that: every 2nd on
// a 60 Hz screen, every 4th at 120 Hz. Sleeping, rather than waking on every
// screen frame to skip it, is what saves the work.
const CAPPED_SLEEP_MS = 28;

function prefersReducedMotion({ motion }) {
  if (motion === "reduced") return true;
  if (motion === "full") return false;
  return (
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false
  );
}

const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * The camera turned about its up direction, through the point it looks at.
 *
 * @param {{ position: number[], focalPoint: number[], viewUp: number[] }} camera
 * @param {number} radians
 */
export function turnedAboutUp({ position, focalPoint, viewUp }, radians) {
  const length = Math.hypot(...viewUp);
  const axis = viewUp.map((value) => value / length);
  const offset = position.map((value, i) => value - focalPoint[i]);
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  // Rodrigues' rotation of the camera's offset from its focal point.
  const across = cross(axis, offset);
  const along = dot(axis, offset) * (1 - cos);
  return {
    position: offset.map(
      (value, i) =>
        focalPoint[i] + value * cos + across[i] * sin + axis[i] * along,
    ),
    focalPoint: [...focalPoint],
    viewUp: [...viewUp],
  };
}

function canTurnNow(viewport) {
  return (
    viewport.element.clientWidth >= MIN_TURNED_PANE_PX &&
    !getPhiSnapshot().blackingOut
  );
}

function useTurningLoop({
  turning,
  heldRef,
  renderingEngine,
  viewportId,
  getViewport,
}) {
  useEffect(() => {
    if (!turning) return undefined;
    let frame = 0;
    let sleep = null;
    let lastTime = null;
    const scheduleNext = () => {
      if (!getSavingOptions().limitTurning) {
        frame = requestAnimationFrame(step);
        return;
      }
      sleep = setTimeout(() => {
        sleep = null;
        frame = requestAnimationFrame(step);
      }, CAPPED_SLEEP_MS);
    };
    const step = (time) => {
      const seconds =
        lastTime === null
          ? 0
          : Math.min((time - lastTime) / 1000, MAX_STEP_SECONDS);
      lastTime = time;
      const viewport = getViewport
        ? getViewport()
        : renderingEngine?.getViewport(viewportId);
      if (!heldRef.current && viewport && seconds > 0 && canTurnNow(viewport)) {
        try {
          // Read on every frame, so moving the slider shows at once.
          const turns =
            (seconds * settingValue("turnSpeed3d")) / SECONDS_PER_TURN;
          const radians = 2 * Math.PI * turns;
          viewport.setCamera(turnedAboutUp(viewport.getCamera(), radians));
          viewport.render();
        } catch (error) {
          // Stop rather than fail on every frame.
          console.warn(
            "[useAutoTurn3d] couldn't turn the 3D pane",
            describeError(error),
          );
          return;
        }
      }
      scheduleNext();
    };
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(sleep);
    };
  }, [turning, heldRef, renderingEngine, viewportId, getViewport]);
}

// With Settings > "3D view turning when you move it" on Stops, grabbing the
// volume holds it still. On Keeps turning (the default) the drag adds to the
// turn: both read the camera fresh on each change. The pane's buttons don't
// count.
function useHoldOnGrab(elementRef, hold) {
  useEffect(() => {
    const element = elementRef.current;
    if (!element) return undefined;
    const onPointerDown = (event) => {
      if (settingValue("turnWhileMoving3d") !== "stop") return;
      if (!event.target.closest?.("button")) hold();
    };
    element.addEventListener("pointerdown", onPointerDown);
    return () => element.removeEventListener("pointerdown", onPointerDown);
  }, [elementRef, hold]);
}

// Choosing a PHI finding, or one of the check's views, turns the 3D view to
// it. Turning on from there would take it away again.
function useHoldOnPhiTurn(hold) {
  useEffect(() => {
    let { selectionNonce, view3dRequest } = getPhiSnapshot();
    return subscribe(() => {
      const snapshot = getPhiSnapshot();
      const turnedByCheck =
        snapshot.selectionNonce !== selectionNonce ||
        snapshot.view3dRequest.nonce !== view3dRequest.nonce;
      ({ selectionNonce, view3dRequest } = snapshot);
      if (turnedByCheck) hold();
    });
  }, [hold]);
}

/**
 * @param {object} options
 * @param {object} [options.renderingEngine] where a Cornerstone pane is found
 * @param {string} options.viewportId
 * @param {() => object | null} [options.getViewport] gives the pane itself,
 *   for one that isn't Cornerstone's (the native 3D pane)
 * @param {{ current: HTMLElement | null }} options.elementRef the pane
 * @param {string} options.volumeId the exam's volume: a new one starts again
 * @param {boolean} options.ready whether the pane has set up this volume, so
 *   turning can't change the view it opens with (Reset goes back to it)
 * @returns {{ turning: boolean, toggleTurning: () => void, hold: () => void }}
 *   `turning` is what the button shows, whether or not the pane can turn yet;
 *   `hold` stops it on this exam, as grabbing the volume does
 */
export function useAutoTurn3d({
  renderingEngine,
  viewportId,
  getViewport,
  elementRef,
  volumeId,
  ready,
}) {
  const appearance = useSyncExternalStore(subscribeAppearance, getAppearance);
  // Settings > 3D view turning, which by default leaves it to the Motion
  // setting. The pane's button changes that setting, so it holds for every
  // exam and after a reload.
  const [choice, setChoice] = useState(defaultTurning);
  // The volume the curator held still. A new exam turns again.
  const [heldVolumeId, setHeldVolumeId] = useState(null);

  // Also held at once, before React renders again. A PHI finding turns the
  // view in the same store update that holds it, and one more frame of turning
  // would leave the view off the finding's, where its mark shows.
  const heldRef = useRef(false);
  heldRef.current = heldVolumeId === volumeId;

  const wantsTurning = choice ?? !prefersReducedMotion(appearance);
  const turning = wantsTurning && !heldRef.current;

  const hold = useCallback(() => {
    heldRef.current = true;
    setHeldVolumeId(volumeId);
  }, [volumeId]);
  const toggleTurning = useCallback(() => {
    setSettingValue("autoTurn3d", turning ? "still" : "turn");
    setChoice(!turning);
    setHeldVolumeId(null);
  }, [turning]);

  useTurningLoop({
    turning: turning && ready,
    heldRef,
    renderingEngine,
    viewportId,
    getViewport,
  });
  useHoldOnGrab(elementRef, hold);
  useHoldOnPhiTurn(hold);

  return { turning, toggleTurning, hold };
}
