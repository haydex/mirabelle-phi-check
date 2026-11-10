/**
 * Marks flagged places on a 2D viewport: brackets around burned-in text and the
 * zone a face could be in, and ticks on the slice scrollbar for where to go.
 *
 * Plain DOM over the canvas, like the mask box overlays, and repositioned from
 * the same IMAGE_RENDERED signal, so the marks follow zoom, pan and scrolling.
 * Only the marks' labels take the mouse, so the imaging tools work through the
 * rest. The brackets leave the middle of the box empty, so the curator can read
 * what's being flagged.
 */

import { Enums, utilities } from "@cornerstonejs/core";

import {
  disposeMaskBoxControls,
  syncMaskBoxControls,
} from "@/features/auto-mask/maskBoxControls";
import { describeError } from "@/lib/describeError";
import { placeBoxFrame } from "@/lib/viewportFrame";

import { DECISION } from "./phiDecisions";
import {
  blackoutBox,
  dot,
  labelFor,
  pixelCoords,
  shownFindings,
  volumeCoordsOf,
} from "./phiMarkGeometry";
import {
  getPhiSnapshot,
  selectFinding,
  selectFindingInPlace,
  subscribe,
} from "./phiStore";

import "./phiMarks.css";

const LAYER_CLASS = "phi-marks";
const TICKS_CLASS = "phi-scrollbar-ticks";
// A label needs this much room above its box, or it goes inside instead.
const LABEL_HEIGHT_PX = 22;
// A slice's normal this close to the volume's slice axis means the pane shows
// the slices as they were acquired.
const SLICE_PLANE_ALIGNMENT = 0.9;
// How much of the image's width and height each side's band takes.
const EDGE_BAND_SHARE = 0.1;

const isStackViewport = (viewport) =>
  viewport.type === Enums.ViewportType.STACK;

// A slab (features/tomo-view) can show what's on any slice blended into it, so
// it carries the flags of all of them.
function slicesOnScreen(viewport, snapshot) {
  const imageIds = viewport.getCornerstoneImage()?.slabImageIds ?? [
    viewport.getCurrentImageId(),
  ];
  return imageIds
    .map((imageId) => snapshot.sliceOfImage.get(imageId))
    .filter((slice) => slice !== undefined);
}

// While blacking out, a mark for each of a slice's boxes, beyond the flags'. Flags
// keep one box per slice, and don't include all the detector's finds.
function allBoxMarks(snapshot, slice, depth) {
  const boxes = snapshot.allBoxes?.get(slice) ?? [];
  return boxes.map((box, index) => ({
    finding: { id: `box:${slice}:${index}`, severity: "possible" },
    coords: pixelCoords(blackoutBox(box), depth),
    gate: false,
  }));
}

// While blacking out, a band round the image, whatever the detector found: it's
// where labels usually are, and the detector misses plenty of text.
function edgeBandMarks(viewport, snapshot, depth) {
  const [width, height] = viewport.getImageData()?.dimensions ?? [];
  if (!snapshot.blackingOut || !width || !height) return [];
  const bandWidth = Math.ceil(width * EDGE_BAND_SHARE);
  const bandHeight = Math.ceil(height * EDGE_BAND_SHARE);
  const bands = [
    { x: 0, y: 0, width, height: bandHeight },
    { x: 0, y: height - bandHeight, width, height: bandHeight },
    { x: 0, y: 0, width: bandWidth, height },
    { x: width - bandWidth, y: 0, width: bandWidth, height },
  ];
  return bands.map((box, index) => ({
    finding: { id: `edge:${index}`, severity: "possible", isEdgeBand: true },
    coords: pixelCoords(box, depth),
    gate: false,
  }));
}

function marksOnStack(viewport, snapshot) {
  const slices = slicesOnScreen(viewport, snapshot);
  const marks = [
    ...edgeBandMarks(viewport, snapshot, 0),
    ...slices.flatMap((slice) => allBoxMarks(snapshot, slice, 0)),
  ];
  for (const finding of shownFindings(snapshot)) {
    const slice = slices.find((onScreen) => finding.sliceBoxes?.has(onScreen));
    if (slice !== undefined) {
      const box = finding.sliceBoxes.get(slice);
      marks.push({ finding, coords: pixelCoords(box, 0), gate: false });
    }
  }
  return marks;
}

