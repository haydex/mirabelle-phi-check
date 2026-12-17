/**
 * Turns pointer movements on the native 3D pane into camera changes, with
 * the feel of the Cornerstone tools the 3D pane has always had: a left drag
 * turns the volume, a right drag pans or zooms (the Tools panel's choice),
 * and the wheel zooms. On a touch screen one finger turns, and two pan and
 * pinch. On a trackpad two fingers scroll to zoom, or pinch.
 *
 * Drags and the wheel move the view on every screen frame, not only on those
 * an event came in (controls/glide.js).
 */
import { cameraAxes, turnedCamera } from "../camera/orthoCamera";
import {
  MOUSE_BUTTONS,
  SECONDARY_DRAGS,
  attachDragControls,
  clamp,
  pan,
  secondaryDrag,
  wheelClicks,
  zoom,
} from "../controls/dragControls";
import { createGlide } from "../controls/glide";
import { dot, normalize } from "../math/vec3";

export { SECONDARY_DRAGS };

// Cornerstone's rotate tool: how far a drag across the pane turns, and the
// ball it imagines under the pointer.
const TURN_GAIN = 2;
const BALL_RADIUS_SQUARED = 2.25;
// Its zoom tool: one click of the wheel counts as a drag of this many
// pixels, and a drag of one pane height zooms by ZOOM_GAIN.
const WHEEL_CLICK_AS_PIXELS = 5;
const ZOOM_GAIN = 5;
// Chrome sends a trackpad's pinch as a wheel turned with Ctrl held: so many
// pixels for each e-fold the fingers spread or close. A real wheel's click
// with Ctrl held is far more than one event of a pinch.
const PINCH_PIXELS = 100;
const MOST_PINCH_PIXELS = 50;

// How far the view trails the hand. A drag closely, so the volume stays under
// the pointer. The wheel less so, since it comes in clicks.
const DRAG_SETTLE_MS = 20;
const ZOOM_SETTLE_MS = 50;
// What is too little to see, where the movement ends: pixels of a drag, and a
// share of the zoom.
const SMALLEST_DRAG = 0.05;
const SMALLEST_ZOOM = 0.0005;

// How far a sideways drag turns the volume: the angle between the two
// places on the ball, as Cornerstone's rotate tool works it out.
function sidewaysTurn(from, to) {
  const onBall = (across) =>
    normalize([
      across,
      0,
      Math.sqrt(Math.max(0, BALL_RADIUS_SQUARED - across * across)),
    ]);
  const between = clamp(dot(onBall(from), onBall(to)), -1, 1);
  return -2 * Math.acos(between) * Math.sign(to - from) * TURN_GAIN;
}

function turn(pane, from, to) {
  const { clientWidth: width, clientHeight: height } = pane.canvas;
  const camera = pane.getCamera();
  const { right, up } = cameraAxes(camera);
  const center = pane.canvasToWorld([width / 2, height / 2]);
  const sideways = sidewaysTurn(from[0] / width, to[0] / width);
  const upDown = ((from[1] - to[1]) / height) * TURN_GAIN;
  const turned = turnedCamera(camera, center, up, sideways);
  pane.setCamera(turnedCamera(turned, center, right, upDown));
}

const isPinch = (event) =>
  event.ctrlKey && Math.abs(event.deltaY) < MOST_PINCH_PIXELS;

// How much one turn of the wheel zooms, as the logarithm of zoom()'s factor:
// what several turns come to is then their sum. A pinch zooms as much as the
// fingers spread, so a spot under them stays under them.
function wheelZoom(event, height) {
  if (isPinch(event)) return event.deltaY / PINCH_PIXELS;
  const dragged = wheelClicks(event) * WHEEL_CLICK_AS_PIXELS;
  return Math.log(1 + (dragged * ZOOM_GAIN) / height);
}

/**
 * Drags that the view follows on every screen frame.
 *
 * @returns {{ following: (drag: Function) => Function, stop: () => void }}
 *   `following` takes a drag as a press starts, and gives the one to call
 *   with the pointer's moves.
 */
function createFollowedDrags(pane) {
  // The drag in hand, and the place the view has got to in following it.
  let followed = null;
  const glide = createGlide({
    settleMs: DRAG_SETTLE_MS,
    smallest: SMALLEST_DRAG,
    move([across, down]) {
      const { drag, place, anchor } = followed;
      followed.place = [place[0] + across, place[1] + down];
      drag(pane, place, followed.place, anchor);
      pane.drawNow();
    },
  });

  return {
    following(drag) {
      // What is left of the drag before is that drag's, not this one's.
      glide.finish();
      followed = null;
      return (_pane, from, to, anchor) => {
        followed ??= { drag, place: from, anchor };
        glide.add([to[0] - from[0], to[1] - from[1]]);
      };
    },
    stop: glide.stop,
  };
}

/** Zooming with the wheel, about the place the pointer is at. */
function createWheelZoom(pane) {
  let about = null;
  const glide = createGlide({
    settleMs: ZOOM_SETTLE_MS,
    smallest: SMALLEST_ZOOM,
    move([amount]) {
      zoom(pane, Math.exp(amount), pane.canvasToWorld(about));
      pane.drawNow();
    },
  });

  return {
    onWheel(event, place) {
      about = place;
      glide.add([wheelZoom(event, pane.canvas.clientHeight)]);
    },
    stop: glide.stop,
  };
}

/**
 * @param {object} pane A native 3D pane (volumePane.js).
 * @param {object} options
 * @param {() => string} options.getSecondaryDrag What a right drag does now:
 *   one of SECONDARY_DRAGS.
 * @returns {() => void} Stops listening.
 */
export function attachPaneControls(pane, { getSecondaryDrag }) {
  const drags = createFollowedDrags(pane);
  const wheel = createWheelZoom(pane);

  function dragOf(event) {
    if (event.pointerType === "touch") return turn;
    if (event.button === MOUSE_BUTTONS.primary) return turn;
    if (event.button === MOUSE_BUTTONS.middle) return pan;
    if (event.button !== MOUSE_BUTTONS.secondary) return null;
    return secondaryDrag(getSecondaryDrag());
  }

  const detach = attachDragControls(pane, {
    dragFor(event) {
      const drag = dragOf(event);
      return drag && drags.following(drag);
    },
    onWheel: wheel.onWheel,
  });
  return () => {
    detach();
    drags.stop();
    wheel.stop();
  };
}
