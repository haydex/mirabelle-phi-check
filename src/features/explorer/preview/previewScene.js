/**
 * What the Explorer's 3D preview shows, whichever renderer draws it: the
 * Native renderer (nativePreview.js) or Cornerstone (cornerstonePreview.js),
 * as Settings > Viewing > Viewer says. Both take the same things from here,
 * so the two pictures match:
 *
 * - where a preview copy (previewVolume.js) lies in the patient;
 * - its look (surface or projection, colours, threshold, brightness) as one
 *   3D preset of Cornerstone's kind, which both renderers take;
 * - the lines over the picture (the flat views' cuts and the boxes), drawn
 *   on a layer of their own from the renderer's own camera;
 * - which patient direction each edge of the picture faces;
 * - turning by itself;
 * - a SEG's segments as surfaces.
 */
import { cameraAxes, turnedCamera } from "@/engine/camera/orthoCamera";
import { EVENTS } from "@/engine/events";
import { buildSurface } from "@/engine/labels/surfaceBuilder";
import { cross, normalize } from "@/engine/math/vec3";
import { describeError } from "@/lib/describeError";
import { getGraphicsProfile } from "@/lib/graphicsQuality";

import { filledSliceFor } from "./previewVolume";

/**
 * The colours a preview can be drawn in. `tint` is the surface's colour;
 * `map` the projection's ramp (0 grey, 1 ice, 2 hot, 3 violet).
 */
export const PALETTES = Object.freeze({
  natural: { label: "Natural", tint: "#efe4cf", map: 0 },
  glow: { label: "Glow", tint: "#6fe3ea", map: 1 },
  heat: { label: "Heat", tint: "#ffb169", map: 2 },
  violet: { label: "Violet", tint: "#c3a6ff", map: 3 },
});

// Where the camera starts: in front of the patient, a little to their left
// and above (LPS: +x left, +y posterior, +z superior), so the first look
// already reads as a solid.
const START_NORMAL = normalize([0.42, -1, 0.22]);
const START_UP = normalize(cross(START_NORMAL, cross([0, 0, 1], START_NORMAL)));
export const START_VIEW = Object.freeze({
  viewPlaneNormal: START_NORMAL,
  viewUp: START_UP,
});

// One turn this long, as the viewer's 3D pane turns (useAutoTurn3d).
const SECONDS_PER_TURN = 27;
// After a stall (a long frame, a tab in the background) carry on from where
// it was rather than jump.
const MOST_SECONDS_A_STEP = 0.1;

// ————— The copy in the patient —————

/**
 * A copy's grid as both renderers take it. Its first voxel's centre is the
 * origin: the preview has nothing else in the patient to line up with.
 *
 * @param {object} copy a preview copy
 */
export function geometryOf(copy) {
  return {
    dimensions: [...copy.size],
    spacing: [...copy.spacing],
    origin: [0, 0, 0],
    direction: copy.axes.flat(),
  };
}

/** Changes when the copy's grid does: its size, spacing or axes. */
export function geometryKey(copy) {
  const numbers = [...copy.size, ...copy.spacing, ...copy.axes.flat()];
  return numbers.map((number) => number.toFixed(5)).join(" ");
}

/**
 * The patient position at a share of the copy's extent along each voxel
 * axis (0 and 1 are its outer faces, as the boxes and cuts are given).
 */
export function worldAt(copy, shares) {
  const point = [0, 0, 0];
  shares.forEach((share, axis) => {
    const along = (share * copy.size[axis] - 0.5) * copy.spacing[axis];
    for (let patientAxis = 0; patientAxis < 3; patientAxis += 1) {
      point[patientAxis] += along * copy.axes[axis][patientAxis];
    }
  });
  return point;
}

/**
 * For each slice, the slice whose values it shows for now: its own once it
 * has arrived, else the nearest that has (-1 while none has).
 */
export function sliceSources(copy) {
  const depth = copy.size[2];
  const sources = new Int32Array(depth);
  for (let slice = 0; slice < depth; slice += 1) {
    sources[slice] = filledSliceFor(copy.filled, slice);
  }
  return sources;
}

/** One slice of the copy's values, as stored (no copy made). */
export function sliceValues(copy, slice) {
  const length = copy.size[0] * copy.size[1];
  return copy.values.subarray(slice * length, (slice + 1) * length);
}

// ————— The look —————

const hexToRgb = (hex) =>
  [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);
