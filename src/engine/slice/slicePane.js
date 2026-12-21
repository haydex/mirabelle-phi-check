/**
 * A 2D pane of Mirabelle's own engine: one cut of a volume (axial, sagittal
 * or coronal), or the whole volume flattened along that direction.
 *
 * Like the native 3D pane, it answers to the names the app already calls on
 * a Cornerstone viewport (getCamera, scroll, getSliceIndex, setProperties,
 * worldToCanvas, ...) and fires the same events on its element, so the
 * overlays and panels written for Cornerstone's 2D viewports work on it.
 *
 * It reads voxels through the engine's front, so it shows a volume loaded by
 * either engine.
 */
import { EVENTS, cache, eventTarget, metaData } from "..";
import { shiftedCamera } from "../camera/orthoCamera";
import { createPlaneView } from "../camera/planeView";
import { announceOn } from "../events";
import { labelLayersOf, watchLabelLayers } from "../labels/labelLayers";
import { stockSegmentColour } from "../labels/segmentColours";
import { dot, scale } from "../math/vec3";
import { valuesOfImage } from "../volume/imageScaling";
import { createGrid, fitTarget, indexToWorld } from "../volume/volumeGrid";
import { windowAsRange } from "../window";
import { fitAfterWindowResize } from "../windowResize";
import {
  PROJECTIONS,
  addToProjection,
  cutAlong,
  cutInPicture,
  readColourCut,
  readCut,
  readProjection,
  sliceNumberOf,
  voxelAlong,
  voxelOfSliceNumber,
} from "./sliceCut";
import { createSliceRenderer } from "./sliceRenderer";

// Cornerstone's name for this kind of viewport, which the app checks for.
export const SLICE_PANE_TYPE = "orthographic";
// And its numbers for how a pane combines what lies along its line of sight.
const BLEND_MODES = Object.freeze({ slice: 0, highest: 1, lowest: 2 });
const PROJECTION_OF_BLEND = Object.freeze({
  [BLEND_MODES.highest]: PROJECTIONS.highest,
  [BLEND_MODES.lowest]: PROJECTIONS.lowest,
});

// An off pane is 1 px across. Drawing it would only cost frames.
const MIN_DRAWN_PANE_PX = 8;
const MAX_CANVAS_SIDE = 4096;
// Shown until the window's own values are known.
const NO_WINDOW = Object.freeze({ lower: 0, upper: 1 });
const BLACK = Object.freeze([0, 0, 0]);

// The most segments a label layer's colours are kept for: a graphics card
// takes a row of colours only so long. Segments numbered past it share the
// last colour.
const MOST_SEGMENT_COLOURS = 4096;
const OPAQUE = 255;

const firstOf = (numbers) => (Array.isArray(numbers) ? numbers[0] : numbers);
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

// A label layer's colours as the renderer takes them: red, green, blue and
// opacity for each segment number from 0. Nothing (0) and the segments not
// shown have no opacity.
function colourTableOf(layer) {
  const count = Math.min(layer.highestSegment + 1, MOST_SEGMENT_COLOURS);
  const table = new Uint8Array(count * 4);
  for (let segment = 1; segment < count; segment += 1) {
    const colour = layer.colours.get(segment) ?? stockSegmentColour(segment);
    table.set(colour, segment * 4);
    table[segment * 4 + 3] = layer.hidden.has(segment) ? 0 : OPAQUE;
  }
  return table;
}

// The window a volume opens with, as Cornerstone picks it: the middle
// slice's own, else that slice's spread of values once it has arrived.
function openingWindowOf(volume) {
  const middleId = volume.imageIds[Math.floor(volume.imageIds.length / 2)];
  const { windowWidth, windowCenter } =
    metaData.get("voiLutModule", middleId) ?? {};
  const width = Number(firstOf(windowWidth));
  const center = Number(firstOf(windowCenter));
  if (windowWidth && windowCenter && width !== 0) {
    return windowAsRange(width, center);
  }
  const image = cache.getImage(middleId);
  if (!image) return null;
  // Colours open as they are: the window every colour image is given.
  if (image.color) return windowAsRange(image.windowWidth, image.windowCenter);
  const { min, max } = image.voxelManager.getMinMax();
  return max > min ? { lower: min, upper: max } : null;
}