function isSlicePlanePane(viewport, imageData) {
  const direction = imageData.getDirection();
  const sliceAxis = [direction[6], direction[7], direction[8]];
  const { viewPlaneNormal } = viewport.getCamera();
  return Math.abs(dot(viewPlaneNormal, sliceAxis)) > SLICE_PLANE_ALIGNMENT;
}

function marksOnVolumePane(viewport, snapshot) {
  const imageData = viewport.getImageData()?.imageData;
  if (!imageData?.worldToIndex) return [];
  const inSlicePlane = isSlicePlanePane(viewport, imageData);
  const slice = inSlicePlane
    ? Math.round(imageData.worldToIndex(viewport.getCamera().focalPoint)[2])
    : null;
  const marks = inSlicePlane
    ? [
        ...edgeBandMarks(viewport, snapshot, slice),
        ...allBoxMarks(snapshot, slice, slice),
      ]
    : [];
  for (const finding of shownFindings(snapshot)) {
    if (finding.voxelBox) {
      marks.push({ finding, coords: finding.voxelBox, gate: true });
    } else if (inSlicePlane) {
      const box = finding.sliceBoxes.get(slice);
      if (box) {
        marks.push({ finding, coords: pixelCoords(box, slice), gate: false });
      }
    } else {
      // Across the slices, a label that stays put shows as a band through them.
      marks.push({ finding, coords: volumeCoordsOf(finding), gate: true });
    }
  }
  return marks;
}

// A MIP shows every slice at once, so while blacking out, everything flagged goes
// on it wherever it falls, whichever slice the pane says it's on.
function marksOnProjectionPane(snapshot) {
  return shownFindings(snapshot).map((finding) => ({
    finding,
    coords: volumeCoordsOf(finding),
    gate: false,
  }));
}

function createMark(findingId) {
  const mark = document.createElement("div");
  const label = document.createElement("button");
  const entry = { mark, label };
  label.type = "button";
  label.className = "phi-mark-label";
  label.addEventListener("mousedown", (event) => event.stopPropagation());
  // A mask box can be dragged by its body, and a label isn't part of that.
  label.addEventListener("pointerdown", (event) => event.stopPropagation());
  label.addEventListener("click", (event) => {
    event.stopPropagation();
    // A mask box is chosen to adjust it where it is, so the view stays put.
    if (entry.maskControls) selectFindingInPlace(findingId);
    else selectFinding(findingId);
  });
  mark.appendChild(label);
  return entry;
}

function styleMark(entry, finding, selected) {
  const { mark, label } = entry;
  const classes = ["phi-mark", `phi-tone-${finding.severity}`];
  if (finding.decision === DECISION.PHI) classes.push("is-confirmed");
  if (finding.isEdgeBand) classes.push("phi-edge-band");
  if (finding.isMaskBox) classes.push("is-mask-box");
  if (selected) classes.push("is-selected");
  if (entry.flashing) classes.push("is-flashing");
  const name = classes.join(" ");
  if (mark.className !== name) mark.className = name;
  const text = labelFor(finding);
  if (label.textContent !== text) label.textContent = text;
}

// A function giving how far through this pane's slices a world point is, 0 to 1.
// The slice range takes a real lookup, so it's read once per drawing.
function paneFractionReader(viewport) {
  const volumeId = viewport.getVolumeId?.();
  if (!volumeId) return null;
  const { sliceRangeInfo } = utilities.getVolumeViewportScrollInfo(
    viewport,
    volumeId,
  );
  const { sliceRange, camera } = sliceRangeInfo;
  const { min, max, current } = sliceRange;
  if (!(max > min)) return null;
  return (world) => {
    const offset = [
      world[0] - camera.focalPoint[0],
      world[1] - camera.focalPoint[1],
      world[2] - camera.focalPoint[2],
    ];
    return (current + dot(offset, camera.viewPlaneNormal) - min) / (max - min);
  };
}

