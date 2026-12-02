/**
 * Turns pointer movements on the native 3D pane into camera changes, with
 * the feel of the Cornerstone tools the 3D pane has always had: a left drag
 * turns the volume, a right drag pans or zooms (the Tools panel's choice),
 * and the wheel zooms. On a touch screen one finger turns, and two pan and
 * pinch.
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

/**
 * @param {object} pane A native 3D pane (volumePane.js).
 * @param {object} options
 * @param {() => string} options.getSecondaryDrag What a right drag does now:
 *   one of SECONDARY_DRAGS.
 * @returns {() => void} Stops listening.
 */
export function attachPaneControls(pane, { getSecondaryDrag }) {
  function dragFor(event) {
    if (event.pointerType === "touch") return turn;
    if (event.button === MOUSE_BUTTONS.primary) return turn;
    if (event.button === MOUSE_BUTTONS.middle) return pan;
    if (event.button !== MOUSE_BUTTONS.secondary) return null;
    return secondaryDrag(getSecondaryDrag());
  }

  function onWheel(event, place) {
    const dragged = wheelClicks(event) * WHEEL_CLICK_AS_PIXELS;
    const factor = 1 + (dragged * ZOOM_GAIN) / pane.canvas.clientHeight;
    zoom(pane, factor, pane.canvasToWorld(place));
  }

  return attachDragControls(pane, { dragFor, onWheel });
}
