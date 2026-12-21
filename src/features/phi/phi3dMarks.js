/**
 * The 3D pane's part of the PHI check. It marks flagged places in the volume with
 * a box that turns with the view, and checks what's actually on screen: once the
 * view has settled, or every couple of seconds while it keeps turning, its pixels
 * go past the same text detector as the slices.
 *
 * A box, a flag's or a mask box of the Multi mode, is drawn inside the volume, as
 * the selection is (lib/maskBox.js), so the anatomy in front of it covers it. Its
 * label stays over the canvas, where it can always be read. Past what the volume
 * can hold, a box is an SVG over the canvas instead.
 * Only the labels take the mouse, so rotating works through the rest.
 */

import { Enums } from "@/engine/enums";

import { describeError } from "@/lib/describeError";
import {
  MAX_MARK_BOXES,
  SELECTION_EDGE_COLOR,
  setMarkBoxes,
} from "@/lib/maskBox";
import { messages } from "@/lib/messages";

import { DECISION } from "./phiDecisions";
import {
  applyOwnColor,
  dot,
  labelFor,
  shownFindings,
  toneRgbOf,
  volumeCoordsOf,
} from "./phiMarkGeometry";
import { detectTextInWorker, readKinds } from "./phiScanner";
import {
  addViewFinding,
  areProjectionsChecked,
  getPhiSnapshot,
  selectFinding,
  setViewCheck,
  subscribe,
} from "./phiStore";

import "./phiMarks.css";

const SVG_NS = "http://www.w3.org/2000/svg";
const LAYER_CLASS = "phi-marks";
const FLASH_MS = 1400;
const LABEL_WIDTH_PX = 60;
const LABEL_HEIGHT_PX = 22;
const LABEL_GAP_PX = 2;
// How strong a flag's glass is, on the scale of the mask opacity slider.
const FLAG_GLASS_OPACITY = 0.3;

// How long the view has to hold still before what's on it is checked.
const VIEW_SETTLE_MS = 700;
// A view that keeps moving, as the 3D pane does when it turns by itself, is
// checked anyway this long after it started, so each side is read as it comes
// round.
const VIEW_MAX_WAIT_MS = 2000;
// A pane that's off or minimized is 1 px across, so there's nothing on screen to
// check, and reading those few pixels would report the view as clear.
const MIN_CHECKED_PANE_CSS_PX = 2;

// What's on screen is checked once the whole volume is in and its flattened views
// are checked, so their marks are there to tell a hit seen again. The slices' text
// scan can still be going on.
const isVolumeChecked = (snapshot) =>
  snapshot.phase === "done" || areProjectionsChecked(snapshot.examKey);
// A rendered surface is busier than a slice: stacked slices leave ridges that read as
// rows of tiny marks. Measured on real volumes, what's left once a hit has to be this
// tall, as a share of the pane, is lettering a person could read: typical false marks
// are a third the height of typical lettering. A scanner table reads as a line of
// text at any size, so the reader has to be able to make out a word as well.
const MIN_VIEW_SCORE = 0.7;
const MIN_VIEW_CHARACTER_SHARE = 0.036;
const MAX_VIEW_HITS_READ = 6;
// A hit this far inside a box already marked is that box again.
const MIN_SAME_PLACE_OVERLAP = 0.5;
// Sampled for a change of picture: every so many bytes of the canvas.
const HASH_STEP_BYTES = 64;
// How much of the volume's height shows around a zone it turns to.
const FIT_MARGIN = 1.25;

// A camera on each side of the patient, upright. Patient space is LPS: +x left,
// +y posterior, +z superior; the normal points from the volume to the camera.
const VIEW_CAMERAS = {
  front: { viewPlaneNormal: [0, -1, 0], viewUp: [0, 0, 1] },
  side: { viewPlaneNormal: [1, 0, 0], viewUp: [0, 0, 1] },
  top: { viewPlaneNormal: [0, 0, 1], viewUp: [0, -1, 0] },
};

const CORNER_COUNT = 8;
const bitOf = (corner, axis) => (corner >> axis) & 1;

