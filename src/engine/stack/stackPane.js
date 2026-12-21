/**
 * A 2D pane of Mirabelle's own engine showing a stack: one image at a time,
 * each as it lies in its own file, greys or colour.
 *
 * It answers to the names the app calls on a Cornerstone stack viewport
 * (setStack, scroll, getCurrentImageIdIndex, getProperties, ...) and fires
 * the same events on its element, so what was written for Cornerstone's
 * stack viewport works on it.
 *
 * It downloads nothing itself. The exam's loader (stackLoader.js) brings the
 * images, and the pane shows the one asked for as soon as it is here. Until
 * then the image already on screen stays up. An image the app makes out of
 * others (madeImages.js: the Tomo view's slabs) is asked for as the pane is
 * turned to it.
 *
 * Cornerstone's rules, copied:
 *  - an image lies where its file says (position, row and column
 *    directions, pixel spacing), or flat at the origin with 1 mm pixels
 *    where the file doesn't say; it is one voxel deep, a thousandth of a
 *    millimetre;
 *  - the view looks at it from in front, its rows running down the screen;
 *  - zoom and pan carry over from image to image;
 *  - each image opens with its own window until the curator sets one, which
 *    then stays for every image;
 *  - an image stored dense-as-dark (MONOCHROME1) is shown inverted.
 */
import { EVENTS, cache, eventTarget, metaData } from "..";
import { createPlaneView } from "../camera/planeView";
import { announce, announceOn } from "../events";
import { isMadeImage, madeImage } from "../madeImages";
import { cross } from "../math/vec3";
import { cutInPicture } from "../slice/sliceCut";
import { createSliceRenderer } from "../slice/sliceRenderer";
import { valuesOfImage } from "../volume/imageScaling";
import { placeInPatient } from "../volume/nativeVolume";
import { createGrid, fitTarget } from "../volume/volumeGrid";
import { windowAsRange } from "../window";
import { fitAfterWindowResize } from "../windowResize";

// Cornerstone's name for this kind of viewport, which the app checks for.
export const STACK_PANE_TYPE = "stack";

// An off pane is 1 px across. Drawing it would only cost frames.
const MIN_DRAWN_PANE_PX = 8;
const MAX_CANVAS_SIDE = 4096;
// How deep Cornerstone takes a stack's image to be, in millimetres.
const IMAGE_DEPTH = 1e-3;
// Where an image lies when its file doesn't say.
const FLAT_ROWS = Object.freeze([1, 0, 0]);
const FLAT_COLUMNS = Object.freeze([0, 1, 0]);
const AT_ORIGIN = Object.freeze([0, 0, 0]);
// An image's columns run across its picture, and its rows down.
const IMAGE_CUT = Object.freeze({ axis: 2, across: 0, down: 1 });
// Cornerstone's window tool: a pixel of drag changes the window by the
// image's spread of values over this, or by the stand-in for a flat image.
const VALUES_PER_STEP = 1024;
const STAND_IN_STEP = 4;
// Shown until an image's own window is known.
const NO_WINDOW = Object.freeze({ lower: 0, upper: 1 });
const BLACK = Object.freeze([0, 0, 0]);
// The room Cornerstone leaves around an image it fits to a pane.
const FIT_MARGIN = 1.1;

// How close two positions or directions are for Cornerstone to call them
// the same.
const SAME_PLACE = 1e-5;

const firstOf = (numbers) => (Array.isArray(numbers) ? numbers[0] : numbers);
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

const areClose = (a, b) =>
  Boolean(a && b) &&
  a.length === b.length &&
  a.every((value, index) => Math.abs(value - b[index]) <= SAME_PLACE);

// Whether two images of a stack lie in the same place, as Cornerstone decides
// which image a stack's mask belongs to: the same orientation, position and
// size, or just the same size where a file doesn't give its orientation.
function lieInSamePlace(imageId, otherId) {
  const one = metaData.get("imagePlaneModule", imageId);
  const other = metaData.get("imagePlaneModule", otherId);
  if (!one || !other) return false;
  const sameSize = one.rows === other.rows && one.columns === other.columns;
  const oneWay = one.imageOrientationPatient;
  const otherWay = other.imageOrientationPatient;
  if (!oneWay || !otherWay) return sameSize;
  return (
    sameSize &&
    areClose(oneWay, otherWay) &&
    areClose(one.imagePositionPatient, other.imagePositionPatient)
  );
}