const clampShare = (value) => Math.min(1, Math.max(0, value));
const smoothShare = (share) => share * share * (3 - 2 * share);
const mixColours = (from, to, share) =>
  from.map((channel, index) => channel + (to[index] - channel) * share);

// The projection's ramp from dark to bright, as the preview has always had.
function rampColour(map, share) {
  if (map === 1) {
    const glow = smoothShare(clampShare((share - 0.7) / 0.3));
    return mixColours([0, 0.05, 0.08], [0.45, 0.93, 0.96], share).map(
      (channel, index) => clampShare(channel + [0.55, 0.12, 0.1][index] * glow),
    );
  }
  if (map === 2) {
    return [share * 3, share * 3 - 1, share * 3 - 2].map(clampShare);
  }
  if (map === 3) {
    const glow = smoothShare(clampShare((share - 0.75) / 0.25));
    return mixColours([0.05, 0.02, 0.12], [0.78, 0.66, 1], share).map(
      (channel, index) => clampShare(channel + [0.22, 0.34, 0][index] * glow),
    );
  }
  return [share, share, share];
}

// Points of a curve in the text Cornerstone's presets hold: a count, then
// the numbers.
const curveText = (points) => {
  const numbers = points.flat();
  return [numbers.length, ...numbers.map((number) => +number.toFixed(5))].join(
    " ",
  );
};

// A curve's points rising by value, each value once (the later point wins,
// as in vtk.js).
function inOrder(points) {
  const byValue = new Map(points.map((point) => [point[0], point]));
  return [...byValue.values()].sort((a, b) => a[0] - b[0]);
}

// How far above the threshold the surface takes to become solid, as a
// share of the copy's range: a hard step would show the voxels' steps.
const SURFACE_RAMP = 0.012;
// With a SEG's segments inside, the body shows as a thin shell: what is
// within this many ramps of the threshold, at this opacity.
const SHELL_RAMPS = 3;
const SHELL_OPACITY = 0.35;
// The projection is clear up to the bottom of its window, and solid this
// share of the window above it: the dark end lets a segment show through.
const PROJECTION_CLEAR = 0.1;
const PROJECTION_COLOURS = 12;

const SURFACE_LIGHT = Object.freeze({
  shade: "1",
  ambient: "0.22",
  diffuse: "0.85",
  specular: "0.25",
  specularPower: "18",
});
const PROJECTION_LIGHT = Object.freeze({
  shade: "0",
  ambient: "1",
  diffuse: "0",
  specular: "0",
  specularPower: "1",
});

function surfaceLook({ threshold, palette }, [low, high], withSegments) {
  const span = high - low || 1;
  const cut = low + clampShare(threshold) * span;
  const ramp = span * SURFACE_RAMP;
  const tint = hexToRgb(palette.tint);
  const colours = inOrder([
    [low, ...tint.map((channel) => channel * 0.45)],
    [cut, ...tint.map((channel) => channel * 0.62)],
    [Math.max(cut, high), ...tint],
  ]);
  const opacities = withSegments
    ? [
        [Math.min(low, cut), 0],
        [cut, 0],
        [cut + ramp, SHELL_OPACITY],
        [cut + SHELL_RAMPS * ramp, 0],
        [Math.max(high, cut + (SHELL_RAMPS + 1) * ramp), 0],
      ]
    : [
        [Math.min(low, cut), 0],
        [cut, 0],
        [cut + ramp, 1],
        [Math.max(high, cut + 2 * ramp), 1],
      ];
  return { colours, opacities: inOrder(opacities), light: SURFACE_LIGHT };
}

function projectionLook({ brightness, palette }, [low, high]) {
  const span = high - low || 1;
  const bottom = low + 0.04 * span;
  const top = Math.max(
    bottom + 1e-3 * span,
    low + (1.02 - 0.9 * brightness) * span,
  );
  const colours = Array.from({ length: PROJECTION_COLOURS }, (_, index) => {
    const share = index / (PROJECTION_COLOURS - 1);
    return [
      bottom + share * (top - bottom),
      ...rampColour(palette.map, smoothShare(share)),
    ];
  });
  const opacities = [
    [bottom, 0],
    [bottom + PROJECTION_CLEAR * (top - bottom), 1],
  ];
  return { colours, opacities, light: PROJECTION_LIGHT };
}