// Corner n's bit `axis` says whether it's on the box's low or high side there.
const EDGES = [];
for (let corner = 0; corner < CORNER_COUNT; corner += 1) {
  for (let axis = 0; axis < 3; axis += 1) {
    if (!bitOf(corner, axis)) EDGES.push([corner, corner | (1 << axis), axis]);
  }
}

function subtract(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function boxWorldCorners(imageData, { i, j, k }) {
  const low = [i.min - 0.5, j.min - 0.5, k.min - 0.5];
  const high = [i.max + 0.5, j.max + 0.5, k.max + 0.5];
  const corners = [];
  for (let corner = 0; corner < CORNER_COUNT; corner += 1) {
    corners.push(
      imageData.indexToWorld(
        [0, 1, 2].map((axis) => (bitOf(corner, axis) ? high : low)[axis]),
        [0, 0, 0],
      ),
    );
  }
  return corners;
}

function pathThrough(points) {
  const [first, ...rest] = points;
  const line = rest
    .map(([x, y]) => `L${x.toFixed(1)} ${y.toFixed(1)}`)
    .join("");
  return `M${first[0].toFixed(1)} ${first[1].toFixed(1)}${line}`;
}

// The box as seen now: faces toward the camera, with edges split by whether any
// face they border can be seen.
function boxDrawing(viewport, imageData, coords) {
  const worlds = boxWorldCorners(imageData, coords);
  const points = worlds.map((world) => viewport.worldToCanvas(world));
  const { viewPlaneNormal } = viewport.getCamera();
  const axes = [0, 1, 2].map((axis) => subtract(worlds[1 << axis], worlds[0]));
  const facesCamera = (axis, side) =>
    (side ? 1 : -1) * dot(axes[axis], viewPlaneNormal) > 0;

  let front = "";
  let back = "";
  for (const [from, to, along] of EDGES) {
    const [first, second] = [0, 1, 2].filter((axis) => axis !== along);
    const isSeen =
      facesCamera(first, bitOf(from, first)) ||
      facesCamera(second, bitOf(from, second));
    const segment = pathThrough([points[from], points[to]]);
    if (isSeen) front += segment;
    else back += segment;
  }

  let fill = "";
  for (let axis = 0; axis < 3; axis += 1) {
    const [u, v] = [0, 1, 2].filter((other) => other !== axis);
    for (const side of [0, 1]) {
      if (!facesCamera(axis, side)) continue;
      const base = side << axis;
      fill += `${pathThrough(
        [
          base,
          base | (1 << u),
          base | (1 << u) | (1 << v),
          base | (1 << v),
        ].map((corner) => points[corner]),
      )}Z`;
    }
  }
  return { front, back, fill, points };
}

function svgElement(name, className, parent) {
  const element = document.createElementNS(SVG_NS, name);
  element.setAttribute("class", className);
  parent.appendChild(element);
  return element;
}

function createLabel(findingId, layer) {
  const label = document.createElement("button");
  label.type = "button";
  label.className = "phi-mark-label phi-3d-label";
  label.addEventListener("mousedown", (event) => event.stopPropagation());
  label.addEventListener("click", (event) => {
    event.stopPropagation();
    selectFinding(findingId);
  });
  layer.appendChild(label);
  return label;
}

function createBox(findingId, svg, layer) {
  const group = svgElement("g", "phi-box3d", svg);
  return {
    group,
    fill: svgElement("path", "phi-box3d-fill", group),
    back: svgElement("path", "phi-box3d-back", group),
    front: svgElement("path", "phi-box3d-front", group),
    label: createLabel(findingId, layer),
  };
}

function removeBox(entry) {
  entry.group.remove();
  entry.label.remove();
}

function boxClassName(finding, selected, flashing) {
  return [
    "phi-box3d",
    `phi-tone-${finding.severity}`,
    finding.decision === DECISION.PHI ? "is-confirmed" : "",
    selected ? "is-selected" : "",
    flashing ? "is-flashing" : "",
  ]
    .filter(Boolean)
    .join(" ");
}

const overlaps = (spot, other) =>
  Math.abs(spot.x - other.x) < LABEL_WIDTH_PX &&
  Math.abs(spot.y - other.y) < LABEL_HEIGHT_PX;

// The label goes at the box's top corner, kept inside the pane, and below any
// label already placed there (`placed`), so none hides another.
function placeLabel(label, points, paneWidth, placed) {
  const top = points.reduce((best, point) =>
    point[1] < best[1] ? point : best,
  );
  const x = Math.min(
    Math.max(top[0] - LABEL_WIDTH_PX / 2, 2),
    Math.max(paneWidth - LABEL_WIDTH_PX, 2),
  );
  const spot = { x, y: Math.max(top[1] - LABEL_HEIGHT_PX, 2) };
  while (placed.some((other) => overlaps(spot, other))) {
    spot.y += LABEL_HEIGHT_PX + LABEL_GAP_PX;
  }
  placed.push(spot);
  label.style.left = `${spot.x}px`;
  label.style.top = `${spot.y}px`;
}

const AXES = ["i", "j", "k"];

// Everything the drawing of a mask box in the volume depends on.
function volumeBoxKey({ finding, coords }, selectedId) {
  return [
    finding.id,
    finding.color ?? finding.severity,
    finding.fillOpacity,
    finding.id === selectedId,
    finding.decision,
    ...AXES.flatMap((axis) => [coords[axis].min, coords[axis].max]),
  ].join(",");
}

// Where the view is looking from, in words for the panel. The normal points from
// the volume to the camera.
function sideOfCamera([x, y, z]) {
  const [sizeX, sizeY, sizeZ] = [Math.abs(x), Math.abs(y), Math.abs(z)];
  if (sizeZ >= sizeX && sizeZ >= sizeY) return z > 0 ? "top" : "bottom";
  if (sizeY >= sizeX) return y > 0 ? "back" : "front";
  return x > 0 ? "left" : "right";
}

function cameraSignature(viewport, camera = viewport.getCamera()) {
  const { position, viewUp, parallelScale } = camera;
  const { clientWidth, clientHeight } = viewport.canvas;
  return [...position, ...viewUp, parallelScale, clientWidth, clientHeight]
    .map((value) => Math.round(value * 100))
    .join(",");
}

function pictureHash(data) {
  let hash = 0;
  for (let i = 0; i < data.length; i += HASH_STEP_BYTES) {
    hash = (Math.imul(hash, 31) + data[i]) | 0;
  }
  return hash;
}

// What the pane is showing, as rows of pixels from the top, and the camera it
// is seen from. Cornerstone draws into a 2D canvas that can be read as it is.
// The native 3D pane (features/native-3d) draws with the graphics card, and
// hands its own over a few frames later, or null when it has none just then:
// whatever gives it one draws it again, and that has the check come back.
async function pictureOf(viewport) {
  if (typeof viewport.readPictureLater === "function") {
    return viewport.readPictureLater();
  }
  const { canvas } = viewport;
  const { data, width, height } = canvas
    .getContext("2d")
    .getImageData(0, 0, canvas.width, canvas.height);
  return { data, width, height, camera: viewport.getCamera() };
}

function cropOfCanvas(data, canvasWidth, box) {
  const pixels = new Uint8ClampedArray(box.width * box.height * 4);
  for (let row = 0; row < box.height; row += 1) {
    const start = ((box.y + row) * canvasWidth + box.x) * 4;
    pixels.set(
      data.subarray(start, start + box.width * 4),
      row * box.width * 4,
    );
  }
  return { pixels, columns: box.width, rows: box.height };
}

function rectOverlapShare(a, b) {
  const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  if (width <= 0 || height <= 0) return 0;
  const area = (r) => (r.right - r.left) * (r.bottom - r.top);
  return (width * height) / Math.min(area(a), area(b));
}

function boundsOfPoints(points) {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  };
}

