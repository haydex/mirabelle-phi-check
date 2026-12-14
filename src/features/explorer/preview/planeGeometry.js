/**
 * The three flat views under the Explorer's 3D preview: the preview copy
 * (previewVolume.js) cut across, front to back and side to side, through one
 * point, the way the viewer's panes show an exam.
 *
 * The cuts follow the copy's own voxel axes (no tilted resampling), each
 * named for the patient plane it lies nearest to. Positions are kept as
 * shares of the copy's extent along each voxel axis (0 at the first voxel's
 * outer edge, 1 at the last's), so they hold when a sharper copy of the same
 * exam takes its place.
 */
import { filledSliceFor } from "./previewVolume";

// Each view as the viewer shows it, in patient directions (LPS: +x the
// patient's left, +y posterior, +z superior): what runs to the screen's right
// and what runs down it. The patient's left is on the screen's right, as on
// a radiologist's screen; front views and side views have the head up, and a
// side view has the face on the left.
const VIEWS = [
  { name: "axial", label: "Axial", right: [0, 1], down: [1, 1], across: 2 },
  {
    name: "coronal",
    label: "Coronal",
    right: [0, 1],
    down: [2, -1],
    across: 1,
  },
  {
    name: "sagittal",
    label: "Sagittal",
    right: [1, 1],
    down: [2, -1],
    across: 0,
  },
];

// Each view's line in the others, and its cut in 3D. Red and green as in
// most medical viewers; sagittal is blue rather than their yellow, which
// the amber of a previous mask would be mistaken for.
export const VIEW_COLORS = Object.freeze({
  axial: "#ef5350",
  coronal: "#4caf50",
  sagittal: "#5aa2ff",
});

/**
 * Which patient axis each voxel axis runs along, and which way. Null when
 * two voxel axes lean nearest the same patient axis (a scan tilted near 45°),
 * where the voxel axes are taken as they are.
 */
function patientAxesOf(volume) {
  const carriers = [null, null, null];
  volume.axes.forEach((direction, voxelAxis) => {
    let best = 0;
    direction.forEach((amount, patientAxis) => {
      if (Math.abs(amount) > Math.abs(direction[best])) best = patientAxis;
    });
    if (carriers[best]) return;
    carriers[best] = { voxelAxis, sign: Math.sign(direction[best]) || 1 };
  });
  return carriers.every(Boolean) ? carriers : null;
}

/**
 * The three views of a copy, in the order shown: for each, its name, the
 * voxel axis it cuts across, and the voxel axes that run along the screen's
 * width and height (with `flip` when they run the other way).
 *
 * @param {object} volume a preview copy
 */
export function viewsOf(volume) {
  const carriers = patientAxesOf(volume) ?? [
    { voxelAxis: 0, sign: 1 },
    { voxelAxis: 1, sign: 1 },
    { voxelAxis: 2, sign: 1 },
  ];
  const along = ([patientAxis, way]) => ({
    axis: carriers[patientAxis].voxelAxis,
    flip: carriers[patientAxis].sign * way < 0,
  });
  return VIEWS.map((view) => ({
    name: view.name,
    label: view.label,
    color: VIEW_COLORS[view.name],
    across: carriers[view.across].voxelAxis,
    x: along(view.right),
    y: along(view.down),
  }));
}

/** The voxel a share of the extent falls in, along an axis of `count`. */
export const voxelAt = (share, count) =>
  Math.min(count - 1, Math.max(0, Math.floor(share * count)));

/** The share at the middle of voxel `index`. */
export const voxelMiddle = (index, count) => (index + 0.5) / count;

/** The middle of every axis: where a new exam's views start. */
export const MIDDLE = Object.freeze([0.5, 0.5, 0.5]);

/**
 * Where a view's picture lies on a canvas of `width` × `height`: fitted
 * whole, its millimetres kept square. `toScreen` and `fromScreen` turn
 * shares along the view's two voxel axes into canvas pixels and back.
 */
export function placeView(volume, view, width, height) {
  const { size, spacing } = volume;
  const across = size[view.x.axis] * spacing[view.x.axis];
  const down = size[view.y.axis] * spacing[view.y.axis];
  const scale = Math.min(width / across, height / down);
  const shown = { width: across * scale, height: down * scale };
  const left = (width - shown.width) / 2;
  const top = (height - shown.height) / 2;
  const turn = (share, flip) => (flip ? 1 - share : share);
  return {
    left,
    top,
    width: shown.width,
    height: shown.height,
    toScreen: (shareX, shareY) => [
      left + turn(shareX, view.x.flip) * shown.width,
      top + turn(shareY, view.y.flip) * shown.height,
    ],
    fromScreen: (x, y) => [
      turn((x - left) / shown.width, view.x.flip),
      turn((y - top) / shown.height, view.y.flip),
    ],
  };
}

/**
 * The window a copy's flat views show from black to white, in its values.
 *
 * @param {object} volume
 * @returns {[number, number]}
 */
export function viewWindow(volume) {
  return volume.window ?? volume.range;
}

/**
 * One view's picture at the copy's own size (a voxel a pixel, unflipped by
 * the screen; placeView stretches it): the cut through voxel `index` along
 * the view's `across` axis. A slice that hasn't arrived shows the nearest
 * one that has, as the 3D does.
 *
 * @param {object} volume
 * @param {object} view one of viewsOf
 * @param {number} index
 * @returns {ImageData}
 */
export function viewPicture(volume, view, index) {
  const { size, values, filled } = volume;
  const [width, height] = size;
  const sliceLength = width * height;
  const columns = size[view.x.axis];
  const rows = size[view.y.axis];
  const picture = new ImageData(columns, rows);
  const [low, high] = viewWindow(volume);
  const perLevel = 255 / (high - low || 1);
  const stride = [1, width, sliceLength];
  // The slice each depth stands in with, while some haven't arrived.
  const sliceFor = (slice) => filledSliceFor(filled, slice);

  const position = [0, 0, 0];
  position[view.across] = index;
  for (let row = 0; row < rows; row += 1) {
    const y = view.y.flip ? rows - 1 - row : row;
    position[view.y.axis] = y;
    for (let column = 0; column < columns; column += 1) {
      const x = view.x.flip ? columns - 1 - column : column;
      position[view.x.axis] = x;
      const slice = sliceFor(position[2]);
      const at = (row * columns + column) * 4;
      picture.data[at + 3] = 255;
      if (slice < 0) continue;
      const value =
        values[
          position[0] * stride[0] + position[1] * stride[1] + slice * stride[2]
        ];
      const level = (value - low) * perLevel;
      const shade = level < 0 ? 0 : level > 255 ? 255 : level;
      picture.data[at] = shade;
      picture.data[at + 1] = shade;
      picture.data[at + 2] = shade;
    }
  }
  return picture;
}

/**
 * Where a box (shares of the extent, `min` and `max` per voxel axis) meets a
 * view cut through voxel `index`: its rectangle in shares along the view's
 * x and y axes, or null where the cut misses it.
 */
export function boxInView(box, view, index, size) {
  const middle = voxelMiddle(index, size[view.across]);
  const reach = 0.5 / size[view.across];
  if (
    middle + reach < box.min[view.across] ||
    middle - reach > box.max[view.across]
  ) {
    return null;
  }
  return {
    x: [box.min[view.x.axis], box.max[view.x.axis]],
    y: [box.min[view.y.axis], box.max[view.y.axis]],
  };
}
