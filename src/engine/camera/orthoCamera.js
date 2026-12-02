/**
 * The native 3D pane's camera: a parallel view, described the way Cornerstone
 * describes its own, so the rest of the app can read and set either.
 *
 * A camera is { position, focalPoint, viewUp, viewPlaneNormal, parallelScale }.
 * viewPlaneNormal points from what is looked at towards the viewer, and
 * parallelScale is half the picture's height in millimetres.
 */
import {
  add,
  addScaled,
  cross,
  dot,
  lengthOf,
  normalize,
  scale,
  subtract,
  turnAbout,
} from "../math/vec3";

// Cornerstone leaves this margin around a volume it fits to a pane.
const FIT_MARGIN = 1.1;
// And puts a 3D camera this many volume radii away. A parallel view looks the
// same from any distance, so this only has to clear the volume.
const DISTANCE_IN_RADII = 10;
const PARALLEL_LIMIT = 1e-6;

/** The picture's right, up and towards-the-viewer directions, at length 1. */
export function cameraAxes({ viewUp, viewPlaneNormal }) {
  const normal = normalize(viewPlaneNormal);
  let right = cross(viewUp, normal);
  if (lengthOf(right) < PARALLEL_LIMIT) {
    // Up along the line of sight says nothing: take Cornerstone's stand-in.
    right = cross([-viewUp[2], viewUp[0], viewUp[1]], normal);
  }
  right = normalize(right);
  return { right, up: cross(normal, right), normal };
}

const millimetresPerPixel = (camera, { height }) =>
  (2 * camera.parallelScale) / height;

/**
 * @param {object} camera
 * @param {{ width: number, height: number }} size The pane, in CSS pixels.
 * @param {number[]} world A patient position.
 * @returns {number[]} [x, y] in the pane, from its top left corner.
 */
export function worldToCanvas(camera, size, world) {
  const { right, up } = cameraAxes(camera);
  const offset = subtract(world, camera.focalPoint);
  const perPixel = millimetresPerPixel(camera, size);
  return [
    size.width / 2 + dot(offset, right) / perPixel,
    size.height / 2 - dot(offset, up) / perPixel,
  ];
}

/** The patient position under a point of the pane, at the focal point's depth. */
export function canvasToWorld(camera, size, [x, y]) {
  const { right, up } = cameraAxes(camera);
  const perPixel = millimetresPerPixel(camera, size);
  const across = addScaled(
    camera.focalPoint,
    right,
    (x - size.width / 2) * perPixel,
  );
  return addScaled(across, up, (size.height / 2 - y) * perPixel);
}

function boxCorners([xs, ys, zs]) {
  const corners = [];
  for (const x of xs) {
    for (const y of ys) {
      for (const z of zs) corners.push([x, y, z]);
    }
  }
  return corners;
}

function extentAlong(corners, direction) {
  const along = corners.map((corner) => dot(corner, direction));
  return Math.max(...along) - Math.min(...along);
}

/**
 * The camera that shows the whole volume from a direction, as Cornerstone's
 * resetCamera frames it.
 *
 * @param {{ box: number[][], center: number[], radius: number }} target
 * @param {{ viewUp: number[], viewPlaneNormal: number[] }} direction
 * @param {number} aspect The pane's width over its height.
 * @param {number} [radii] How many volume radii away the camera stands.
 */
export function fittedCamera(
  target,
  direction,
  aspect,
  radii = DISTANCE_IN_RADII,
) {
  const { right, up, normal } = cameraAxes(direction);
  const corners = boxCorners(target.box);
  const height = extentAlong(corners, up);
  const widerThanPane = extentAlong(corners, right) / height / aspect;
  const distance = FIT_MARGIN * target.radius * radii;
  return {
    position: addScaled(target.center, normal, distance),
    focalPoint: [...target.center],
    viewUp: up,
    viewPlaneNormal: normal,
    parallelScale: (FIT_MARGIN * height * Math.max(1, widerThanPane)) / 2,
  };
}

/**
 * A camera with some of its parts replaced, the way Cornerstone's setCamera
 * applies them: a new direction on its own keeps the position and moves the
 * focal point.
 */
export function changedCamera(camera, changes) {
  let { position, focalPoint, viewUp, parallelScale } = camera;
  if (changes.viewUp) viewUp = normalize(changes.viewUp);
  if (changes.viewPlaneNormal) {
    const distance = lengthOf(subtract(position, focalPoint));
    const normal = normalize(changes.viewPlaneNormal);
    focalPoint = addScaled(position, normal, -distance);
  }
  if (changes.position) position = [...changes.position];
  if (changes.focalPoint) focalPoint = [...changes.focalPoint];
  if (changes.parallelScale > 0) parallelScale = changes.parallelScale;
  return {
    position,
    focalPoint,
    viewUp,
    viewPlaneNormal: normalize(subtract(position, focalPoint)),
    parallelScale,
  };
}

/** The camera turned by `radians` about an axis (length 1) through `center`. */
export function turnedCamera(camera, center, axis, radians) {
  const turn = (point) =>
    add(center, turnAbout(subtract(point, center), axis, radians));
  return changedCamera(camera, {
    position: turn(camera.position),
    focalPoint: turn(camera.focalPoint),
    viewUp: turnAbout(camera.viewUp, axis, radians),
  });
}

/** The camera moved sideways by a patient-space offset. */
export function shiftedCamera(camera, offset) {
  return changedCamera(camera, {
    position: add(camera.position, offset),
    focalPoint: add(camera.focalPoint, offset),
  });
}

/**
 * The camera showing `factor` times as much (below 1 comes closer), with the
 * patient position `anchor` staying where it is on screen.
 */
export function zoomedCamera(camera, factor, anchor = camera.focalPoint) {
  const { right, up } = cameraAxes(camera);
  const toAnchor = subtract(anchor, camera.focalPoint);
  const slide = 1 - factor;
  const offset = add(
    scale(right, dot(toAnchor, right) * slide),
    scale(up, dot(toAnchor, up) * slide),
  );
  return {
    ...shiftedCamera(camera, offset),
    parallelScale: camera.parallelScale * factor,
  };
}