// Where an image lies in the patient, by Cornerstone's rule for a stack.
function placeOfImage(image) {
  const plane = metaData.get("imagePlaneModule", image.imageId) ?? {};
  const rowCosines = plane.rowCosines ?? FLAT_ROWS;
  const columnCosines = plane.columnCosines ?? FLAT_COLUMNS;
  return {
    dimensions: [image.columns, image.rows, 1],
    spacing: [
      plane.columnPixelSpacing || image.columnPixelSpacing || 1,
      plane.rowPixelSpacing || image.rowPixelSpacing || 1,
      IMAGE_DEPTH,
    ],
    origin: [...(plane.imagePositionPatient ?? AT_ORIGIN)],
    direction: [
      ...rowCosines,
      ...columnCosines,
      ...cross(rowCosines, columnCosines),
    ],
  };
}

// From in front, with the image's rows running down the screen.
function viewOfImage({ direction }) {
  return {
    viewPlaneNormal: direction.slice(6, 9).map((along) => -along),
    viewUp: direction.slice(3, 6).map((along) => -along),
  };
}

// The window an image asks to open with, if its file gives one.
function ownWindowOf(image) {
  const width = Number(firstOf(image.windowWidth));
  const center = Number(firstOf(image.windowCenter));
  const isGiven = Number.isFinite(width) && Number.isFinite(center);
  return isGiven ? windowAsRange(width, center) : null;
}

/**
 * @param {object} options
 * @param {HTMLElement} options.element The pane, which the events fire on.
 * @param {HTMLCanvasElement} options.canvas Fills the pane; drawn into.
 * @param {string} options.id The pane's viewport id.
 * @returns {object | null} Null when the browser has no WebGL 2.
 */
