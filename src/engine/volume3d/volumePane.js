/**
 * The native 3D pane: one volume, drawn by Mirabelle's own renderer in place
 * of Cornerstone's 3D viewport.
 *
 * It answers to the names the rest of the app already calls on a Cornerstone
 * viewport (getCamera, setCamera, resetCamera, render, worldToCanvas, ...)
 * and fires the same events on its element. View memory, the fit and reset
 * buttons, the turning and Safe Screenshot work with either renderer for
 * that reason.
 *
 * Every frame is drawn in full, whether the view moves or not: the same
 * size and the same sampling. A view left still is then refined over the
 * next frames into a picture without a single frame's grain. The one
 * exception is asked for (setLeastMovingShare), and it is only ever for a
 * view that moves, until it stops: on a graphics card too slow for it, it is
 * drawn with fewer pixels (movingSize.js), and where a light view is asked
 * for it also takes half the samples, at a size that leaves the card room.
 */
import {
  cameraAxes,
  canvasToWorld,
  changedCamera,
  fittedCamera,
  shiftedCamera,
  worldToCanvas,
} from "../camera/orthoCamera";
import {
  colourTable,
  opacityOfStep,
  opacityTable,
  shadingOf,
  shownRangeTest,
} from "./transferTables";
import { MASK_BOX_COUNT } from "./rayMarchShader";
import { SHAPE_MODES } from "./shapePass";
import {
  BRICK_VOXELS,
  addSliceToBricks,
  boxGrownToHold,
  createBricks,
  markNewLayers,
  markOccupiedBricks,
} from "./volumeBricks";
import {
  createGrid,
  fitTarget,
  indexToWorld,
  textureTransform,
  thinnedGrid,
  toTexturePoint,
  toTextureVector,
} from "../volume/volumeGrid";
import { canReadCopies, pixelsOfCopy } from "./pictureReader";
import { noteFrameTime, takeTurnToTime } from "./frameTimes";
import { movingSizeOf, noteMovingFrame } from "./movingSize";
import { HALF_FLOAT_LIMIT, wholeNumbersToHalfFloats } from "./halfFloats";
import { leaveRenderer, takeRenderer } from "./paneRenderers";
import { NOT_LOADED, NativeRendererError } from "./volumeRenderer";
import { dot, scale, subtract } from "../math/vec3";
import { fitAfterWindowResize } from "../windowResize";

// Cornerstone's names for this kind of viewport and for these events. The
// app's checks and listeners already use them.
export const PANE_TYPE = "volume3d";
const EVENTS = Object.freeze({
  rendered: "CORNERSTONE_IMAGE_RENDERED",
  cameraModified: "CORNERSTONE_CAMERA_MODIFIED",
});

// From the front, head up: how Cornerstone's 3D pane opens too.
const FRONT_VIEW = Object.freeze({
  viewPlaneNormal: [0, -1, 0],
  viewUp: [0, 0, 1],
});
// The side of the patient the light is on: the front, and it stays there as
// the view turns. That is how Cornerstone's 3D pane is lit. vtk.js puts its
// light where the camera is at the first frame and moves it only from its
// own interaction code, which Cornerstone doesn't use. Matching it keeps a
// preset looking the same in either renderer.
const LIGHT_SIDE = FRONT_VIEW.viewPlaneNormal;

// With the view still for this long, the picture starts to be refined. Long
// enough that a view turning by itself is never refined between its turns.
const STILL_BEFORE_REFINING_MS = 150;
// How many frames a still view is refined over, one a screen frame.
const REFINING_FRAMES = 32;
// Measuring a frame's time draws up to this many, for up to this long.
const MEASURING_FRAMES = 15;
const MEASURING_BUDGET_MS = 400;

// An off pane is 1 px across. Drawing it would only cost frames.
const MIN_DRAWN_PANE_PX = 8;
const MAX_CANVAS_SIDE = 4096;
// The most graphics memory one volume may take. Past it voxels are skipped,
// which costs detail, so it is set high: a 512 x 512 CT of 2,000 slices fits.
// A graphics card with less room says so, and the volume is thinned then.
const VOLUME_BUDGET_BYTES = 1024 * 1024 * 1024;
const MAX_STRIDE = 8;
// The shader's loop stops here, so longer rays take longer steps.
const MAX_RAY_STEPS = 4000;
// The most one sample may hide of what is behind it when it stands for
// several, and the most it may stand for (see stretchFor).
const FAINT_SAMPLE_OPACITY = 0.02;
const MAX_STRETCH = 8;
// A light view takes this many of its usual steps at once while it moves:
// half the samples (see lighterFrame).
const LIGHT_STEPS = 2;
// What its size goes by (movingSize.js) is how long the graphics card takes
// over one of its moving frames, found out by waiting for one. That holds
// the page meanwhile, so one is waited for no sooner than this after the
// last, and no sooner than this many times as long as the last one held the
// page: four a second, and a thirtieth of the page's time. But one a second
// at the least, however long they hold it: a view too heavy for the card is
// the one whose size most needs to know, and it needs three of them.
const LIGHT_TIMED_EVERY_MS = 250;
const LIGHT_TIMED_EVERY_FRAMES = 30;
const LIGHT_TIMED_AT_LEAST_EVERY_MS = 1000;
// Only a frame that comes this soon after the one before is waited for:
// one on time where the screen shows 30 frames a second or more (a browser
// saving a laptop's battery shows 30), and no more than one late at 60. A
// later one is the card being behind by frames it has yet to draw, which
// the wait would be for too (a quarter of a second measured, for a frame of
// 40 ms): frames that slow are seen without timing any, and the size
// answers to them first.
const LIGHT_TIMED_WITHIN_MS = 40;
// A ray direction of exactly zero along an axis would divide by zero.
const SMALLEST_RAY_SHARE = 1e-9;
// The largest value a full float texture holds.
const FLOAT_LIMIT = 3.4e38;
const NO_BOX = Object.freeze({ low: [1, 1, 1], high: [0, 0, 0] });
// The mask boxes a pane can show, in the order their glass is laid: the
// selection goes over the previous mask where the two overlap.
export const MASK_BOX_SLOTS = Object.freeze(["previous", "selection"]);
/** How many numbered boxes a pane draws beside those two. */
export const MAX_MARK_BOXES = MASK_BOX_COUNT - MASK_BOX_SLOTS.length;
// How far past the volume's corners the shapes' depths reach.
const SHAPE_DEPTH_MARGIN = 1.05;
const edgesKey = (slot) => `mask-box:${slot}`;
const surfaceKey = (key) => `surface:${key}`;
const BLACK = Object.freeze([0, 0, 0]);