/**
 * Show PHI marks on the 3D pane, and check what it shows.
 *
 * @param {object} viewport a VolumeViewport3D, or the native 3D pane
 * @param {HTMLElement} element its element
 * @returns {() => void} removes them
 */
export function attachPhi3dMarks(viewport, element) {
  const layer = document.createElement("div");
  layer.className = LAYER_CLASS;
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "phi-3d-svg");
  layer.appendChild(svg);
  element.appendChild(layer);

  const boxes = new Map();
  const screenMarks = new Map();
  let lastSelectionNonce = getPhiSnapshot().selectionNonce;
  let lastViewRequestNonce = getPhiSnapshot().view3dRequest.nonce;
  let flashingId = null;
  let flashTimer = null;
  let settleTimer = null;
  // When the view last changed, and when it started changing since the last
  // check (null if it hasn't).
  let viewChangedAt = 0;
  let changingSince = null;
  // One picture at a time, so a slow reader can't build up a queue of them.
  let checkInFlight = false;
  let lastPictureHash = null;
  let wasVolumeChecked = false;
  let detached = false;

  const imageDataOf = () => viewport.getImageData()?.imageData;

  // What the mask boxes in the volume were last drawn from: they are drawn
  // again when that changes, not on every frame of a turning view.
  let volumeBoxesKey = "";

  // Cornerstone's volume on show. A new one comes with none of the boxes, so
  // they are drawn into it again. The native pane keeps its own.
  const shownVolumeUid = () =>
    viewport.getActors?.().find((item) => item?.actor?.isA?.("vtkVolume"))
      ?.uid ?? "";

  function drawBoxesInVolume(imageData, inVolume, snapshot) {
    const key = [
      snapshot.examKey,
      shownVolumeUid(),
      ...inVolume.map((box) => volumeBoxKey(box, snapshot.selectedId)),
    ].join("|");
    if (key === volumeBoxesKey) return;
    const drawn = setMarkBoxes(
      viewport,
      imageData,
      inVolume.map(({ finding, coords, entry }) => ({
        id: finding.id,
        coords,
        color: toneRgbOf(entry.label) ?? SELECTION_EDGE_COLOR,
        // A flag has no opacity slider: it is faint glass, never a solid block.
        opacity: finding.fillOpacity ?? FLAG_GLASS_OPACITY,
        chosen:
          finding.id === snapshot.selectedId ||
          finding.decision === DECISION.PHI,
      })),
    );
    // A volume that wasn't ready for them is tried again on the next frame.
    if (drawn) volumeBoxesKey = key;
  }

  function drawBoxes(snapshot, paneWidth) {
    const imageData = imageDataOf();
    const shown =
      snapshot.active && snapshot.marksVisible && imageData?.indexToWorld
        ? shownFindings(snapshot)
        : [];
    const seen = new Set();
    const placedLabels = [];
    const inVolume = [];
    for (const finding of shown) {
      seen.add(finding.id);
      let entry = boxes.get(finding.id);
      if (!entry) {
        entry = createBox(finding.id, svg, layer);
        boxes.set(finding.id, entry);
      }
      const coords = volumeCoordsOf(finding);
      const drawing = boxDrawing(viewport, imageData, coords);
      // Past what the volume can hold, a box is drawn over it.
      const isInVolume = inVolume.length < MAX_MARK_BOXES;
      if (isInVolume) inVolume.push({ finding, coords, entry });
      entry.group.setAttribute(
        "class",
        boxClassName(
          finding,
          finding.id === snapshot.selectedId,
          finding.id === flashingId,
        ),
      );
      // Text can lie inside a face zone or among objects, so neither stands for it.
      entry.isTextMark = finding.kind !== "face" && finding.kind !== "object";
      entry.bounds = boundsOfPoints(drawing.points);
      entry.fill.setAttribute("d", isInVolume ? "" : drawing.fill);
      entry.back.setAttribute("d", isInVolume ? "" : drawing.back);
      entry.front.setAttribute("d", isInVolume ? "" : drawing.front);
      entry.label.className = `phi-mark-label phi-3d-label phi-tone-${finding.severity}`;
      applyOwnColor(entry.group, finding);
      applyOwnColor(entry.label, finding);
      // Setting the same words again still replaces the text, and restyles for it.
      const text = labelFor(finding);
      if (entry.label.textContent !== text) entry.label.textContent = text;
      placeLabel(entry.label, drawing.points, paneWidth, placedLabels);
    }
    drawBoxesInVolume(imageData, inVolume, snapshot);
    boxes.forEach((entry, id) => {
      if (seen.has(id)) return;
      removeBox(entry);
      boxes.delete(id);
    });
  }

  // Hits from checking the screen belong to the exact view they were seen in.
  function drawScreenMarks(snapshot, signature) {
    const shown =
      snapshot.active && snapshot.marksVisible
        ? snapshot.findings.filter(
            (finding) =>
              finding.kind === "screen-text" &&
              (snapshot.blackingOut || finding.decision !== DECISION.NOT_PHI) &&
              finding.cameraSignature === signature,
          )
        : [];
    const seen = new Set();
    for (const finding of shown) {
      seen.add(finding.id);
      let mark = screenMarks.get(finding.id);
      if (!mark) {
        mark = document.createElement("div");
        const label = document.createElement("button");
        label.type = "button";
        label.className = "phi-mark-label";
        label.textContent = messages.phi.marks.text;
        label.addEventListener("mousedown", (e) => e.stopPropagation());
        label.addEventListener("click", (e) => {
          e.stopPropagation();
          selectFinding(finding.id);
        });
        mark.appendChild(label);
        layer.appendChild(mark);
        screenMarks.set(finding.id, mark);
      }
      mark.className = `phi-mark phi-tone-${finding.severity}${
        finding.id === snapshot.selectedId ? " is-selected" : ""
      }`;
      const { left, top, width, height } = finding.screenBox;
      mark.style.left = `${left}px`;
      mark.style.top = `${top}px`;
      mark.style.width = `${width}px`;
      mark.style.height = `${height}px`;
    }
    screenMarks.forEach((mark, id) => {
      if (seen.has(id)) return;
      mark.remove();
      screenMarks.delete(id);
    });
  }

  // This runs on every frame of a turning view. Both sizes are read before
  // anything is written: a read after a write makes the browser lay the page out
  // there and then, once per box.
  function draw() {
    const snapshot = getPhiSnapshot();
    const paneWidth = element.clientWidth;
    const signature = cameraSignature(viewport);
    drawBoxes(snapshot, paneWidth);
    drawScreenMarks(snapshot, signature);
  }

  function volumeCenter(imageData) {
    const [x, y, z] = imageData.getDimensions();
    return imageData.indexToWorld(
      [(x - 1) / 2, (y - 1) / 2, (z - 1) / 2],
      [0, 0, 0],
    );
  }

  function pointCamera(view, focalPoint, parallelScale) {
    const { viewPlaneNormal, viewUp } = VIEW_CAMERAS[view];
    const camera = viewport.getCamera();
    const distance = Math.hypot(
      ...subtract(camera.position, camera.focalPoint),
    );
    viewport.setCamera({
      viewPlaneNormal,
      viewUp,
      focalPoint,
      position: focalPoint.map(
        (value, axis) => value + distance * viewPlaneNormal[axis],
      ),
      parallelScale,
    });
    viewport.render();
  }

  // Facing the place and framing it, so there's nothing to rotate or zoom.
  function turnToBox(view, coords) {
    const imageData = imageDataOf();
    if (!imageData?.indexToWorld) return;
    const worlds = boxWorldCorners(imageData, coords);
    const center = [0, 1, 2].map(
      (axis) =>
        worlds.reduce((sum, world) => sum + world[axis], 0) / worlds.length,
    );
    const { viewUp, viewPlaneNormal } = VIEW_CAMERAS[view];
    const right = [
      viewUp[1] * viewPlaneNormal[2] - viewUp[2] * viewPlaneNormal[1],
      viewUp[2] * viewPlaneNormal[0] - viewUp[0] * viewPlaneNormal[2],
      viewUp[0] * viewPlaneNormal[1] - viewUp[1] * viewPlaneNormal[0],
    ];
    const extentAlong = (direction) => {
      const values = worlds.map((world) => dot(world, direction));
      return Math.max(...values) - Math.min(...values);
    };
    const { clientWidth, clientHeight } = viewport.canvas;
    const aspect = clientWidth / Math.max(clientHeight, 1);
    const halfHeight = Math.max(
      extentAlong(viewUp) / 2,
      extentAlong(right) / 2 / aspect,
    );
    pointCamera(view, center, halfHeight * FIT_MARGIN);
  }

  function turnToWholeVolume(view) {
    const imageData = imageDataOf();
    if (!imageData?.indexToWorld) return;
    pointCamera(
      view,
      volumeCenter(imageData),
      viewport.getCamera().parallelScale,
    );
    viewport.resetCamera({
      resetPan: true,
      resetZoom: true,
      resetToCenter: true,
    });
    viewport.render();
  }

  function goToFinding(finding) {
    if (finding.camera) {
      viewport.setCamera(finding.camera);
      viewport.render();
    } else if (finding.view) {
      turnToBox(finding.view, finding.voxelBox);
    } else if (finding.kind === "face") {
      turnToBox("front", finding.voxelBox);
    }
  }

  // A hit on screen that's only text already marked isn't a new flag. A face zone
  // doesn't count: it covers most of the head, and text on the head is news.
  function isAlreadyMarked(rect) {
    for (const entry of boxes.values()) {
      if (
        entry.isTextMark &&
        rectOverlapShare(rect, entry.bounds) >= MIN_SAME_PLACE_OVERLAP
      ) {
        return true;
      }
    }
    return false;
  }

  function screenFinding(box, data, width, scale, camera, signature, side) {
    const screenBox = {
      left: box.x / scale,
      top: box.y / scale,
      width: box.width / scale,
      height: box.height / scale,
    };
    return {
      id: `view3d:screen:${side}`,
      source: "view3d",
      kind: "screen-text",
      severity: "possible",
      title: messages.phi.view3d.screenTitle,
      detail: messages.phi.view3d.seenOnScreen[side],
      score: box.score,
      screenBox,
      camera,
      cameraSignature: signature,
      crop: cropOfCanvas(data, width, box),
    };
  }

  async function checkThisView({ whileMoving }) {
    const snapshot = getPhiSnapshot();
    const { canvas } = viewport;
    if (
      !snapshot.active ||
      !isVolumeChecked(snapshot) ||
      !canvas?.width ||
      canvas.clientWidth < MIN_CHECKED_PANE_CSS_PX
    ) {
      return;
    }
    const { examKey } = snapshot;
    checkInFlight = true;
    const picture = await pictureOf(viewport);
    // Of a pane that has changed size since, it is no use: a hit's place on it
    // isn't its place on the pane. The change has the next check on its way.
    const isOfThisPane =
      picture?.width === canvas.width && picture.height === canvas.height;
    const hash = isOfThisPane ? pictureHash(picture.data) : lastPictureHash;
    if (detached || hash === lastPictureHash) {
      finishViewCheck();
      return;
    }
    lastPictureHash = hash;

    const { data, width, height, camera } = picture;
    const signature = cameraSignature(viewport, camera);
    const side = sideOfCamera(camera.viewPlaneNormal);
    const scale = canvas.width / Math.max(canvas.clientWidth, 1);
    // While the view turns, the pane's note would flash on every check.
    if (!whileMoving) setViewCheck(examKey, "checking");
    detectTextInWorker(
      {
        pixels: data.slice(),
        width,
        height,
        samplesPerPixel: 4,
        isRendered: true,
        withSideways: true,
      },
      {
        onBoxes: async (found) => {
          try {
            if (detached) return;
            const candidates = found
              .filter(
                (box) =>
                  box.score >= MIN_VIEW_SCORE &&
                  box.characterHeight >= MIN_VIEW_CHARACTER_SHARE * height &&
                  !isAlreadyMarked({
                    left: box.x / scale,
                    top: box.y / scale,
                    right: (box.x + box.width) / scale,
                    bottom: (box.y + box.height) / scale,
                  }),
              )
              .slice(0, MAX_VIEW_HITS_READ);
            const kinds = await readKinds(
              { pixels: data, width, height, samplesPerPixel: 4 },
              candidates,
            );
            if (detached) return;
            // As on the flattened views: only what the reader makes a word of.
            const hits = candidates.filter(
              (_, index) => kinds[index] === "other",
            );
            setViewCheck(examKey, hits.length > 0 ? "flagged" : "clear");
            if (hits.length > 0) {
              addViewFinding(
                examKey,
                screenFinding(
                  hits[0],
                  data,
                  width,
                  scale,
                  camera,
                  signature,
                  side,
                ),
              );
            }
          } finally {
            finishViewCheck();
          }
        },
        onFailed: () => {
          setViewCheck(examKey, "idle");
          finishViewCheck();
        },
      },
    );
  }

  async function runViewCheck() {
    settleTimer = null;
    const whileMoving = performance.now() - viewChangedAt < VIEW_SETTLE_MS;
    changingSince = null;
    try {
      await checkThisView({ whileMoving });
    } catch (error) {
      checkInFlight = false;
      console.warn(
        "[phi3dMarks] couldn't check the 3D view",
        describeError(error),
      );
    }
  }

  // Once the view has held still, or once it has been changing for the longest
  // wait. Not while a check is reading: that one arms the next when it's done.
  function armViewCheck() {
    clearTimeout(settleTimer);
    settleTimer = null;
    if (detached || checkInFlight || changingSince === null) return;
    const now = performance.now();
    const untilSettled = viewChangedAt + VIEW_SETTLE_MS - now;
    const untilLongestWait = changingSince + VIEW_MAX_WAIT_MS - now;
    settleTimer = setTimeout(
      runViewCheck,
      Math.max(0, Math.min(untilSettled, untilLongestWait)),
    );
  }

  function finishViewCheck() {
    checkInFlight = false;
    armViewCheck();
  }

  function scheduleViewCheck() {
    const now = performance.now();
    viewChangedAt = now;
    changingSince ??= now;
    armViewCheck();
  }

  function flash(id) {
    flashingId = id;
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      flashingId = null;
      draw();
    }, FLASH_MS);
  }

  function onStoreChange() {
    const snapshot = getPhiSnapshot();
    if (snapshot.selectionNonce !== lastSelectionNonce) {
      lastSelectionNonce = snapshot.selectionNonce;
      const selected = snapshot.findings.find(
        (finding) => finding.id === snapshot.selectedId,
      );
      if (selected) {
        goToFinding(selected);
        flash(selected.id);
      }
    }
    if (snapshot.view3dRequest.nonce !== lastViewRequestNonce) {
      lastViewRequestNonce = snapshot.view3dRequest.nonce;
      turnToWholeVolume(snapshot.view3dRequest.key);
    }
    draw();
    // Checked once when the volume is: the slices' scan goes on changing the
    // store, which would keep putting it off, but not the picture. A turn of the
    // view schedules it again (see onRendered).
    const volumeChecked = isVolumeChecked(snapshot);
    if (volumeChecked && !wasVolumeChecked) scheduleViewCheck();
    wasVolumeChecked = volumeChecked;
  }

  // While an exam changes, the viewport can be between volumes when the store
  // emits. The marks are redrawn once it's ready, so that's no reason to break the
  // store's other listeners.
  const safely = (update) => () => {
    try {
      update();
    } catch (error) {
      console.warn(
        "[phi3dMarks] couldn't update the marks",
        describeError(error),
      );
    }
  };
  const onRendered = safely(() => {
    draw();
    scheduleViewCheck();
  });
  const onStore = safely(onStoreChange);
  element.addEventListener(Enums.Events.IMAGE_RENDERED, onRendered);
  const unsubscribe = subscribe(onStore);
  onStore();

  return () => {
    detached = true;
    unsubscribe();
    clearTimeout(flashTimer);
    clearTimeout(settleTimer);
    element.removeEventListener(Enums.Events.IMAGE_RENDERED, onRendered);
    safely(() => setMarkBoxes(viewport, imageDataOf(), []))();
    layer.remove();
  };
}