/**
 * The preview's style as what a renderer draws with: a 3D preset of
 * Cornerstone's kind (which the Native renderer takes too), its opacity
 * curve as points, and the blend.
 *
 * @param {object} style
 * @param {"surface" | "mip"} style.mode
 * @param {number} style.threshold 0 to 1 across the copy's range
 * @param {number} style.brightness 0 to 1: how soon the projection whitens
 * @param {keyof PALETTES} style.palette
 * @param {number[]} range the copy's values from dark to bright
 * @param {boolean} withSegments a SEG's segments are shown inside
 * @returns {{ preset: object, opacityCurve: number[][],
 *   blend: "composite" | "maximum" }}
 */
export function lookOf(style, range, withSegments) {
  const palette = PALETTES[style.palette] ?? PALETTES.natural;
  const isProjection = style.mode === "mip";
  const { colours, opacities, light } = isProjection
    ? projectionLook({ ...style, palette }, range)
    : surfaceLook({ ...style, palette }, range, withSegments);
  return {
    preset: {
      name: isProjection ? "Explorer preview MIP" : "Explorer preview surface",
      gradientOpacity: "4 0 1 255 1",
      scalarOpacity: curveText(opacities),
      colorTransfer: curveText(colours),
      interpolation: "1",
      ...light,
    },
    opacityCurve: opacities,
    blend: isProjection ? "maximum" : "composite",
  };
}

// ————— Which way the picture faces —————

// The letter for the patient direction a direction points along.
function directionLetter(direction) {
  const towards = [
    [direction[0], "L", "R"],
    [direction[1], "P", "A"],
    [direction[2], "S", "I"],
  ];
  const [amount, positive, negative] = towards.reduce((best, axis) =>
    Math.abs(axis[0]) > Math.abs(best[0]) ? axis : best,
  );
  return amount >= 0 ? positive : negative;
}

/**
 * The patient direction each edge of the picture faces, for a camera of
 * Cornerstone's kind (the Native renderer describes its own the same way).
 */
export function edgesOf(camera) {
  const { right, up } = cameraAxes(camera);
  const away = (vector) => vector.map((value) => -value);
  return {
    left: directionLetter(away(right)),
    right: directionLetter(right),
    top: directionLetter(up),
    bottom: directionLetter(away(up)),
  };
}

/**
 * Tells `onOrientation` the edges' directions whenever the view turns.
 *
 * @param {HTMLElement} element the renderer's element: both renderers say
 *   there when the camera changes
 * @param {() => object | null} getCamera
 * @param {(edges: object) => void} [onOrientation]
 * @returns {() => void} stops
 */
export function followOrientation(element, getCamera, onOrientation) {
  if (!onOrientation) return () => {};
  let told = "";
  const tell = () => {
    const camera = getCamera();
    if (!camera) return;
    const edges = edgesOf(camera);
    const key = Object.values(edges).join("");
    if (key === told) return;
    told = key;
    onOrientation(edges);
  };
  element.addEventListener(EVENTS.CAMERA_MODIFIED, tell);
  element.addEventListener(EVENTS.IMAGE_RENDERED, tell);
  return () => {
    element.removeEventListener(EVENTS.CAMERA_MODIFIED, tell);
    element.removeEventListener(EVENTS.IMAGE_RENDERED, tell);
  };
}

// ————— Turning by itself —————

/**
 * The camera turned about its own up direction, through the point it looks
 * at: one step of turning by itself.
 */
export function turnedView(camera, radians) {
  return turnedCamera(
    camera,
    camera.focalPoint,
    normalize(camera.viewUp),
    radians,
  );
}

/**
 * Calls `turn(radians)` on every frame it is due, at the Graphics quality
 * setting's pace for things that move by themselves, until stopped. It skips
 * while `isHeld()` (a drag in progress).
 *
 * @returns {() => void} stops
 */
export function startTurning(turn, isHeld = () => false) {
  let frame = 0;
  let last = 0;
  let stopped = false;
  const step = (now) => {
    if (stopped) return;
    frame = requestAnimationFrame(step);
    const { fps } = getGraphicsProfile();
    if (last && now - last < 1000 / fps - 2) return;
    const seconds = last
      ? Math.min(MOST_SECONDS_A_STEP, (now - last) / 1000)
      : 0;
    last = now;
    if (seconds === 0 || isHeld()) return;
    turn((2 * Math.PI * seconds) / SECONDS_PER_TURN);
  };
  frame = requestAnimationFrame(step);
  return () => {
    stopped = true;
    cancelAnimationFrame(frame);
  };
}

/**
 * Whether a pointer is pressed on `element` (a drag of the picture), for the
 * turning to wait.
 *
 * @returns {{ isHeld: () => boolean, stop: () => void }}
 */