const rangeOf = ({ low, high }) => [low, 1 / (high - low || 1)];
const awayFromZero = (share) =>
  Math.abs(share) < SMALLEST_RAY_SHARE ? SMALLEST_RAY_SHARE : share;

// The fewest voxels to skip so the volume fits the graphics card.
function strideFor(dimensions, bytesPerVoxel, maxSide) {
  for (let stride = 1; stride < MAX_STRIDE; stride += 1) {
    const kept = dimensions.map((count) => Math.ceil(count / stride));
    const bytes = kept[0] * kept[1] * kept[2] * bytesPerVoxel;
    if (Math.max(...kept) <= maxSide && bytes <= VOLUME_BUDGET_BYTES) {
      return stride;
    }
  }
  return MAX_STRIDE;
}

// Two samples a voxel, as Cornerstone takes them, unless that would be more
// samples than the shader's loop allows along the volume's longest line.
function stepFor(grid) {
  const twoPerVoxel = (grid.spacing[0] + grid.spacing[1] + grid.spacing[2]) / 6;
  const diagonal = Math.hypot(
    ...grid.dimensions.map((count, axis) => count * grid.spacing[axis]),
  );
  return Math.max(twoPerVoxel, diagonal / MAX_RAY_STEPS);
}

// How many of its usual steps a ray takes at once: as many as keep what one
// sample hides, of the densest thing the look draws, at or under
// FAINT_SAMPLE_OPACITY. Each sample then stands for that many and covers
// what they would have together, so the picture comes out the same on
// average with a fraction of the samples. What it costs is grain: where a
// ray crosses an edge, a single frame is off by up to half of what one
// sample hides (a grey level or so of 255), which the still view's refined
// picture averages away.
//
// A look that draws anything solid gets 1 and is sampled as it always was.
// Only a see-through one gets more (a SEG's faded body, the Opacity slider
// near its low end), and that is the costly kind: no ray is ever covered, so
// every one of them crosses the whole volume.
function stretchFor(curve, stepMm) {
  const densest = Math.min(
    1,
    Math.max(0, ...curve.map(([, opacity]) => opacity)),
  );
  let stretch = 1;
  while (
    stretch < MAX_STRETCH &&
    opacityOfStep(densest, (stretch + 1) * stepMm) <= FAINT_SAMPLE_OPACITY
  ) {
    stretch += 1;
  }
  return stretch;
}

// Values a half float can't hold, or that aren't numbers, would draw as
// garbage: bring them to the nearest it can, and "not a number" to nothing.
function tidyValues(values, limit) {
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (value >= -limit && value <= limit) continue;
    values[index] = Number.isNaN(value) ? NOT_LOADED : Math.sign(value) * limit;
  }
}

const isSmallInteger = (values) =>
  values instanceof Int16Array ||
  values instanceof Int8Array ||
  values instanceof Uint8Array ||
  values instanceof Uint8ClampedArray;

// What something that covers `alpha` covers when laid `times` over.
const coveringOf = (alpha, times) => 1 - (1 - alpha) ** times;

// A frame as a light view draws it while it moves: with half the samples.
// Each sample stands for two and covers what the two would have together
// (the shader's uStretch), and so does a mask box's glass where it is laid
// over one. The picture comes out the same on average, with more grain: on
// invented volumes its 8 x 8 blocks are half a grey level of 255 from the
// full frame's, where those of a full frame at half the size are 0.7 away,
// and a frame takes the graphics card 15 to 40% less, most where it took
// most. Not a projection: its brightest value may be any sample, and half
// of them would dim whatever is thinner than a voxel, a vessel for one.
function lighterFrame(full) {
  if (full.maximum) return full;
  const stretch = Math.min(MAX_STRETCH, full.stretch * LIGHT_STEPS);
  const times = stretch / full.stretch;
  if (!(times > 1)) return full;
  return {
    ...full,
    stretch,
    maskBoxes: full.maskBoxes.map((box) => ({
      ...box,
      alpha: coveringOf(box.alpha, times),
      coreAlpha: coveringOf(box.coreAlpha, times),
    })),
  };
}

