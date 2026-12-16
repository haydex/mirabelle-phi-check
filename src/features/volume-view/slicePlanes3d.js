/**
 * Where the axial, coronal and sagittal panes are cutting, drawn on the 3D
 * pane as three outlined planes in the crosshairs' colours. Off unless the
 * curator turns it on in the title bar's Viewports menu.
 *
 * The planes are an SVG over the canvas, like the PHI boxes (phi/phi3dMarks):
 * they work the same over the Native renderer and Cornerstone, can't disturb
 * the volume, and stay out of the PHI check, which reads the canvas. So the
 * body never hides them, and they take no mouse.
 */

import { useSyncExternalStore } from "react";

import { Enums } from "@/engine/enums";
import { addScaled, cross, dot, subtract } from "@/engine/math/vec3";
import { describeError } from "@/lib/describeError";
import { isBoolean, readSavedChoice, saveChoice } from "@/lib/savedChoice";

import "./slicePlanes3d.css";

const STORAGE_KEY = "mirabelle.slicePlanes3d";
const SVG_NS = "http://www.w3.org/2000/svg";

/** Each pane's plane colour, here and as a crosshair line in the others. */
export const PLANE_COLOURS = Object.freeze({
  axial2d: "rgb(200, 0, 0)",
  sagittal2d: "rgb(200, 200, 0)",
  coronal2d: "rgb(0, 200, 0)",
});

// ————— The choice —————

let shown = readSavedChoice(STORAGE_KEY, false, isBoolean);
// The menu's switch and the 3D pane's overlay.
const choiceListeners = new Set();

function subscribeChoice(listener) {
  choiceListeners.add(listener);
  return () => choiceListeners.delete(listener);
}

export function setSlicePlanesShown(next) {
  if (next === shown) return;
  shown = next;
  saveChoice(STORAGE_KEY, next);
  choiceListeners.forEach((listener) => listener());
}

export function useSlicePlanesShown() {
  return useSyncExternalStore(subscribeChoice, () => shown);
}

// ————— The 2D panes —————

// The 2D panes showing an exam, by pane id.
const slicePanes = new Map();
const sliceListeners = new Set();
const tellSliceListeners = () => sliceListeners.forEach((tell) => tell());

/**
 * Have a 2D pane's slice drawn on the 3D pane.
 *
 * @param {object} viewport a Cornerstone volume viewport, or a native one
 * @param {HTMLElement} element its element
 * @returns {() => void} stops
 */
export function attachSlicePlane(viewport, element) {
  slicePanes.set(viewport.id, viewport);
  element.addEventListener(Enums.Events.IMAGE_RENDERED, tellSliceListeners);
  tellSliceListeners();
  return () => {
    element.removeEventListener(
      Enums.Events.IMAGE_RENDERED,
      tellSliceListeners,
    );
    if (slicePanes.get(viewport.id) !== viewport) return;
    slicePanes.delete(viewport.id);
    tellSliceListeners();
  };
}

// ————— The 3D pane —————

const CORNERS = [0, 1, 2, 3, 4, 5, 6, 7];
const bitOf = (corner, axis) => (corner >> axis) & 1;
// The box's 12 edges: corner n's bit `axis` is its low or high side there.
const EDGES = CORNERS.flatMap((corner) =>
  [0, 1, 2]
    .filter((axis) => !bitOf(corner, axis))
    .map((axis) => [corner, corner | (1 << axis)]),
);

/** The volume's eight corners in patient space, to its voxels' outer faces. */
function volumeCorners(imageData) {
  const dimensions = imageData.getDimensions();
  return CORNERS.map((corner) =>
    imageData.indexToWorld(
      dimensions.map((count, axis) =>
        bitOf(corner, axis) ? count - 0.5 : -0.5,
      ),
      [0, 0, 0],
    ),
  );
}

/**
 * The outline of a plane's cut through the volume: where it crosses the box's
 * edges, in order around it. A rectangle for a plane along the volume's axes,
 * and up to six sides for a tilted one. Empty when it misses the volume.
 */
function cutThroughVolume(corners, point, normal) {
  const distances = corners.map((corner) =>
    dot(subtract(corner, point), normal),
  );
  const crossings = EDGES.filter(
    ([from, to]) => distances[from] >= 0 !== distances[to] >= 0,
  ).map(([from, to]) =>
    addScaled(
      corners[from],
      subtract(corners[to], corners[from]),
      distances[from] / (distances[from] - distances[to]),
    ),
  );
  if (crossings.length < 3) return [];

  const middle = [0, 1, 2].map(
    (axis) =>
      crossings.reduce((sum, crossing) => sum + crossing[axis], 0) /
      crossings.length,
  );
  const right = subtract(crossings[0], middle);
  const up = cross(normal, right);
  // `up` is as long as `right`, so the angles come out true.
  const angleOf = (crossing) => {
    const offset = subtract(crossing, middle);
    return Math.atan2(dot(offset, up), dot(offset, right));
  };
  return crossings
    .map((crossing) => ({ crossing, angle: angleOf(crossing) }))
    .sort((a, b) => a.angle - b.angle)
    .map(({ crossing }) => crossing);
}

function createOverlay(element) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "slice-planes-3d");
  svg.setAttribute("aria-hidden", "true");
  const outlines = Object.entries(PLANE_COLOURS).map(([paneId, colour]) => {
    const outline = document.createElementNS(SVG_NS, "polygon");
    outline.style.setProperty("--plane-colour", colour);
    svg.appendChild(outline);
    return { paneId, outline };
  });
  element.appendChild(svg);
  return { svg, outlines };
}

/**
 * Draw the 2D panes' slices on the 3D pane while the choice is on.
 *
 * @param {object} viewport a Cornerstone VolumeViewport3D, or the native pane
 * @param {HTMLElement} element its element
 * @returns {() => void} removes them
 */
export function attachSlicePlanes3d(viewport, element) {
  const { svg, outlines } = createOverlay(element);
  let frame = 0;

  function pointsOf(paneId, corners) {
    const slicePane = slicePanes.get(paneId);
    if (!slicePane || !corners) return "";
    const { focalPoint, viewPlaneNormal } = slicePane.getCamera();
    return cutThroughVolume(corners, focalPoint, viewPlaneNormal)
      .map((world) =>
        viewport
          .worldToCanvas(world)
          .map((value) => value.toFixed(1))
          .join(),
      )
      .join(" ");
  }

  function draw() {
    svg.style.display = shown ? "" : "none";
    if (!shown) return;
    try {
      const imageData = viewport.getImageData()?.imageData;
      const corners = imageData?.indexToWorld && volumeCorners(imageData);
      for (const { paneId, outline } of outlines) {
        outline.setAttribute("points", pointsOf(paneId, corners));
      }
    } catch (error) {
      // While an exam changes, a pane can be between volumes. Its next
      // picture draws the planes again.
      console.warn("[slicePlanes3d] couldn't draw:", describeError(error));
    }
  }

  // The three 2D panes can all draw in one frame: one redraw does for them.
  function drawSoon() {
    if (!shown || frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      draw();
    });
  }

  element.addEventListener(Enums.Events.IMAGE_RENDERED, draw);
  const stopChoice = subscribeChoice(draw);
  sliceListeners.add(drawSoon);
  draw();

  return () => {
    cancelAnimationFrame(frame);
    element.removeEventListener(Enums.Events.IMAGE_RENDERED, draw);
    stopChoice();
    sliceListeners.delete(drawSoon);
    svg.remove();
  };
}