export function followPresses(element) {
  let pressed = 0;
  const down = () => {
    pressed += 1;
  };
  const up = () => {
    pressed = 0;
  };
  element.addEventListener("pointerdown", down, true);
  window.addEventListener("pointerup", up, true);
  window.addEventListener("pointercancel", up, true);
  return {
    isHeld: () => pressed > 0,
    stop() {
      element.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
    },
  };
}

/**
 * A card's picture only turns: the wheel scrolls the page and the other
 * buttons do nothing. Both renderers listen on or under `element`, so these
 * stop the events on their way down, before either hears them.
 *
 * @returns {() => void} stops
 */
export function keepToTurning(element) {
  const stop = (event) => event.stopPropagation();
  const stopOtherButtons = (event) => {
    if (event.button !== 0) event.stopPropagation();
  };
  const noMenu = (event) => event.preventDefault();
  element.addEventListener("wheel", stop, true);
  element.addEventListener("pointerdown", stopOtherButtons, true);
  element.addEventListener("mousedown", stopOtherButtons, true);
  element.addEventListener("contextmenu", noMenu);
  return () => {
    element.removeEventListener("wheel", stop, true);
    element.removeEventListener("pointerdown", stopOtherButtons, true);
    element.removeEventListener("mousedown", stopOtherButtons, true);
    element.removeEventListener("contextmenu", noMenu);
  };
}

// ————— The lines over the picture —————

const SVG = "http://www.w3.org/2000/svg";
const CUT_OPACITY = 0.75;
const BOX_OPACITY = 0.95;

// A box's twelve edges, as pairs of shares of the copy's extent.
function boxEdges(min, max) {
  const corner = (bits) =>
    [0, 1, 2].map((axis) => (bits & (1 << axis) ? max[axis] : min[axis]));
  const edges = [];
  for (let bits = 0; bits < 8; bits += 1) {
    for (let axis = 0; axis < 3; axis += 1) {
      if (bits & (1 << axis)) continue;
      edges.push([corner(bits), corner(bits | (1 << axis))]);
    }
  }
  return edges;
}

// A cut across voxel axis `axis` at `share`, as a frame round the copy.
function cutEdges(axis, share) {
  const [first, second] = [0, 1, 2].filter((other) => other !== axis);
  const point = (a, b) => {
    const at = [0, 0, 0];
    at[axis] = share;
    at[first] = a;
    at[second] = b;
    return at;
  };
  const corners = [point(0, 0), point(1, 0), point(1, 1), point(0, 1)];
  return corners.map((corner, index) => [corner, corners[(index + 1) % 4]]);
}

/**
 * The flat views' cuts and the boxes, as lines over the picture. They are
 * drawn over it, not into it: a cut or a box behind the surface still shows,
 * as it always has in the preview. Each frame the renderer draws moves them
 * with the view (`redraw`).
 *
 * @param {HTMLElement} element the renderer's element; the layer goes in it
 * @param {(world: number[]) => number[]} project patient position to the
 *   picture's place, in CSS pixels
 * @param {HTMLElement} [drawnIn] where the renderer says it drew a frame,
 *   if not `element` (Cornerstone's events don't bubble)
 */
export function createGuideLayer(element, project, drawnIn = element) {
  const layer = document.createElementNS(SVG, "svg");
  layer.setAttribute("class", "exam-preview__guides");
  layer.setAttribute("aria-hidden", "true");
  element.append(layer);
  // [{ line, from, to }] with patient positions.
  let lines = [];

  function redraw() {
    if (lines.length === 0) return;
    const { clientWidth: width, clientHeight: height } = element;
    layer.setAttribute("viewBox", `0 0 ${width} ${height}`);
    for (const { line, from, to } of lines) {
      const [x1, y1] = project(from);
      const [x2, y2] = project(to);
      line.setAttribute("x1", x1.toFixed(1));
      line.setAttribute("y1", y1.toFixed(1));
      line.setAttribute("x2", x2.toFixed(1));
      line.setAttribute("y2", y2.toFixed(1));
    }
  }

  function addLines(copy, edges, { color, opacity, dashed }) {
    for (const [fromShares, toShares] of edges) {
      const line = document.createElementNS(SVG, "line");
      line.setAttribute("stroke", color);
      line.setAttribute("stroke-opacity", String(opacity));
      if (dashed) line.setAttribute("stroke-dasharray", "4 3");
      layer.append(line);
      lines.push({
        line,
        from: worldAt(copy, fromShares),
        to: worldAt(copy, toShares),
      });
    }
  }

  drawnIn.addEventListener(EVENTS.IMAGE_RENDERED, redraw);

  return {
    /**
     * @param {object | null} copy the copy shown, or null for no lines
     * @param {object} guides
     * @param {object[]} guides.cuts each flat view's voxel axis, the share
     *   it is at, and its colour
     * @param {object[]} guides.boxes `min` and `max` as shares of each voxel
     *   axis, `color`, and `dashed` for a box not yet saved
     */
    set(copy, { cuts = [], boxes = [] } = {}) {
      layer.replaceChildren();
      lines = [];
      if (!copy) return;
      for (const cut of cuts) {
        addLines(copy, cutEdges(cut.axis, cut.share), {
          color: cut.color,
          opacity: CUT_OPACITY,
        });
      }
      for (const box of boxes) {
        addLines(copy, boxEdges(box.min, box.max), {
          color: box.color,
          opacity: BOX_OPACITY,
          dashed: box.dashed,
        });
      }
      redraw();
    },
    redraw,
    dispose() {
      drawnIn.removeEventListener(EVENTS.IMAGE_RENDERED, redraw);
      layer.remove();
    },
  };
}