// The middle one of a few times, which a single slow frame doesn't move.
function middleOf(times) {
  const sorted = [...times].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * The pane draws into a canvas of its own, put in `element` here and taken
 * out again by dispose. It isn't a new one each time: the canvas and the
 * renderer behind it go from each pane to the next (paneRenderers.js), with
 * the volumes of the exams still in memory.
 *
 * @param {object} options
 * @param {HTMLElement} options.element The pane, which the events fire on.
 *   Its canvas fills it.
 * @param {string} options.id The pane's viewport id.
 * @param {string} [options.canvasClassName] The canvas's CSS class.
 * @param {() => void} [options.onContextRestored] The browser took the
 *   graphics context away and gave it back: send the volume again.
 * @throws {NativeRendererError} when the browser has no WebGL 2.
 */
export function createVolumePane({
  element,
  id,
  canvasClassName = "",
  onContextRestored,
}) {
  const held = takeRenderer({
    onRestored: () => {
      volume = null;
      MASK_BOX_SLOTS.forEach(sendMaskBoxEdges);
      markBoxes.forEach(sendMarkBoxEdges);
      surfaces.forEach((_, key) => sendSurface(key));
      onContextRestored?.();
    },
  });
  const { canvas, renderer } = held;
  canvas.className = canvasClassName;
  element.append(canvas);

  let volume = null;
  let appearance = null;
  let opacities = null;
  let uploadedOpacities = null;
  let occupiedBox = null;
  // Which bricks show something has to be worked out again: for every brick
  // (a new volume, a new look), or for the layers of bricks that got a slice
  // since (volumeBricks.js keeps which).
  let occupancyStale = true;
  let hasNewSlices = false;
  let background = BLACK;
  const maskBoxes = { previous: null, selection: null };
  // The numbered boxes of the Multi mode, each {key, fill, edges, edgeColour}.
  let markBoxes = [];
  const surfaces = new Map();

  let camera = null;
  // The view the last reset fitted, which zoom and pan are measured from.
  let fitted = null;
  let size = { width: 0, height: 0 };

  let frame = 0;
  // Whether the camera has changed since the last frame was drawn: the one
  // about to be drawn is of a view that moves.
  let cameraMoved = false;
  // The size such a frame is drawn at, where it may be drawn with fewer
  // pixels (setLeastMovingShare): null for always in full. Whether it is
  // also drawn with half the samples, as a light view is, when the last such
  // frame was drawn and at what size, and when the next is to be timed. And
  // whether the picture on the canvas now was drawn with less than a frame
  // in full has.
  let movingSize = null;
  let movingLight = false;
  let lightDrawnAt = 0;
  let lightShare = 1;
  let lightTimedNext = 0;
  let isShownSmaller = false;
  // A still view being refined: the wait before it starts, the frame the
  // next step is due on, and how many frames its picture holds so far.
  let refineTimer = null;
  let refineFrame = 0;
  let refinedFrames = 0;
  // What keeps the volume off the screen for now, if anything (holdPicture).
  let pictureHold = null;
  // What is told once the volume's next picture is on the screen.
  let awaitingPicture = [];
  // Who waits for a copy of the frame the PHI check reads, until a frame is
  // drawn it can be taken with (readPictureLater).
  let giveCopy = null;
  let disposed = false;

  const aspect = () => (size.height > 0 ? size.width / size.height : 1);

  function emit(type, detail = {}) {
    element.dispatchEvent(
      new CustomEvent(type, {
        detail: { element, viewportId: id, ...detail },
        cancelable: true,
      }),
    );
  }

  // ————— The volume —————

  function allocate(full, wide, owner, keepTexture) {
    const bytesPerVoxel = wide ? 4 : 2;
    const first = strideFor(
      full.dimensions,
      bytesPerVoxel,
      renderer.maxVolumeSide,
    );
    const keptFor = keepTexture ? owner : null;
    for (let stride = first; ; stride += 1) {
      const grid = thinnedGrid(full, stride);
      const bricks = createBricks(grid.dimensions, owner);
      try {
        renderer.allocateVolume(grid.dimensions, bricks.counts, wide, keptFor);
        return { grid, stride, bricks };
      } catch (error) {
        const canRetry =
          error instanceof NativeRendererError && stride < MAX_STRIDE;
        if (!canRetry) throw error;
        console.warn(
          `[native-3d] no room at 1 voxel in ${stride}: trying coarser`,
        );
      }
    }
  }

  /**
   * Show a new volume, empty until its slices are added. The view goes to
   * the front, fitted to the pane. A volume whose texture was kept from an
   * earlier time it was shown comes back with the slices it had then
   * (needsSlice says which are left to add).
   *
   * @param {object} geometry
   * @param {number[]} geometry.dimensions
   * @param {number[]} geometry.spacing
   * @param {number[]} geometry.origin
   * @param {ArrayLike<number>} geometry.direction
   * @param {boolean} [geometry.wideValues] The values need more than a half
   *   float holds (floats, or integers past 16 bits).
   * @param {string} [geometry.volumeId] The volume it is, for what asks the
   *   pane which one it shows.
   * @param {object} [geometry.owner] What holds the volume's slices in
   *   memory (the engine's volume). What is worked out from the slices is
   *   kept beside it for the next pane that shows the volume (volumeBricks).
   * @param {boolean} [geometry.keepTexture] Keep the volume's texture on the
   *   graphics card after the pane moves on, for when `owner` is shown again.
   *   Only for an owner whose release is announced (see paneRenderers.js):
   *   the texture is freed then.
   * @throws {NativeRendererError} when the graphics card has no room for it.
   */
  function setVolume({
    wideValues = false,
    volumeId,
    owner,
    keepTexture = false,
    ...geometry
  }) {
    if (disposed) return;
    const full = createGrid(geometry);
    const wide = wideValues && renderer.canBlendFloats;
    const { grid, stride, bricks } = allocate(full, wide, owner, keepTexture);
    volume = {
      volumeId,
      grid,
      stride,
      bricks,
      wide,
      full,
      fullColumns: full.dimensions[0],
      fullRows: full.dimensions[1],
      // From the volume's middle to past its corners, in millimetres.
      reach:
        (Math.hypot(
          ...full.dimensions.map((count, axis) => count * full.spacing[axis]),
        ) /
          2) *
        SHAPE_DEPTH_MARGIN,
      transform: textureTransform(grid),
      target: fitTarget(full),
      stepMm: stepFor(grid),
      floats: new Float32Array(grid.dimensions[0] * grid.dimensions[1]),
    };
    opacities = null;
    uploadedOpacities = null;
    occupiedBox = null;
    occupancyStale = true;
    camera = fittedCamera(volume.target, FRONT_VIEW, aspect());
    fitted = camera;
    requestDraw();
  }

  // One slice's voxels in the texture's own layout: floats, thinned to the
  // voxels the texture keeps, in the units the presets are written in.
  function sliceAsFloats(values, slope, intercept) {
    const { floats, stride, fullColumns, wide, grid } = volume;
    const [columns, rows] = grid.dimensions;
    const asStored = stride === 1 && slope === 1 && intercept === 0;
    if (asStored) {
      floats.set(values);
    } else {
      let target = 0;
      for (let row = 0; row < rows; row += 1) {
        const rowStart = row * stride * fullColumns;
        for (let column = 0; column < columns; column += 1) {
          const stored = values[rowStart + column * stride];
          floats[target] = stored * slope + intercept;
          target += 1;
        }
      }
    }
    if (!(asStored && isSmallInteger(values))) {
      tidyValues(floats, wide ? FLOAT_LIMIT : HALF_FLOAT_LIMIT);
    }
    return floats;
  }

  // One slice of whole numbers as the half floats the texture holds, made
  // here (halfFloats.js): sent as floats, the browser makes them, far more
  // slowly. Null for a slice that has to go the long way: thinned or
  // rescaled, not whole numbers, or for a texture of full floats.
  function sliceAsHalfFloats(values, slope, intercept) {
    const isAsStored = volume.stride === 1 && slope === 1 && intercept === 0;
    if (!isAsStored || volume.wide) return null;
    volume.halfFloats ??= new Uint16Array(values.length);
    const made = wholeNumbersToHalfFloats(values, volume.halfFloats);
    return made ? volume.halfFloats : null;
  }

  // Where a slice goes in the texture, or -1 for one the volume as it is held
  // here leaves out (a volume thinned to fit the graphics card).
  function placeOf(slice) {
    if (disposed || !volume || slice % volume.stride !== 0) return -1;
    const place = slice / volume.stride;
    return place < volume.grid.dimensions[2] ? place : -1;
  }

  /**
   * Whether a slice is still to be added. Not one the pane leaves out, and
   * not one it holds from an earlier time the volume was shown: its place in
   * the texture and what was worked out from it were both kept.
   *
   * @param {number} slice Its place in the volume, from 0.
   */
  function needsSlice(slice) {
    const place = placeOf(slice);
    if (place < 0) return false;
    return !(renderer.hasSlice(place) && volume.bricks.slicesIn[place]);
  }

  /**
   * Add one slice of the volume, in any order.
   *
   * @param {number} slice Its place in the volume, from 0.
   * @param {ArrayLike<number>} values Its voxels, row by row.
   * @param {object} [scaling] Turns stored values into the volume's units.
   * @param {number} [scaling.slope]
   * @param {number} [scaling.intercept]
   */
  function addSlice(slice, values, { slope = 1, intercept = 0 } = {}) {
    const place = placeOf(slice);
    if (place < 0) return;
    if (values.length !== volume.fullColumns * volume.fullRows) {
      console.warn(
        `[native-3d] slice ${slice} isn't the volume's size: left out`,
      );
      return;
    }
    const halfFloats = sliceAsHalfFloats(values, slope, intercept);
    // The bricks take the numbers themselves, which a slice sent as half
    // floats still has in `values`.
    const numbers = halfFloats
      ? values
      : sliceAsFloats(values, slope, intercept);
    renderer.uploadSlice(place, halfFloats ?? numbers);
    addSliceToBricks(volume.bricks, volume.grid.dimensions, place, numbers);
    hasNewSlices = true;
    requestDraw();
  }

  // ————— How it looks —————

  /**
   * @param {object} look
   * @param {object} look.preset A Cornerstone 3D preset.
   * @param {number[][]} look.opacityCurve [value, opacity] points: the
   *   preset's own curve, or that curve with a threshold applied.
   * @param {number} [look.opacityScale] Fades the whole curve, 0 to 1.
   * @param {"composite" | "maximum"} [look.blend] "maximum" draws a maximum
   *   intensity projection: each ray shows its brightest value, with that
   *   value's colour and opacity (the curve's own, not per millimetre).
   */
  function setAppearance({
    preset,
    opacityCurve,
    opacityScale = 1,
    blend = "composite",
  }) {
    if (disposed) return;
    const colours = colourTable(preset);
    appearance = {
      presetName: preset.name,
      maximum: blend === "maximum",
      colours,
      shading: shadingOf(preset),
      curve: opacityCurve.map(([value, opacity]) => [
        value,
        opacity * opacityScale,
      ]),
    };
    renderer.setColours(colours.bytes);
    opacities = null;
    uploadedOpacities = null;
    occupancyStale = true;
    requestDraw();
  }

  // ————— Shapes in the volume: mask boxes and a SEG's segments —————

  function sendMaskBoxEdges(slot) {
    const box = maskBoxes[slot];
    if (!box) {
      renderer.removeShape(edgesKey(slot));
      return;
    }
    renderer.setShape(edgesKey(slot), {
      mode: SHAPE_MODES.lines,
      positions: box.edges,
    });
    renderer.styleShape(edgesKey(slot), { colour: box.edgeColour });
  }

  /**
   * Show a mask box, or take it away (null). Its glass is drawn inside the
   * volume and its edges as lines the volume can cover (see lib/maskBox.js).
   *
   * @param {string} slot One of MASK_BOX_SLOTS.
   * @param {object | null} box
   * @param {object} box.fill The glass, as lib/maskBox builds it: corners
   *   and thicknesses as shares of the volume, colour and opacities.
   * @param {Float32Array} box.edges The twelve edges' ends, as patient
   *   positions.
   * @param {number[]} box.edgeColour Red, green and blue, each 0 to 1.
   */
  function setMaskBox(slot, box) {
    if (disposed) return;
    maskBoxes[slot] = box;
    sendMaskBoxEdges(slot);
    requestDraw();
  }

  function sendMarkBoxEdges(box) {
    renderer.setShape(edgesKey(box.key), {
      mode: SHAPE_MODES.lines,
      positions: box.edges,
    });
    renderer.styleShape(edgesKey(box.key), { colour: box.edgeColour });
  }

  /**
   * Show the numbered mask boxes, in place of those shown before. Each is
   * drawn as setMaskBox draws its own, and their glass is laid over the
   * previous mask's and under the selection's.
   *
   * @param {object[]} boxes Each as setMaskBox takes one, with a `key` of
   *   its own. No more than MAX_MARK_BOXES are drawn.
   */
  function setMarkBoxes(boxes) {
    if (disposed) return;
    const shown = boxes.slice(0, MAX_MARK_BOXES);
    const kept = new Set(shown.map(({ key }) => key));
    markBoxes
      .filter(({ key }) => !kept.has(key))
      .forEach(({ key }) => renderer.removeShape(edgesKey(key)));
    markBoxes = shown;
    markBoxes.forEach(sendMarkBoxEdges);
    requestDraw();
  }

  // Every box on show, in the order their glass is laid.
  function shownMaskBoxes() {
    return [maskBoxes.previous, ...markBoxes, maskBoxes.selection].filter(
      (box) => box?.fill,
    );
  }

  function sendSurface(key) {
    const { points, normals, triangles, colour, visible, shading } =
      surfaces.get(key);
    renderer.setShape(surfaceKey(key), {
      mode: SHAPE_MODES.surface,
      positions: points,
      normals,
      triangles,
    });
    renderer.styleShape(surfaceKey(key), { colour, visible, shading });
  }

  /**
   * Add a solid shape inside the volume (a SEG's segment), or replace the one
   * with this key.
   *
   * @param {string} key
   * @param {object} surface
   * @param {Float32Array} surface.points Patient positions of its corners.
   * @param {Float32Array} surface.normals Its direction at each corner.
   * @param {Uint32Array} surface.triangles Three corner numbers each.
   * @param {number[]} surface.colour Red, green and blue, each 0 to 1.
   * @param {boolean} [surface.visible]
   * @param {object} surface.shading Ambient, diffuse, specular and
   *   specularPower.
   */
  function setSurface(key, surface) {
    if (disposed) return;
    surfaces.set(key, { visible: true, ...surface });
    sendSurface(key);
    requestDraw();
  }

  /** Change a surface's colour or whether it shows. */
  function styleSurface(key, { colour, visible }) {
    const surface = surfaces.get(key);
    if (disposed || !surface) return;
    if (colour) surface.colour = colour;
    if (visible !== undefined) surface.visible = visible;
    renderer.styleShape(surfaceKey(key), { colour, visible });
    requestDraw();
  }

  function removeSurface(key) {
    if (disposed || !surfaces.delete(key)) return;
    renderer.removeShape(surfaceKey(key));
    requestDraw();
  }

  /** The colour behind the volume: [red, green, blue], each 0 to 1. */
  function setBackground(colour) {
    background = [...colour];
    requestDraw();
  }

  // What one sample covers, for the curve as it is now and the ray's step.
  // A projection lays one value per ray, so its curve is taken as it is
  // (one unit of the curve's millimetres).
  function currentOpacities() {
    const stepMm = appearance.maximum ? 1 : volume.stepMm;
    opacities ??= opacityTable(appearance.curve, stepMm);
    return opacities;
  }

  // How many samples one stands for now. A mask box's glass is laid over
  // each sample inside it, so with one on show every sample is taken. A
  // projection takes every sample too: the brightest may be any of them.
  function currentStretch() {
    if (appearance.maximum) return 1;
    return shownMaskBoxes().length > 0
      ? 1
      : stretchFor(appearance.curve, volume.stepMm);
  }

  // Every brick, and the whole of what the graphics card holds of them.
  function refreshAllBricks(showsBetween) {
    const { bricks } = volume;
    occupiedBox = markOccupiedBricks(bricks, showsBetween);
    renderer.setOccupied(bricks.occupied);
  }

  // Only the layers of bricks that got a slice, which is all an arriving
  // slice changes: a big exam has half a million bricks, and a thousand
  // slices to arrive.
  function refreshNewLayers(showsBetween) {
    const { bricks } = volume;
    const marked = markNewLayers(bricks, showsBetween, occupiedBox);
    occupiedBox = marked.box;
    marked.runs.forEach(([first, last]) =>
      renderer.setOccupiedLayers(bricks.occupied, first, last),
    );
  }

  function refreshOccupancy() {
    const showsBetween = shownRangeTest(currentOpacities());
    if (occupancyStale) refreshAllBricks(showsBetween);
    else refreshNewLayers(showsBetween);
    occupancyStale = false;
    hasNewSlices = false;
  }

  // The bricks worth marching through: those that show something of the
  // volume, and those the mask boxes are in.
  function marchedBricks() {
    const { bricks, grid } = volume;
    return shownMaskBoxes().reduce((box, { fill }) => {
      const { boxMin, boxMax } = fill;
      return boxGrownToHold(box, bricks, grid.dimensions, boxMin, boxMax);
    }, occupiedBox);
  }

  // The part of the texture that is, never past the outermost voxels' centres.
  function marchedBox() {
    const marched = marchedBricks();
    if (!marched) return NO_BOX;
    const low = [];
    const high = [];
    volume.grid.dimensions.forEach((count, axis) => {
      const edge = 0.5 / count;
      const firstBrick = (marched.low[axis] * BRICK_VOXELS) / count;
      const lastBrick = ((marched.high[axis] + 1) * BRICK_VOXELS) / count;
      low.push(Math.max(edge, firstBrick));
      high.push(Math.min(1 - edge, lastBrick));
    });
    return { low, high };
  }

  // A box's glass as the shader takes it. In a volume kept at one voxel in
  // several, the rays' steps are longer and would step over a thin pane, so
  // it thickens to suit.
  function maskBoxFrame({ fill }, stretch) {
    return {
      low: fill.boxMin,
      high: fill.boxMax,
      shell: fill.thickness.map((share) => share * stretch),
      edge: fill.edgeThickness.map((share) => share * stretch),
      colour: fill.color,
      faceShade: fill.faceShade,
      alpha: fill.alpha,
      coreAlpha: fill.coreAlpha,
      edgeBoost: fill.edgeBoost,
    };
  }

  // Where the shapes are drawn: the same picture as the rays', with a depth
  // that is how far along a ray a place lies. `span` is the nearest depth and
  // how far the depths reach, both in millimetres from the focal point.
  function shapeViewOf({ right, up, normal }) {
    const focal = camera.focalPoint;
    const halfHeight = camera.parallelScale;
    const middle = -dot(subtract(volume.target.center, focal), normal);
    const nearest = middle - volume.reach;
    const deep = 2 * volume.reach;
    const across = (direction, half) => [
      ...scale(direction, 1 / half),
      -dot(focal, direction) / half,
    ];
    const depth = [
      ...scale(normal, -2 / deep),
      (2 * (dot(focal, normal) - nearest)) / deep - 1,
    ];
    return {
      view: {
        toPicture: [
          across(right, halfHeight * aspect()),
          across(up, halfHeight),
          depth,
        ],
        viewer: normal,
      },
      span: [nearest, deep],
    };
  }

  function frameOf() {
    const { grid, transform } = volume;
    const axes = cameraAxes(camera);
    const { right, up, normal } = axes;
    const halfHeight = camera.parallelScale;
    const box = marchedBox();
    const shapes = shapeViewOf(axes);
    return {
      shapeView: shapes.view,
      shapeSpan: shapes.span,
      maskBoxes: shownMaskBoxes().map((box) =>
        maskBoxFrame(box, volume.stride),
      ),
      rayStart: toTexturePoint(transform, camera.focalPoint),
      rayRight: toTextureVector(transform, scale(right, halfHeight * aspect())),
      rayUp: toTextureVector(transform, scale(up, halfHeight)),
      rayPerMm: toTextureVector(transform, scale(normal, -1)).map(awayFromZero),
      boxLow: box.low,
      boxHigh: box.high,
      stepMm: volume.stepMm,
      stretch: currentStretch(),
      brick: grid.dimensions.map((count) => BRICK_VOXELS / count),
      voxel: grid.dimensions.map((count) => 1 / count),
      voxelMm: grid.spacing,
      colourRange: rangeOf(appearance.colours),
      opacityRange: rangeOf(currentOpacities()),
      light: grid.axes.map((axis) => dot(axis, LIGHT_SIDE)),
      viewer: grid.axes.map((axis) => dot(axis, normal)),
      shading: appearance.shading,
      maximum: appearance.maximum,
      background,
    };
  }

  // ————— Drawing —————

  const isShown = () =>
    size.width >= MIN_DRAWN_PANE_PX && size.height >= MIN_DRAWN_PANE_PX;

  // What to draw now, with the bricks and the opacity table brought up to
  // date for it. Null while there is no volume, or no look for it yet, and
  // once the pane is done: its renderer is another pane's by then.
  function currentFrame() {
    if (disposed || !volume || !appearance) return null;
    if (occupancyStale || hasNewSlices) refreshOccupancy();
    const table = currentOpacities();
    if (uploadedOpacities !== table) {
      renderer.setOpacities(table.values);
      uploadedOpacities = table;
    }
    return frameOf();
  }

  // The view as the PHI check of the 3D picture reads it (see readPicture).
  function checkedFrame() {
    const now = currentFrame();
    return now && { ...now, stretch: 1, background: BLACK };
  }

  const isCheckedFrame = ({ stretch, background: [red, green, blue] }) =>
    stretch === 1 && red + green + blue === 0;

  // Copies the frame the PHI check reads, drawn over what the canvas shows.
  function copyCheckedFrame() {
    const give = giveCopy;
    giveCopy = null;
    give({ copy: renderer.drawCopy(checkedFrame()), camera: getCamera() });
  }

  // A moving view is copied as its next frame is drawn (drawFrame). One at
  // rest draws no more frames, so a frame is drawn for the copy here, and
  // what the canvas showed is put back over it straight away.
  function copyStillView() {
    if (!giveCopy) return;
    if (!disposed && (frame || refineTimer)) {
      requestAnimationFrame(copyStillView);
      return;
    }
    const now = disposed || pictureHold || !isShown() ? null : currentFrame();
    if (!now) {
      // Nothing to copy now. What changes that draws, and is checked then.
      giveCopy(null);
      giveCopy = null;
      return;
    }
    copyCheckedFrame();
    if (refinedFrames > 0) renderer.showRefined();
    else renderer.draw(now);
  }

  // The picture readPicture gives, with the camera it is seen from.
  const readPictureNow = () =>
    disposed
      ? null
      : { ...renderer.readPicture(checkedFrame()), camera: getCamera() };

  function drawFrame() {
    cancelAnimationFrame(frame);
    frame = 0;
    if (disposed || !isShown()) return;
    // Nothing new to take in for this frame: no slice, no change of look.
    const isSettled = !occupancyStale && !hasNewSlices;
    const isMoving = cameraMoved;
    cameraMoved = false;
    // A volume kept off the screen is the pane's background for now.
    const now = pictureHold ? null : currentFrame();
    isShownSmaller = false;
    // The share of the canvas's sides this frame is drawn with.
    let drawnShare = 1;
    if (now) {
      const isCopied = Boolean(giveCopy);
      if (isCopied) copyCheckedFrame();
      // With the same frame copied, this one is on the canvas already, in
      // full.
      if (!isCopied || !isCheckedFrame(now)) {
        const sizeNow = isMoving ? movingSize : null;
        const sideShare = sizeNow ? sizeNow.share() : 1;
        const isLight = Boolean(sizeNow) && movingLight;
        const drawn = isLight ? lighterFrame(now) : now;
        if (isLight) drawLight(drawn, sizeNow, sideShare, isSettled);
        else if (isSettled && sideShare === 1) drawTimedNowAndThen(now);
        else renderer.draw(now, sideShare);
        isShownSmaller = sideShare < 1 || drawn !== now;
        drawnShare = sideShare;
        // How the screen's frames come from here says whether that size is
        // one the graphics card keeps up with.
        if (sizeNow) noteMovingFrame(sizeNow, isSettled);
      }
      tellWhenDrawn();
    } else {
      renderer.clear(background);
    }
    // If nothing changes from here, this view is refined.
    stopRefining();
    refineTimer = setTimeout(refineStep, STILL_BEFORE_REFINING_MS);
    // The size is for the frame rate label, which says when it is under 1.
    emit(EVENTS.rendered, { sideShare: drawnShare });
  }

  // Draws the frame in full, and now and then times it for the speed
  // readout (frameTimes.js). Never one that takes in something new: an
  // exam's first picture, and the frames its slices arrive in, aren't what
  // a frame takes. Nor one drawn with fewer pixels.
  function drawTimedNowAndThen(now) {
    if (takeTurnToTime()) renderer.drawTimed(now, noteFrameTime);
    else renderer.draw(now);
  }

  // A light view's moving frame. A few a second are timed, and the size told
  // what they took: that is how a card that keeps up is relieved too
  // (movingSize.js). Timed by waiting for the frame and not by the graphics
  // card's clock (drawTimed), which reads several times too long now and
  // then, may read next to nothing in a virtual computer, and is missing in
  // some browsers. Never a frame that takes in something new, which isn't
  // what a frame takes.
  function drawLight(light, sizeNow, sideShare, isSettled) {
    const at = performance.now();
    const cameSoon = at - lightDrawnAt < LIGHT_TIMED_WITHIN_MS;
    lightDrawnAt = at;
    // A new size is given a moment to show whether its frames come slowly.
    if (sideShare !== lightShare) {
      lightShare = sideShare;
      lightTimedNext = Math.max(lightTimedNext, at + LIGHT_TIMED_EVERY_MS);
    }
    if (!isSettled || !cameSoon || at < lightTimedNext) {
      renderer.draw(light, sideShare);
      return;
    }
    const costMs = renderer.drawWaited(light, sideShare);
    if (costMs === null) return;
    const heldMs = performance.now() - at;
    const wait = Math.max(
      LIGHT_TIMED_EVERY_MS,
      heldMs * LIGHT_TIMED_EVERY_FRAMES,
    );
    lightTimedNext = at + Math.min(wait, LIGHT_TIMED_AT_LEAST_EVERY_MS);
    sizeNow.noteFrameCost(costMs, sideShare, performance.now());
  }

  // The frame just sent is the picture some were waiting for: they hear of
  // it once the graphics card has drawn it.
  function tellWhenDrawn() {
    if (awaitingPicture.length === 0) return;
    const waiting = awaitingPicture;
    awaitingPicture = [];
    renderer.whenFinished(() => waiting.forEach((tell) => tell()));
  }

  function stopRefining() {
    clearTimeout(refineTimer);
    cancelAnimationFrame(refineFrame);
    refineTimer = null;
    refineFrame = 0;
    refinedFrames = 0;
  }

  // A still view where there is nothing to refine it with. One that stopped
  // on a frame drawn with fewer pixels or samples is drawn once more, in
  // full.
  function drawStillInFull(now) {
    if (isShownSmaller) renderer.draw(now);
    isShownSmaller = false;
  }

  // One more frame into the still view's refined picture, and the next one
  // on the next screen frame, until it holds them all. The view is the same
  // throughout, so nothing is told of it: the picture only gets cleaner.
  function refineStep() {
    refineTimer = null;
    refineFrame = 0;
    if (disposed || pictureHold || !isShown()) return;
    const now = currentFrame();
    if (!now) return;
    if (!renderer.canRefine()) {
      drawStillInFull(now);
      return;
    }
    // Its first frame is a plain one in full, whatever the last one was.
    renderer.refine(now, refinedFrames);
    isShownSmaller = false;
    refinedFrames += 1;
    if (refinedFrames < REFINING_FRAMES) {
      refineFrame = requestAnimationFrame(refineStep);
    }
  }

  // Something changed: draw it on the next frame. A picture being refined is
  // of the view as it was, so that stops at once.
  function requestDraw() {
    if (disposed) return;
    stopRefining();
    if (!frame) frame = requestAnimationFrame(drawFrame);
  }

  /**
   * Keep the volume off the screen until the returned function is called:
   * the pane shows its background meanwhile. It is for while slices that are
   * already in memory are handed over (volumeFeed), so the picture appears
   * once and whole instead of being seen to build up, and the graphics card
   * isn't drawing a volume that is half there. What reads the view out of
   * sight (readPicture) still gets the volume as it is.
   *
   * @returns {() => void} Shows the volume. Safe to call more than once.
   */
  function holdPicture() {
    const hold = {};
    pictureHold = hold;
    return () => {
      // A later hold is not this one's to end.
      if (pictureHold !== hold) return;
      pictureHold = null;
      requestDraw();
    };
  }

  // ————— The camera —————

  const fitScale = () =>
    fittedCamera(volume.target, fitted, aspect()).parallelScale;

  function getCamera() {
    if (!camera) return null;
    return {
      position: [...camera.position],
      focalPoint: [...camera.focalPoint],
      viewUp: [...camera.viewUp],
      viewPlaneNormal: [...camera.viewPlaneNormal],
      parallelScale: camera.parallelScale,
      parallelProjection: true,
      rotation: 0,
      flipHorizontal: false,
      flipVertical: false,
    };
  }

  function replaceCamera(next) {
    const previousCamera = getCamera();
    camera = next;
    cameraMoved = true;
    emit(EVENTS.cameraModified, { previousCamera, camera: getCamera() });
    requestDraw();
  }

  /** Replace some of the camera's parts (see changedCamera). */
  function setCamera(changes) {
    if (!camera) return;
    replaceCamera(changedCamera(camera, changes));
  }

  /**
   * Fit the whole volume to the pane from the direction it is seen from now.
   * Zoom and pan are measured from this view afterwards.
   */
  function resetCamera({ resetPan = true, resetZoom = true } = {}) {
    if (!volume) return false;
    const fit = fittedCamera(volume.target, camera, aspect());
    fitted = fit;
    const kept = shiftedCamera(fit, [
      camera.focalPoint[0] - fit.focalPoint[0],
      camera.focalPoint[1] - fit.focalPoint[1],
      camera.focalPoint[2] - fit.focalPoint[2],
    ]);
    replaceCamera({
      ...(resetPan ? fit : kept),
      parallelScale: resetZoom ? fit.parallelScale : camera.parallelScale,
    });
    return true;
  }

  const getZoom = () => (volume ? fitScale() / camera.parallelScale : 1);

  function setZoom(zoom) {
    if (!volume || !(zoom > 0)) return;
    const parallelScale = fitScale() / zoom;
    if (parallelScale === camera.parallelScale) return;
    replaceCamera({ ...camera, parallelScale });
  }

  /** How far the fitted view's centre is from the pane's, in CSS pixels. */
  function getPan() {
    if (!volume) return [0, 0];
    const [x, y] = worldToCanvas(camera, size, fitted.focalPoint);
    return [x - size.width / 2, y - size.height / 2];
  }

  function setPan([x, y]) {
    if (!volume) return;
    const [nowX, nowY] = getPan();
    const { right, up } = cameraAxes(camera);
    const perPixel = (2 * camera.parallelScale) / size.height;
    const offset = [0, 1, 2].map(
      (axis) => (-(x - nowX) * right[axis] + (y - nowY) * up[axis]) * perPixel,
    );
    replaceCamera(shiftedCamera(camera, offset));
  }

  /** Zoom and pan relative to the fitted view, as Cornerstone reports them. */
  function getViewPresentation() {
    const zoom = getZoom();
    return { zoom, pan: getPan().map((distance) => distance / zoom) };
  }

  function setViewPresentation(presentation) {
    if (!presentation) return;
    const { zoom = getZoom(), pan } = presentation;
    setZoom(zoom);
    if (pan) setPan(pan.map((distance) => distance * zoom));
  }

  // ————— The pane's size —————

  // Each pane keeps its zoom relative to its own fit, as the Cornerstone
  // panes do: a pane made larger shows the volume larger.
  function fitToElement() {
    const width = element.clientWidth;
    const height = element.clientHeight;
    const ratio = window.devicePixelRatio || 1;
    const pixelsAcross = Math.min(MAX_CANVAS_SIDE, Math.round(width * ratio));
    const pixelsDown = Math.min(MAX_CANVAS_SIDE, Math.round(height * ratio));
    const sameSize = width === size.width && height === size.height;
    const samePixels =
      canvas.width === Math.max(1, pixelsAcross) &&
      canvas.height === Math.max(1, pixelsDown);
    if (sameSize && samePixels) return;

    // Measured against the old size's fit, then put back against the new.
    const zoom = volume ? getZoom() : null;
    size = { width, height };
    canvas.width = Math.max(1, pixelsAcross);
    canvas.height = Math.max(1, pixelsDown);
    if (zoom) camera = { ...camera, parallelScale: fitScale() / zoom };
    // Sizing a canvas clears it, so draw before the browser paints: a frame
    // later would show as a flash of black while a pane is dragged wider.
    requestDraw();
    drawFrame();
  }

  const sizeObserver = new ResizeObserver(fitToElement);
  sizeObserver.observe(element);
  // A change of screen or of browser zoom changes the pixels per CSS pixel.
  const stopFittingOnWindowResize = fitAfterWindowResize(fitToElement);
  fitToElement();

  return {
    id,
    type: PANE_TYPE,
    element,
    canvas,

    setVolume,
    needsSlice,
    addSlice,
    holdPicture,
    setAppearance,
    setBackground,
    hasVolume: () => Boolean(volume),
    isDisposed: () => disposed,
    /** The volume's voxel counts, or null before it has one. */
    getVolumeDimensions: () => (volume ? [...volume.full.dimensions] : null),
    /** The volume it shows, as a Cornerstone 3D viewport lists its own. */
    getAllVolumeIds: () => (volume?.volumeId ? [volume.volumeId] : []),
    /**
     * The name of the look it draws with, where a Cornerstone 3D viewport
     * keeps its own (getProperties().preset).
     */
    getProperties: () => ({ preset: appearance?.presetName }),
    /**
     * The volume's place in the patient, under the two names the PHI marks
     * call on a Cornerstone viewport's image data.
     */
    getImageData() {
      if (!volume) return undefined;
      return {
        imageData: {
          indexToWorld: (index) => indexToWorld(volume.full, index),
          getDimensions: () => [...volume.full.dimensions],
        },
      };
    },

    setMaskBox,
    setMarkBoxes,
    setSurface,
    styleSurface,
    removeSurface,

    getCamera,
    setCamera,
    resetCamera,
    getZoom,
    setZoom,
    getPan,
    setPan,
    getViewPresentation,
    setViewPresentation,
    worldToCanvas: (world) => worldToCanvas(camera, size, world),
    canvasToWorld: (point) => canvasToWorld(camera, size, point),

    /**
     * How small a view that moves (its camera changed for the frame) may be
     * drawn, where the graphics card doesn't keep up with it in full
     * (movingSize.js): the least share of the canvas along each side, a
     * half or a third. It is in full again once it stops. With 1, which a
     * pane starts with, it is never drawn smaller. The viewer's 3D pane and
     * the Explorer's preview ask, by Settings > 3D > Fastest possible
     * renderer, and 3D view while it moves with that off.
     *
     * @param {number} leastShare
     * @param {string} kind What the pane is for. Panes of one kind share the
     *   size they have found: the next one starts at it.
     * @param {object} [options]
     * @param {boolean} [options.light] A light view: while it moves it also
     *   takes half the samples (lighterFrame), and its size leaves the
     *   graphics card room instead of being the largest the card can just
     *   keep up with, on a card that keeps up too. Settings > 3D > Fastest
     *   possible renderer.
     */
    setLeastMovingShare(leastShare, kind, { light = false } = {}) {
      movingSize = leastShare < 1 ? movingSizeOf(kind) : null;
      movingSize?.setLeast(leastShare);
      movingSize?.setLight(light);
      movingLight = Boolean(movingSize) && light;
    },
    /**
     * Whether the picture on the canvas was drawn with less than a frame in
     * full has: fewer pixels, or a light view's fewer samples.
     */
    isShownSmaller: () => isShownSmaller,

    /** Draw on the next frame. Many calls in one frame draw once. */
    render: requestDraw,
    /**
     * Draw right now, in place of the next frame's draw. For what moves the
     * view from an animation frame of its own: render() would show it a
     * screen frame later.
     */
    drawNow: drawFrame,
    /** Whether the picture on screen is the still view's refined one. */
    isRefined: () => refinedFrames >= REFINING_FRAMES,
    /** Draw right now, and wait for the graphics card to finish. */
    renderNow() {
      if (disposed) return;
      drawFrame();
      renderer.finish();
    },
    /**
     * Call `tell` once the volume's next picture is on the screen: drawn,
     * and finished by the graphics card. Not for a frame of the background
     * alone (no look yet, or the picture held).
     *
     * @param {() => void} tell
     */
    whenPictureDrawn(tell) {
      awaitingPicture.push(tell);
    },
    /**
     * How long the graphics card takes over one frame of the view as it is:
     * the same frame drawn several times over, each waited for. The page
     * stands still meanwhile, so it stops at MEASURING_FRAMES or
     * MEASURING_BUDGET_MS, whichever comes first.
     *
     * @returns {{ frameMs: number, frames: number } | null} The middle one of
     *   the frames' times, or null with nothing to draw.
     */
    measureFrame() {
      const now = !pictureHold && isShown() ? currentFrame() : null;
      if (!now) return null;
      // What was sent before isn't this frame's work.
      renderer.finish();
      const times = [];
      const start = performance.now();
      while (
        times.length < MEASURING_FRAMES &&
        performance.now() - start < MEASURING_BUDGET_MS
      ) {
        const frameStart = performance.now();
        renderer.draw(now);
        renderer.finish();
        times.push(performance.now() - frameStart);
      }
      // The refined picture was drawn over: it builds up again.
      requestDraw();
      const frameMs = middleOf(times);
      // The readout's newest frame time is this one.
      noteFrameTime(frameMs);
      return { frameMs, frames: times.length };
    },
    /**
     * Refine the still view's picture right now, all its frames at once,
     * and wait for the graphics card to finish.
     */
    refineNow() {
      stopRefining();
      const now = isShown() ? currentFrame() : null;
      if (!now) return;
      if (!renderer.canRefine()) {
        drawStillInFull(now);
        return;
      }
      while (refinedFrames < REFINING_FRAMES) {
        renderer.refine(now, refinedFrames);
        refinedFrames += 1;
      }
      isShownSmaller = false;
      renderer.finish();
    },
    /**
     * The view as one plain frame, read back as rows of pixels from the top:
     * what the PHI check of the 3D picture looks at. It is drawn out of
     * sight, so the refined picture on screen stays, and with every sample
     * taken whatever the look, so the check goes on reading the kind of
     * picture it always has. It is drawn on black whatever background the
     * pane shows ("3D viewport background"): the check is tuned on black, and
     * text on a light background could slip past it.
     *
     * @returns {{ data: Uint8ClampedArray, width: number, height: number }}
     */
    readPicture: () => renderer.readPicture(checkedFrame()),
    /**
     * What readPicture gives, without the wait for the graphics card that
     * reading it here takes: in a view that is moving, that wait shows as a
     * stumble. The next frame drawn is copied instead, which costs next to
     * nothing, and the copy read on a thread of its own (pictureReader.js).
     * Where that can't be done, it is read here as readPicture does.
     *
     * @returns {Promise<{ data: Uint8ClampedArray, width: number, height: number, camera: object } | null>}
     *   With the camera it was drawn from. null while there is nothing to
     *   draw, or the volume is kept off the screen (holdPicture).
     */
    async readPictureLater() {
      // One copy at a time: a second ask is read here.
      if (!canReadCopies() || giveCopy) return readPictureNow();
      const taken = await new Promise((resolve) => {
        giveCopy = resolve;
        requestAnimationFrame(copyStillView);
      });
      if (!taken) return null;
      const picture = taken.copy && (await pixelsOfCopy(taken.copy));
      return picture ? { ...picture, camera: taken.camera } : readPictureNow();
    },

    /**
     * The pane is done. Its canvas leaves the page, and goes with its
     * renderer to the next pane. Whatever is still called on this one after
     * that does nothing: a call that came late (a shape from its worker, a
     * check of the picture) must not land on the next exam's pane.
     */
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(frame);
      stopRefining();
      sizeObserver.disconnect();
      stopFittingOnWindowResize();
      canvas.remove();
      leaveRenderer(held);
    },
  };
}