// Contiguous runs in a sorted list of slice indices.
function sliceRuns(sliceIndices) {
  const runs = [];
  for (const slice of sliceIndices) {
    const run = runs[runs.length - 1];
    if (run && run[1] === slice - 1) run[1] = slice;
    else runs.push([slice, slice]);
  }
  return runs;
}

function stackTickRanges(finding, sliceCount) {
  const last = Math.max(sliceCount - 1, 1);
  return sliceRuns(finding.sliceIndices).map(([from, to]) => [
    from / last,
    to / last,
  ]);
}

function boxFractionRange(fractionOf, imageData, coords) {
  const fractions = [];
  for (const i of [coords.i.min, coords.i.max]) {
    for (const j of [coords.j.min, coords.j.max]) {
      for (const k of [coords.k.min, coords.k.max]) {
        fractions.push(
          fractionOf(imageData.indexToWorld([i, j, k], [0, 0, 0])),
        );
      }
    }
  }
  return [Math.min(...fractions), Math.max(...fractions)];
}

function volumeTickRanges(viewport, fractionOf, finding) {
  const imageData = viewport.getImageData()?.imageData;
  if (!imageData?.indexToWorld || !fractionOf) return [];
  if (finding.voxelBox) {
    return [boxFractionRange(fractionOf, imageData, finding.voxelBox)];
  }
  return sliceRuns(finding.sliceIndices).map(([from, to]) =>
    boxFractionRange(fractionOf, imageData, pixelCoords(finding.box, from, to)),
  );
}

function drawTicks(layer, viewport, element, snapshot) {
  const track = element.querySelector(".viewport-slice-scrollbar");
  if (!track) return;
  // First in the track, so the thumb passes over the ticks.
  if (layer.parentElement !== track) track.prepend(layer);
  layer.replaceChildren();
  if (!snapshot.marksVisible) return;
  const thumb = track.querySelector(".viewport-slice-scrollbar-thumb");
  const thumbShare = parseFloat(thumb?.style.height) || 0;
  const travel = 100 - thumbShare;
  const isStack = isStackViewport(viewport);
  const fractionOf = isStack ? null : paneFractionReader(viewport);
  for (const finding of shownFindings(snapshot)) {
    const ranges = isStack
      ? finding.sliceIndices
        ? stackTickRanges(finding, snapshot.total)
        : []
      : volumeTickRanges(viewport, fractionOf, finding);
    for (const [from, to] of ranges) {
      const tick = document.createElement("div");
      tick.className = `phi-scrollbar-tick phi-tone-${finding.severity}`;
      tick.style.top = `${from * travel + thumbShare / 2}%`;
      tick.style.height = `${(to - from) * travel}%`;
      layer.appendChild(tick);
    }
  }
}

function worldCenterOf(viewport, coords) {
  const imageData = viewport.getImageData()?.imageData;
  if (!imageData?.indexToWorld) return null;
  return imageData.indexToWorld(
    [
      (coords.i.min + coords.i.max) / 2,
      (coords.j.min + coords.j.max) / 2,
      (coords.k.min + coords.k.max) / 2,
    ],
    [0, 0, 0],
  );
}

// Moves a pane's slice to pass through `world`, leaving its pan and zoom.
function moveSliceTo(viewport, world) {
  const { focalPoint, position, viewPlaneNormal } = viewport.getCamera();
  const distance = dot(
    [
      world[0] - focalPoint[0],
      world[1] - focalPoint[1],
      world[2] - focalPoint[2],
    ],
    viewPlaneNormal,
  );
  const moved = (point) =>
    point.map((value, axis) => value + distance * viewPlaneNormal[axis]);
  viewport.setCamera({
    focalPoint: moved(focalPoint),
    position: moved(position),
  });
  viewport.render();
}

function nearestSlice(sliceIndices, current) {
  return sliceIndices.reduce((best, slice) =>
    Math.abs(slice - current) < Math.abs(best - current) ? slice : best,
  );
}