// ————— A SEG's segments as surfaces —————

const builtSurfaces = new WeakMap();

// Each label's voxels' bounds in the copy: [low x, y, z, high x, y, z].
function labelBounds(labels, [width, height, depth], count) {
  const bounds = new Map();
  let index = 0;
  for (let z = 0; z < depth; z += 1) {
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1, index += 1) {
        const label = labels[index];
        if (label === 0 || label > count) continue;
        const known = bounds.get(label);
        if (!known) {
          bounds.set(label, [x, y, z, x, y, z]);
          continue;
        }
        if (x < known[0]) known[0] = x;
        if (y < known[1]) known[1] = y;
        if (x > known[3]) known[3] = x;
        if (y > known[4]) known[4] = y;
        known[5] = z;
      }
    }
  }
  return bounds;
}

// One label's voxels as a block with a layer of outside all round, which
// the surface builder needs, and where the block lies in the patient.
function blockOf(segments, label, [x0, y0, z0, x1, y1, z1]) {
  const { labels, volume: copy } = segments;
  const [width, height] = copy.size;
  const size = [x1 - x0 + 3, y1 - y0 + 3, z1 - z0 + 3];
  const voxels = new Uint8Array(size[0] * size[1] * size[2]);
  for (let z = z0; z <= z1; z += 1) {
    for (let y = y0; y <= y1; y += 1) {
      const from = (z * height + y) * width;
      const to = ((z - z0 + 1) * size[1] + (y - y0 + 1)) * size[0] + 1;
      for (let x = x0; x <= x1; x += 1) {
        if (labels[from + x] === label) voxels[to + x - x0] = 1;
      }
    }
  }
  // The block's first voxel is the copy's voxel before the label's first.
  const corner = [x0 - 1, y0 - 1, z0 - 1].map(
    (index, axis) => (index + 0.5) / copy.size[axis],
  );
  return {
    voxels,
    size,
    place: {
      origin: worldAt(copy, corner),
      spacing: [...copy.spacing],
      direction: copy.axes.flat(),
    },
  };
}

/**
 * A SEG's segments on the copy shown (previewSegments' segLabelsFor) as
 * surfaces, one a segment, in the patient positions the renderers place the
 * copy at. Built off the page (engine/labels/surfaceBuilder), once for each
 * `segments`.
 *
 * @returns {Promise<{ key: string, points: Float32Array,
 *   normals: Float32Array, triangles: Uint32Array, colour: number[] }[]>}
 */
export function segmentSurfacesOf(segments) {
  const known = builtSurfaces.get(segments);
  if (known) return known;
  const { labels, colors, volume: copy } = segments;
  const bounds = labelBounds(labels, copy.size, colors.length);
  const built = Promise.all(
    [...bounds].map(async ([label, box]) => {
      const { voxels, size, place } = blockOf(segments, label, box);
      const surface = await buildSurface(voxels, size, place);
      return {
        key: `explorer-segment-${label}`,
        ...surface,
        colour: colors[label - 1],
      };
    }),
  )
    .then((surfaces) =>
      surfaces.filter((surface) => surface.triangles.length > 0),
    )
    // The body is still drawn, as a shell over nothing: said, not thrown.
    .catch((error) => {
      console.warn(
        "[previewScene] the segments' surfaces weren't made:",
        describeError(error),
      );
      return [];
    });
  builtSurfaces.set(segments, built);
  return built;
}