export function createStackPane({ element, canvas, id }) {
  const renderer = createSliceRenderer(canvas);
  if (!renderer) return null;

  let imageIds = [];
  // The image on screen, and the one asked for, which may still be on its
  // way.
  let currentIndex = 0;
  let targetIndex = 0;
  let image = null;
  // The image's place in the patient: the numbers, as a grid for the camera
  // and the renderer, and as the "image data" the app asks a viewport for.
  let place = null;
  let grid = null;
  let imageData = null;
  // The greys sent to the graphics card, kept to be written over by the
  // next image of the same size.
  let greys = new Float32Array(0);
  let pictureSent = false;

  let voiRange = NO_WINDOW;
  // Whether the curator (or the app for them) has set the window.
  let hasSetWindow = false;
  let invert = false;
  // What the image on screen is stored as: dense-as-dark shows inverted.
  let invertOfImage = false;
  let smooth = true;
  let background = BLACK;

  let size = { width: 0, height: 0 };
  let frame = 0;
  let disposed = false;
  // Called when the image asked for has been shown.
  let onceShown = [];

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

  // ————— The picture —————

  function sendGreys() {
    const values = valuesOfImage(image);
    if (greys.length !== values.length) greys = new Float32Array(values.length);
    greys.set(values);
    renderer.setValues(greys, image.columns, image.rows);
  }

  function sendPicture() {
    if (pictureSent) return;
    if (image.color) {
      renderer.setColours(image.getPixelData(), image.columns, image.rows);
    } else {
      sendGreys();
    }
    pictureSent = true;
  }

  // Where the image sits in the picture, and how it is shown.
  const frameOf = () => ({
    ...cutInPicture(grid, IMAGE_CUT, view.held(), aspect()),
    window: voiRange,
    invert,
    smooth,
    background,
  });

  function drawFrame() {
    cancelAnimationFrame(frame);
    frame = 0;
    if (disposed || !isShown()) return;
    if (!image) {
      renderer.clear(background);
    } else {
      sendPicture();
      renderer.draw(frameOf());
    }
    emit(EVENTS.IMAGE_RENDERED);
  }

  function requestDraw() {
    if (!frame && !disposed) frame = requestAnimationFrame(drawFrame);
  }

  // ————— Which image —————

  // Puts an image on screen: fitted as the last one was, with its own
  // window unless the curator has set one.
  function show(next, index) {
    const presentation = view.hasCamera() ? view.getViewPresentation() : null;
    const isFirst = !image;
    image = next;
    currentIndex = index;
    place = placeOfImage(next);
    grid = createGrid(place);
    imageData = placeInPatient(place);
    pictureSent = false;

    view.lookAt(fitTarget(grid), viewOfImage(place));
    if (presentation) view.setViewPresentation(presentation);

    if (!hasSetWindow) voiRange = ownWindowOf(next) ?? voiRange;
    // An image of another kind than the last (dense-as-dark, or not) is set
    // up afresh, and an inverted view stays inverted through that.
    const isAnotherKind = isFirst || (next.invert === true) !== invertOfImage;
    invertOfImage = next.invert === true;
    if (isAnotherKind) invert = invert || invertOfImage;

    emit(EVENTS.STACK_NEW_IMAGE, {
      image: next,
      imageId: next.imageId,
      imageIdIndex: index,
    });
    drawFrame();
    settleWaiting();
  }

  // Tells whoever asked for an image that it is on screen, or won't be.
  function settleWaiting() {
    const waiting = onceShown;
    onceShown = [];
    waiting.forEach((resolve) => resolve(imageIds[targetIndex]));
  }

  // Shows the image asked for, if it is here and isn't the one on screen.
  function showTargetIfHere() {
    const imageId = imageIds[targetIndex];
    const here = imageId ? cache.getImage(imageId) : undefined;
    if (!here || here === image) return Boolean(here);
    show(here, targetIndex);
    return true;
  }

  function onImageArrived(event) {
    const arrived = event.detail?.image?.imageId;
    if (arrived && arrived === imageIds[targetIndex]) showTargetIfHere();
  }

  // An image that won't load leaves what was on screen there.
  function onImageFailed(event) {
    if (event.detail?.imageId === imageIds[targetIndex]) settleWaiting();
  }

  // Resolves with the image's id once the image asked for is on screen, or
  // has failed to load.
  function whenTargetShown() {
    if (image && image.imageId === imageIds[targetIndex]) {
      return Promise.resolve(image.imageId);
    }
    return new Promise((resolve) => {
      onceShown.push(resolve);
    });
  }

  // An image the app makes is made now. It is shown as it lands in the
  // store, like one that was downloaded.
  function askForMadeImage(imageId) {
    if (!isMadeImage(imageId)) return;
    madeImage(imageId).catch((error) => {
      console.warn("[engine] an image couldn't be made:", error?.name);
      announce(EVENTS.IMAGE_LOAD_FAILED, { imageId });
    });
  }

  function goTo(index) {
    targetIndex = clamp(index, 0, Math.max(0, imageIds.length - 1));
    const imageId = imageIds[targetIndex];
    emit(EVENTS.PRE_STACK_NEW_IMAGE, { imageId, imageIdIndex: targetIndex });
    if (!showTargetIfHere()) askForMadeImage(imageId);
    return whenTargetShown();
  }

  /**
   * Show a list of images, opening on one of them. The window, zoom and pan
   * start afresh.
   *
   * @param {string[]} ids
   * @param {number} [openingIndex]
   * @returns {Promise<string>} The opening image's id, once it is shown.
   */
  function setStack(ids, openingIndex = 0) {
    imageIds = [...ids];
    image = null;
    hasSetWindow = false;
    voiRange = NO_WINDOW;
    invert = false;
    smooth = true;
    const shown = goTo(openingIndex);
    emit(EVENTS.VIEWPORT_NEW_IMAGE_SET, {
      imageIds,
      currentImageIdIndex: targetIndex,
    });
    return shown;
  }

  /**
   * Go to an image by its place in the list.
   * @returns {Promise<string>} Its id, once it is shown.
   */
  function setImageIdIndex(index) {
    if (image && index === currentIndex && index === targetIndex) {
      return Promise.resolve(image.imageId);
    }
    return goTo(index);
  }

  /** Move by a number of images, stopping at the ends of the list. */
  function scroll(delta) {
    if (imageIds.length === 0) return;
    const before = targetIndex;
    const next = clamp(before + delta, 0, imageIds.length - 1);
    if (next === before) return;
    goTo(next);
    emit(EVENTS.STACK_VIEWPORT_SCROLL, {
      newImageIdIndex: next,
      imageId: imageIds[next],
      direction: delta,
    });
  }

  /**
   * The image of the stack that a mask rectangle drawn on the one on screen
   * is recorded on.
   *
   * Cornerstone's rule, copied so the same drawing gives the same mask: the
   * first image of the stack that lies where the one on screen does. For a
   * stack whose images each have a place of their own, that is the image on
   * screen. For one whose files don't say where they lie, or whose images
   * are frames of one file at one position, it is the first image.
   */
  function getSelectionImageIndex() {
    const shownId = imageIds[currentIndex];
    const first = imageIds.findIndex((imageId) =>
      lieInSamePlace(shownId, imageId),
    );
    return first === -1 ? currentIndex : first;
  }

  // ————— The window and the look —————

  const getProperties = () => ({
    voiRange: { ...voiRange },
    VOILUTFunction: "LINEAR",
    interpolationType: smooth ? 1 : 0,
    invert,
    isComputedVOI: !hasSetWindow,
  });

  /**
   * @param {object} properties `voiRange` ({ lower, upper }), `invert`,
   *   `interpolationType` (0 shows each pixel as a square).
   * @param {boolean} [suppressEvents] Tell nobody of a window change.
   */
  function setProperties(properties, suppressEvents = false) {
    const { voiRange: range, interpolationType } = properties;
    if (properties.invert !== undefined) invert = properties.invert;
    if (interpolationType !== undefined) smooth = interpolationType !== 0;
    if (range && range.upper > range.lower) {
      voiRange = { lower: range.lower, upper: range.upper };
      hasSetWindow = true;
      if (!suppressEvents) {
        emit(EVENTS.VOI_MODIFIED, {
          range: { ...voiRange },
          VOILUTFunction: "LINEAR",
        });
      }
    }
    requestDraw();
  }

  /** Back to the image's own window and look. */
  function resetProperties() {
    hasSetWindow = false;
    if (image) voiRange = ownWindowOf(image) ?? voiRange;
    invert = invertOfImage;
    smooth = true;
    requestDraw();
  }

  // How much a pixel of drag changes the window: the image's spread of
  // values over VALUES_PER_STEP, as Cornerstone's window tool has it.
  function windowStep() {
    if (!image) return STAND_IN_STEP;
    const ratio = (image.maxPixelValue - image.minPixelValue) / VALUES_PER_STEP;
    return (ratio > 1 ? Math.round(ratio) : ratio) || STAND_IN_STEP;
  }

  // ————— The pane's size —————

  function fitToElement() {
    const width = element.clientWidth;
    const height = element.clientHeight;
    const ratio = window.devicePixelRatio || 1;
    const across = clamp(Math.round(width * ratio), 1, MAX_CANVAS_SIDE);
    const down = clamp(Math.round(height * ratio), 1, MAX_CANVAS_SIDE);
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
  eventTarget.addEventListener(EVENTS.IMAGE_LOAD_FAILED, onImageFailed);
  fitToElement();

  return {
    id,
    type: STACK_PANE_TYPE,
    element,
    canvas,
    insetImageMultiplier: FIT_MARGIN,
    get isDisabled() {
      return disposed;
    },

    setStack,
    setImageIdIndex,
    scroll,
    getImageIds: () => imageIds,
    getCurrentImageIdIndex: () => currentIndex,
    getTargetImageIdIndex: () => targetIndex,
    getCurrentImageId: (index = currentIndex) => imageIds[index],
    hasImageId: (imageId) => imageIds.includes(imageId),
    // As Cornerstone's stack viewport: an image is a slice.
    getSliceIndex: () => currentIndex,
    getNumberOfSlices: () => imageIds.length,
    getSelectionImageIndex,
    /** The image on screen, in Cornerstone's words. */
    getCornerstoneImage: () => image ?? undefined,
    /** Whether an image is on screen yet (what the pane's controls ask). */
    hasVolume: () => Boolean(image),
    isDisposed: () => disposed,

    /** The image's place in the patient, as a Cornerstone viewport gives it. */
    getImageData() {
      if (!image) return undefined;
      return {
        ...place,
        imageData,
        metadata: {
          Modality: metaData.get("generalSeriesModule", image.imageId)
            ?.modality,
        },
        get scalarData() {
          return image.getPixelData();
        },
        voxelManager: image.voxelManager,
        preScale: { ...image.preScale },
        hasPixelSpacing: Boolean(image.rowPixelSpacing),
        numberOfComponents: image.numberOfComponents,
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

    getProperties,
    setProperties,
    resetProperties,
    windowStep,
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
      if (!image) return null;
      sendPicture();
      return renderer.readPicture(frameOf());
    },

    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      sizeObserver.disconnect();
      stopFittingOnWindowResize();
      eventTarget.removeEventListener(
        EVENTS.IMAGE_CACHE_IMAGE_ADDED,
        onImageArrived,
      );
      eventTarget.removeEventListener(EVENTS.IMAGE_LOAD_FAILED, onImageFailed);
      renderer.dispose();
    },
  };
}