/**
 * @param {object} options
 * @param {HTMLElement} options.element The pane, which the events fire on.
 * @param {HTMLCanvasElement} options.canvas Fills the pane; drawn into.
 * @param {string} options.id The pane's viewport id.
 * @returns {object | null} Null when the browser has no WebGL 2.
 */
export function createSlicePane({ element, canvas, id }) {
  const renderer = createSliceRenderer(canvas);
  if (!renderer) return null;

  let volume = null;
  // A colour volume's cuts are pictures in colour, and it has no flattened
  // views: the highest or lowest of colours means nothing.
  let isColour = false;
  let grid = null;
  let cut = null;
  let source = null;
  let sliceOfImage = new Map();
  // The cut's values, what they are a picture of ("cut:<voxel>" or
  // "flat:<blend mode>"), whether slices have arrived that it lacks, and
  // whether the graphics card has it as it is now.
  let picture = null;
  let pictureSize = { width: 0, height: 0 };
  let pictureKey = null;
  let pictureStale = true;
  let pictureSent = false;
  // What the graphics card has of each label layer over this volume: the
  // cut it was sent, and the layer's version its colours were sent at.
  const sentLayers = new Map();
  let labelCut = new Float32Array(0);
  let noLabels = new Uint8Array(0);

  let blendMode = BLEND_MODES.slice;
  let voiRange = NO_WINDOW;
  // Whether the window is still the one the volume opened with.
  let hasOpeningWindow = true;
  let invert = false;
  let smooth = true;
  let background = BLACK;

  let size = { width: 0, height: 0 };
  let lastSliceNumber = null;
  let frame = 0;
  let disposed = false;

  const aspect = () => (size.height > 0 ? size.width / size.height : 1);
  const isShown = () =>
    size.width >= MIN_DRAWN_PANE_PX && size.height >= MIN_DRAWN_PANE_PX;

  function emit(type, detail = {}) {
    announceOn(element, type, { element, viewportId: id, ...detail });
  }

  // The camera, and zoom and pan measured from its fit (camera/planeView).
  const view = createPlaneView({
    getSize: () => size,
    onChange(previousCamera, camera) {
      emit(EVENTS.CAMERA_MODIFIED, { previousCamera, camera });
      requestDraw();
    },
  });

  // ————— Which slice —————

  const lastVoxel = () => grid.dimensions[cut.axis] - 1;
  // The voxel along the line of sight that the view is on.
  const currentVoxel = () =>
    clamp(
      Math.round(voxelAlong(grid, cut.axis, view.held().focalPoint)),
      0,
      lastVoxel(),
    );
  const getSliceIndex = () =>
    volume ? sliceNumberOf(grid, cut, currentVoxel()) : 0;
  const getNumberOfSlices = () => (volume ? grid.dimensions[cut.axis] : 0);
  const isProjection = () => !isColour && blendMode !== BLEND_MODES.slice;

  // Where the first and last slice, and the view, lie along the line of
  // sight, in millimetres: what Cornerstone calls a pane's slice range.
  function getSliceRange() {
    if (!volume) return { min: 0, max: 0, current: 0 };
    const camera = view.held();
    const normal = camera.viewPlaneNormal;
    const along = (voxel) => {
      const index = [0, 0, 0];
      index[cut.axis] = voxel;
      return dot(indexToWorld(grid, index), normal);
    };
    const ends = [along(0), along(lastVoxel())];
    return {
      min: Math.min(...ends),
      max: Math.max(...ends),
      current: dot(camera.focalPoint, normal),
    };
  }

  // ————— The picture —————

  const wantedPictureKey = () =>
    isProjection() ? `flat:${blendMode}` : `cut:${currentVoxel()}`;

  // The picture's own array, kept to be written over while it stays the
  // same kind and size: one value a place for greys, three for colours.
  function pictureArray(Kind, length) {
    const isKept = picture instanceof Kind && picture.length === length;
    if (!isKept) picture = new Kind(length);
    return picture;
  }

  function readPicture() {
    const width = grid.dimensions[cut.across];
    const height = grid.dimensions[cut.down];
    if (isColour) {
      const colours = pictureArray(Uint8Array, width * height * 3);
      readColourCut(source, cut, currentVoxel(), colours);
    } else if (isProjection()) {
      const greys = pictureArray(Float32Array, width * height);
      readProjection(source, cut, PROJECTION_OF_BLEND[blendMode], greys);
    } else {
      const greys = pictureArray(Float32Array, width * height);
      readCut(source, cut, currentVoxel(), greys);
    }
    pictureSize = { width, height };
    pictureKey = wantedPictureKey();
    pictureStale = false;
    pictureSent = false;
  }

  function bringPictureUpToDate() {
    if (pictureStale || pictureKey !== wantedPictureKey()) readPicture();
    if (pictureSent) return;
    const { width, height } = pictureSize;
    if (isColour) renderer.setColours(picture, width, height);
    else renderer.setValues(picture, width, height);
    pictureSent = true;
  }

  // ————— What a SEG marks, over the picture —————

  // A flattened view takes in every slice at once, so it shows no labels.
  const shownLayers = () =>
    volume && !isProjection() ? labelLayersOf(volume.volumeId) : [];

  // A layer's labels on the cut the pane is on. A slice with none counts
  // as all zeros.
  function sendLabelCut(layer, voxel) {
    const [columns, rows] = grid.dimensions;
    if (noLabels.length !== columns * rows) {
      noLabels = new Uint8Array(columns * rows);
    }
    const width = grid.dimensions[cut.across];
    const height = grid.dimensions[cut.down];
    if (labelCut.length !== width * height) {
      labelCut = new Float32Array(width * height);
    }
    const source = {
      dimensions: grid.dimensions,
      slicePixels: (slice) => layer.slices[slice] ?? noLabels,
    };
    readCut(source, cut, voxel, labelCut);
    renderer.setLabels(layer.id, labelCut, width, height);
  }

  function bringLayerUpToDate(layer) {
    const sent = sentLayers.get(layer.id) ?? {};
    const voxel = currentVoxel();
    if (sent.layer !== layer || sent.voxel !== voxel)
      sendLabelCut(layer, voxel);
    if (sent.layer !== layer || sent.version !== layer.version) {
      renderer.setLabelColours(layer.id, colourTableOf(layer));
    }
    sentLayers.set(layer.id, { layer, voxel, version: layer.version });
  }

  function bringLayersUpToDate() {
    const layers = shownLayers();
    const shownIds = new Set(layers.map((layer) => layer.id));
    for (const id of [...sentLayers.keys()]) {
      if (shownIds.has(id)) continue;
      renderer.dropLabels(id);
      sentLayers.delete(id);
    }
    layers.forEach(bringLayerUpToDate);
    return layers.map((layer) => ({
      key: layer.id,
      fill: layer.fillOpacity,
      outline: layer.outline,
    }));
  }

  // Where the cut sits in the picture, and how it is shown.
  const frameOf = () => ({
    ...cutInPicture(grid, cut, view.held(), aspect()),
    window: voiRange,
    invert,
    smooth,
    background,
    overlays: bringLayersUpToDate(),
  });

  function drawFrame() {
    cancelAnimationFrame(frame);
    frame = 0;
    if (disposed || !isShown()) return;
    if (!volume) {
      renderer.clear(background);
      emit(EVENTS.IMAGE_RENDERED);
      return;
    }
    bringPictureUpToDate();
    renderer.draw(frameOf());
    const sliceNumber = getSliceIndex();
    if (sliceNumber !== lastSliceNumber) {
      lastSliceNumber = sliceNumber;
      emit(EVENTS.VOLUME_NEW_IMAGE, {
        imageIndex: sliceNumber,
        numberOfSlices: getNumberOfSlices(),
      });
    }
    emit(EVENTS.IMAGE_RENDERED);
  }

  function requestDraw() {
    if (!frame && !disposed) frame = requestAnimationFrame(drawFrame);
  }

  // ————— Slices arriving —————

  // A flattened picture that is up to date takes the new slice in by
  // itself. Working the whole volume out again for each one would be slow.
  function addToFlattenedPicture(slice) {
    if (pictureStale || pictureKey !== wantedPictureKey()) return;
    const projection = PROJECTION_OF_BLEND[blendMode];
    addToProjection(source, cut, projection, picture, slice);
    pictureSent = false;
  }

  function onImageArrived(event) {
    const slice = sliceOfImage.get(event.detail?.image?.imageId);
    if (slice === undefined) return;
    if (hasOpeningWindow && voiRange === NO_WINDOW) {
      voiRange = openingWindowOf(volume) ?? NO_WINDOW;
    }
    if (isProjection()) {
      addToFlattenedPicture(slice);
    } else if (cut.axis !== 2 || slice === currentVoxel()) {
      // A cut along the slices shows one slice; the other two show a line
      // of every slice.
      pictureStale = true;
    } else {
      return;
    }
    requestDraw();
  }

  // ————— The volume —————

  /**
   * Show a volume from one side.
   *
   * @param {object} next A volume of either engine.
   * @param {{ viewPlaneNormal: number[], viewUp: number[] }} orientation
   *   Which way the pane looks, along one of the volume's voxel axes
   *   (lib/viewportView.acquisitionPaneOrientation).
   */
  function setVolume(next, orientation) {
    volume = next;
    isColour = Boolean(next.isColour);
    grid = createGrid(next);
    cut = cutAlong(grid, orientation.viewPlaneNormal);
    source = {
      dimensions: next.dimensions,
      slicePixels(slice) {
        const image = cache.getImage(next.imageIds[slice]);
        if (!image) return undefined;
        // A colour slice's bytes are its colours, as they are.
        return isColour ? image.getPixelData() : valuesOfImage(image);
      },
    };
    sliceOfImage = new Map(
      next.imageIds.map((imageId, slice) => [imageId, slice]),
    );
    blendMode = BLEND_MODES.slice;
    voiRange = openingWindowOf(next) ?? NO_WINDOW;
    hasOpeningWindow = true;
    invert = false;
    pictureKey = null;
    pictureStale = true;
    lastSliceNumber = null;
    view.lookAt(fitTarget(grid), orientation);
    requestDraw();
  }

  // ————— Which slice the view is on —————

  // Moves the view along its line of sight onto a voxel of that axis.
  function goToVoxel(voxel) {
    const camera = view.held();
    const along = voxelAlong(grid, cut.axis, camera.focalPoint);
    const millimetres =
      (clamp(voxel, 0, lastVoxel()) - along) * grid.spacing[cut.axis];
    if (millimetres === 0) return;
    view.replaceCamera(
      shiftedCamera(camera, scale(grid.axes[cut.axis], millimetres)),
    );
  }

  /** Move by a number of slices: up towards the viewer, down away. */
  function scroll(delta) {
    if (!volume || isProjection()) return;
    const number = clamp(getSliceIndex() + delta, 0, lastVoxel());
    goToVoxel(voxelOfSliceNumber(grid, cut, number));
  }

  /**
   * Move to the slice a patient position lies on. A position halfway
   * between two slices goes to the one with the higher slice number, which
   * is the number Cornerstone gives its pane for the same position.
   */
  function scrollToWorld(world) {
    if (!volume || isProjection()) return;
    const along = voxelAlong(grid, cut.axis, world);
    const number = Math.round(cut.sign > 0 ? along : lastVoxel() - along);
    goToVoxel(voxelOfSliceNumber(grid, cut, clamp(number, 0, lastVoxel())));
  }

  // ————— The window and the look —————

  const getProperties = () => ({
    voiRange: { ...voiRange },
    invert,
    VOILUTFunction: "LINEAR",
    interpolationType: smooth ? 1 : 0,
  });

  /**
   * @param {object} properties `voiRange` ({ lower, upper }), `invert`,
   *   `interpolationType` (0 shows each voxel as a square).
   * @param {string} [volumeId] Unused: a pane shows one volume.
   * @param {boolean} [suppressEvents] Tell nobody of a window change.
   */
  function setProperties(properties, volumeId, suppressEvents = false) {
    const { voiRange: range, interpolationType } = properties;
    if (properties.invert !== undefined) invert = properties.invert;
    if (interpolationType !== undefined) smooth = interpolationType !== 0;
    if (range && range.upper > range.lower) {
      voiRange = { lower: range.lower, upper: range.upper };
      hasOpeningWindow = false;
      if (!suppressEvents) {
        emit(EVENTS.VOI_MODIFIED, {
          range: { ...voiRange },
          volumeId: volume?.volumeId,
          invert,
        });
      }
    }
    requestDraw();
  }

  function resetProperties() {
    if (!volume) return;
    voiRange = openingWindowOf(volume) ?? NO_WINDOW;
    hasOpeningWindow = true;
    invert = false;
    requestDraw();
  }

  /** One of Cornerstone's blend modes: a slice, or flattened by max or min. */
  function setBlendMode(mode) {
    blendMode = mode in PROJECTION_OF_BLEND ? mode : BLEND_MODES.slice;
    requestDraw();
  }

  // ————— The pane's size —————

  function fitToElement() {
    const width = element.clientWidth;
    const height = element.clientHeight;
    const ratio = window.devicePixelRatio || 1;
    const across = Math.max(
      1,
      Math.min(MAX_CANVAS_SIDE, Math.round(width * ratio)),
    );
    const down = Math.max(
      1,
      Math.min(MAX_CANVAS_SIDE, Math.round(height * ratio)),
    );
    const sameSize = width === size.width && height === size.height;
    if (sameSize && canvas.width === across && canvas.height === down) return;

    view.keepZoomThrough(() => {
      size = { width, height };
      canvas.width = across;
      canvas.height = down;
    });
    // Sizing a canvas clears it, so draw before the browser paints.
    drawFrame();
  }

  const sizeObserver = new ResizeObserver(fitToElement);
  sizeObserver.observe(element);
  const stopFittingOnWindowResize = fitAfterWindowResize(fitToElement);
  eventTarget.addEventListener(EVENTS.IMAGE_CACHE_IMAGE_ADDED, onImageArrived);
  // A label layer over this volume was added, changed or taken away.
  const stopWatchingLayers = watchLabelLayers((layer) => {
    if (volume && layer.volumeId === volume.volumeId) requestDraw();
  });
  fitToElement();

  return {
    id,
    type: SLICE_PANE_TYPE,
    element,
    canvas,

    setVolume,
    hasVolume: () => Boolean(volume),
    isDisposed: () => disposed,
    getVolumeId: () => volume?.volumeId,
    getAllVolumeIds: () => (volume ? [volume.volumeId] : []),
    hasVolumeId: (volumeId) => volume?.volumeId === volumeId,
    getImageIds: () => volume?.imageIds ?? [],
    /** The volume's place in the patient, as a Cornerstone viewport gives it. */
    getImageData() {
      if (!volume) return undefined;
      return {
        dimensions: volume.dimensions,
        spacing: volume.spacing,
        origin: volume.origin,
        direction: volume.direction,
        imageData: volume.imageData,
        metadata: { Modality: volume.metadata?.Modality },
        voxelManager: volume.voxelManager,
        hasPixelSpacing: true,
        numberOfComponents: 1,
      };
    },

    getCamera: view.getCamera,
    setCamera: view.setCamera,
    resetCamera: view.resetCamera,
    getZoom: view.getZoom,
    setZoom: view.setZoom,
    getPan: view.getPan,
    setPan: view.setPan,
    getViewPresentation: view.getViewPresentation,
    setViewPresentation: view.setViewPresentation,
    worldToCanvas: view.worldToCanvas,
    canvasToWorld: view.canvasToWorld,

    scroll,
    scrollToWorld,
    getSliceIndex,
    getNumberOfSlices,
    getSliceRange,
    // As on Cornerstone's volume viewport: the pane's own slice number. (It
    // has no getTargetImageIdIndex, which the helpers take as a stack's.)
    getCurrentImageIdIndex: getSliceIndex,
    /** The image on screen, for a pane that looks along the slices. */
    getCurrentImageId: () =>
      volume && cut.axis === 2 ? volume.imageIds[currentVoxel()] : undefined,

    getProperties,
    setProperties,
    resetProperties,
    getBlendMode: () => blendMode,
    setBlendMode,
    // A flattened view takes in the whole volume, so there is no slab to set.
    setSlabThickness: () => {},
    resetSlabThickness: () => {},
    /** The colour around the picture: [red, green, blue], each 0 to 1. */
    setBackground(colour) {
      background = [...colour];
      requestDraw();
    },

    /** Draw on the next frame. Many calls in one frame draw once. */
    render: requestDraw,
    /** Draw right now. */
    renderNow: drawFrame,
    /**
     * What the pane shows, read back as rows of pixels from the top.
     * @returns {{ data: Uint8ClampedArray, width: number, height: number }}
     */
    readPicture() {
      if (!volume) return null;
      bringPictureUpToDate();
      return renderer.readPicture(frameOf());
    },
    /** The cut's size in voxels, for checks. */
    getPictureSize: () => ({ ...pictureSize }),

    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      sizeObserver.disconnect();
      stopFittingOnWindowResize();
      eventTarget.removeEventListener(
        EVENTS.IMAGE_CACHE_IMAGE_ADDED,
        onImageArrived,
      );
      stopWatchingLayers();
      renderer.dispose();
    },
  };
}
