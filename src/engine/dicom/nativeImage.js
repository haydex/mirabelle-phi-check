/**
 * One decoded image, shaped the way Cornerstone shapes its own (rows,
 * columns, getPixelData, the window, preScale...), so code that reads images
 * works with either engine.
 *
 * As in Cornerstone, the pixels are kept already turned into the scan's own
 * units (a CT's are Hounsfield units), not as the file stores them.
 */
import { rangeAsWindow } from "../window";
import { metadataOf } from "./dicomMetadata";
import { pixelFactsOf } from "./dicomFile";
import { parseImageId } from "./imageId";

const TYPED_ARRAYS = Object.freeze({
  Uint8Array,
  Int16Array,
  Uint16Array,
  Float32Array,
});

/**
 * How a frame's stored values become the scan's units, and what the image
 * was scanned with. `frame` counts from 0: a file of many frames can scale
 * each its own way.
 */
export function scalingOf(dataSet, frame = 0) {
  const { rescaleSlope, rescaleIntercept } = metadataOf(
    "modalityLutModule",
    dataSet,
    frame,
  );
  return {
    rescaleSlope: rescaleSlope || 1,
    rescaleIntercept: rescaleIntercept ?? 0,
    modality: dataSet.string("x00080060"),
  };
}

const isWhole = (number) => number % 1 === 0;

/**
 * The kind of array a volume's values need, chosen as Cornerstone chooses:
 * fractions if the scaling makes any, signed if the values can go below
 * zero, otherwise as the file has them.
 *
 * @param {object} dataSet The volume's first file.
 * @param {object[]} scalings Of its first, middle and last file.
 * @returns {string} A typed array's name.
 */
export function volumeDataType(dataSet, scalings) {
  const { bitsAllocated, pixelRepresentation } = pixelFactsOf(dataSet);
  if (bitsAllocated === 8) return "Uint8Array";
  if (bitsAllocated !== 16) return "Float32Array";
  const makesFractions = scalings.some(
    ({ rescaleSlope, rescaleIntercept }) =>
      !isWhole(rescaleSlope) || !isWhole(rescaleIntercept),
  );
  if (makesFractions) return "Float32Array";
  const goesBelowZero = scalings.some(
    ({ rescaleSlope, rescaleIntercept }) =>
      rescaleSlope < 0 || rescaleIntercept < 0,
  );
  return pixelRepresentation === 1 || goesBelowZero
    ? "Int16Array"
    : "Uint16Array";
}

// The stored values in the scan's units, as the kind of array asked for.
function scaledValues(stored, { rescaleSlope, rescaleIntercept }, dataType) {
  const Kind = TYPED_ARRAYS[dataType];
  const isAsStored = rescaleSlope === 1 && rescaleIntercept === 0;
  if (isAsStored && stored instanceof Kind) return stored;
  const scaled = new Kind(stored.length);
  for (let index = 0; index < stored.length; index += 1) {
    scaled[index] = stored[index] * rescaleSlope + rescaleIntercept;
  }
  return scaled;
}

function rangeOf(values) {
  let min = Infinity;
  let max = -Infinity;
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (value < min) min = value;
    if (value > max) max = value;
  }
  return { min, max };
}

const firstOf = (numbers) => (Array.isArray(numbers) ? numbers[0] : numbers);

// The window an image opens with: the file's first, else the one Cornerstone
// falls back to (a fixed one for colour, the image's own spread otherwise).
function openingWindow(window, isColour, getMinMax) {
  if (isColour) return { windowWidth: 256, windowCenter: 128 };
  const windowCenter = firstOf(window.windowCenter);
  const windowWidth = firstOf(window.windowWidth);
  if (windowCenter !== undefined && windowWidth !== undefined) {
    return { windowWidth, windowCenter };
  }
  const { min, max } = getMinMax();
  return rangeAsWindow(min, max);
}

// Gives back the one thing it was made with.
const always = (value) => () => value;

/**
 * None of the functions the image keeps may name `dataSet` or `stored`: a
 * function keeps what the functions written beside it name, and those two
 * are the whole file and a second copy of the pixels.
 *
 * @param {object} source
 * @param {string} source.imageId
 * @param {object} source.dataSet The file's dicom-parser data set.
 * @param {ArrayLike<number>} source.stored The frame as the file stores it
 *   (dicomFile.readFrame).
 * @param {string} source.dataType The kind of array the values are kept in.
 * @param {() => object} [source.header] Gives the file's header as it is
 *   held now, for `image.data` (Cornerstone's images carry theirs there).
 *   Without one the image keeps `dataSet` itself.
 * @returns {object} The image.
 */
export function createNativeImage({
  imageId,
  dataSet,
  stored,
  dataType,
  header,
}) {
  const readHeader = header ?? always(dataSet);
  const facts = pixelFactsOf(dataSet);
  // Where the image lies, its window and its scaling are its own frame's.
  const { frame } = parseImageId(imageId);
  const plane = metadataOf("imagePlaneModule", dataSet, frame);
  const window = metadataOf("voiLutModule", dataSet, frame);
  const scalingParameters = scalingOf(dataSet, frame);
  // Colours arrive as red, green and blue (see dicom/colour.js), also where
  // the file holds one number a pixel and a colour table.
  const isColour =
    facts.samplesPerPixel > 1 ||
    facts.photometricInterpretation === "PALETTE COLOR";
  // A colour image's samples are colours, not measurements to rescale.
  const pixels = isColour
    ? stored
    : scaledValues(stored, scalingParameters, dataType);

  let range = null;
  const getMinMax = () => {
    range ??= rangeOf(pixels);
    return range;
  };
  const { windowWidth, windowCenter } = openingWindow(
    window,
    isColour,
    getMinMax,
  );

  return {
    imageId,
    // The file's header, read where it is kept: the whole file is let go
    // once its pixels are read, and this must not hold on to it.
    get data() {
      return readHeader();
    },
    rows: facts.rows,
    columns: facts.columns,
    height: facts.rows,
    width: facts.columns,
    color: isColour,
    rgba: false,
    numberOfComponents: isColour ? 3 : 1,
    photometricInterpretation: facts.photometricInterpretation,
    // MONOCHROME1 stores dense as dark.
    invert: facts.photometricInterpretation === "MONOCHROME1",
    rowPixelSpacing: plane.rowPixelSpacing,
    columnPixelSpacing: plane.columnPixelSpacing,
    sliceThickness: plane.sliceThickness,
    slope: scalingParameters.rescaleSlope,
    intercept: scalingParameters.rescaleIntercept,
    preScale: { enabled: true, scaled: !isColour, scalingParameters },
    windowCenter,
    windowWidth,
    voiLUTFunction: window.voiLUTFunction,
    dataType: pixels.constructor.name,
    sizeInBytes: pixels.byteLength,
    getPixelData: () => pixels,
    get minPixelValue() {
      return getMinMax().min;
    },
    get maxPixelValue() {
      return getMinMax().max;
    },
    voxelManager: {
      getScalarData: () => pixels,
      getMinMax,
    },
  };
}