function goToFinding(viewport, finding) {
  if (isStackViewport(viewport)) {
    if (!finding.sliceIndices) return;
    const current = viewport.getTargetImageIdIndex();
    const target = nearestSlice(finding.sliceIndices, current);
    if (target !== current) viewport.scroll(target - current);
    return;
  }
  const coords = finding.voxelBox
    ? finding.voxelBox
    : finding.sliceBoxes &&
      pixelCoords(finding.bestBox, finding.bestSlice, finding.bestSlice);
  if (!coords) return;
  const world = worldCenterOf(viewport, coords);
  if (world) moveSliceTo(viewport, world);
}

/**
 * Show PHI marks on a 2D viewport.
 *
 * @param {object} viewport a stack or orthographic viewport
 * @param {HTMLElement} element its element
 * @returns {() => void} removes them
 */
export function attachPhiMarks(viewport, element) {
  const layer = document.createElement("div");
  layer.className = LAYER_CLASS;
  element.appendChild(layer);
  const ticks = document.createElement("div");
  ticks.className = TICKS_CLASS;

  const entries = new Map();
  let seenNonce = getPhiSnapshot().selectionNonce;
  let flashTimer = null;

  function currentMarks(snapshot) {
    if (!snapshot.active || !snapshot.marksVisible) return [];
    if (element.classList.contains("projection")) {
      return snapshot.blackingOut ? marksOnProjectionPane(snapshot) : [];
    }
    return isStackViewport(viewport)
      ? marksOnStack(viewport, snapshot)
      : marksOnVolumePane(viewport, snapshot);
  }

  function draw() {
    const snapshot = getPhiSnapshot();
    const marks = currentMarks(snapshot);
    const seen = new Set();
    for (const { finding, coords, gate } of marks) {
      seen.add(finding.id);
      let entry = entries.get(finding.id);
      if (!entry) {
        entry = createMark(finding.id);
        entries.set(finding.id, entry);
        layer.appendChild(entry.mark);
      }
      const selected = finding.id === snapshot.selectedId;
      styleMark(entry, finding, selected);
      placeBoxFrame(viewport, entry.mark, coords, gate);
      const top = parseFloat(entry.mark.style.top) || 0;
      entry.mark.classList.toggle("label-inside", top < LABEL_HEIGHT_PX);
      if (finding.isMaskBox) {
        syncMaskBoxControls(entry, finding, coords, selected, viewport);
      } else {
        disposeMaskBoxControls(entry);
      }
    }
    entries.forEach((entry, id) => {
      if (seen.has(id)) return;
      disposeMaskBoxControls(entry);
      entry.mark.remove();
      entries.delete(id);
    });
  }

  function flashSelected(id) {
    clearTimeout(flashTimer);
    entries.forEach((entry) => {
      entry.flashing = false;
    });
    const entry = entries.get(id);
    if (entry) {
      entry.flashing = true;
      draw();
    }
    flashTimer = setTimeout(() => {
      entries.forEach((other) => {
        other.flashing = false;
      });
      draw();
    }, 1400);
  }

  function onStoreChange() {
    const snapshot = getPhiSnapshot();
    if (snapshot.selectionNonce !== seenNonce) {
      seenNonce = snapshot.selectionNonce;
      const isSelected = (finding) => finding.id === snapshot.selectedId;
      const selected =
        snapshot.findings.find(isSelected) ??
        snapshot.maskBoxes?.find(isSelected);
      if (selected) goToFinding(viewport, selected);
      draw();
      if (selected) flashSelected(selected.id);
    } else {
      draw();
    }
    drawTicks(ticks, viewport, element, snapshot);
  }

  // While an exam changes, the viewport can be between volumes when the store
  // emits. The marks are redrawn once it's ready, so that's no reason to break the
  // store's other listeners.
  const safely = (update) => () => {
    try {
      update();
    } catch (error) {
      console.warn(
        "[phiViewportMarks] couldn't update the marks",
        describeError(error),
      );
    }
  };
  const onRendered = safely(draw);
  const onStore = safely(onStoreChange);
  element.addEventListener(Enums.Events.IMAGE_RENDERED, onRendered);
  const unsubscribe = subscribe(onStore);
  onStore();

  return () => {
    unsubscribe();
    clearTimeout(flashTimer);
    element.removeEventListener(Enums.Events.IMAGE_RENDERED, onRendered);
    entries.forEach(disposeMaskBoxControls);
    layer.remove();
    ticks.remove();
  };
}
