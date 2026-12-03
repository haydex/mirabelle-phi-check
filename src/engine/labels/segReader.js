/**
 * Reads a DICOM SEG file into label layers for the volume it was drawn over,
 * without Cornerstone.
 *
 * The file is opened by dcmjs: the library Cornerstone's own SEG adapter was
 * written from, and one the app already uses. dcmjs has a reader for the
 * labels too, which takes what Cornerstone's adapter takes: a SEG whose
 * frames lie in the planes of the images, each voxel in a segment or not (no
 * fractions). It is handed the engine's facts about the volume's images in
 * place of Cornerstone's, so the same file gives the same labels in either
 * engine.
 *
 * That reader is kept for the unusual files only. It unpacks every frame to
 * a byte a voxel and copies the whole volume of labels several times for
 * each segment: for a dozen segments over 200 slices that is a second with
 * the page held up, and most of a gigabyte that is thrown away again. The
 * usual SEG (a bit a voxel, its frames lying on the images the way the
 * images lie) is read here instead, straight from the file's bits into the
 * slices that are kept. The labels come out as dcmjs gives them. Where they
 * wouldn't, or the file is of another kind, it goes to dcmjs as before.
 */
import dcmjs from "dcmjs";

import { nativeMetadata } from "../dicom/volumeLoader";

const { DicomMessage, DicomMetaDictionary } = dcmjs.data;
const { Normalizer } = dcmjs.normalizers;

// dcmjs keeps a label as 16 bits.
const BYTES_PER_LABEL = 2;
const HIGHEST_IN_A_BYTE = 255;
const HIGHEST_LABEL = 65535;
// How near two numbers have to be to count as the same, as dcmjs has it.
const TOLERANCE = 1e-3;
// The ways of writing a file that leave a frame's bits as they are.
const UNPACKED_SYNTAXES = new Set(["1.2.840.10008.1.2", "1.2.840.10008.1.2.1"]);

// The engine's facts about an image, kept once asked for: the reader asks
// for the same ones over and over while it matches frames to images.
function keptFacts() {
  const kept = new Map();
  return {
    get(type, imageId) {
      const key = `${type}|${imageId}`;
      if (!kept.has(key)) kept.set(key, nativeMetadata(type, imageId));
      return kept.get(key);
    },
  };
}

// ————— dcmjs's own reader —————

// One slice's labels in as little room as they take: nothing for a slice
// with no label, a byte a voxel where every label fits in one.
function compactSlice(labels) {
  let highest = 0;
  for (let index = 0; index < labels.length; index += 1) {
    if (labels[index] > highest) highest = labels[index];
  }
  if (highest === 0) return null;
  return highest <= HIGHEST_IN_A_BYTE
    ? Uint8Array.from(labels)
    : labels.slice();
}

// A whole volume of labels as its slices, first to last.
function slicesOf(buffer, sliceLength) {
  const labels = new Uint16Array(buffer);
  const count = buffer.byteLength / BYTES_PER_LABEL / sliceLength;
  return Array.from({ length: count }, (_, slice) =>
    compactSlice(
      labels.subarray(slice * sliceLength, (slice + 1) * sliceLength),
    ),
  );
}

function readWithDcmjs(arrayBuffer, volume, facts) {
  const { labelmapBufferArray, segMetadata } =
    dcmjs.adapters.Cornerstone.Segmentation.generateToolState(
      volume.imageIds,
      arrayBuffer,
      facts,
    );
  const [columns, rows] = volume.dimensions;
  return {
    layers: labelmapBufferArray.map((buffer) =>
      slicesOf(buffer, columns * rows),
    ),
    segments: segMetadata.data,
  };
}

// ————— The usual SEG, read here —————

// The file as dcmjs opens it for its own reader.
function openSeg(arrayBuffer) {
  const file = DicomMessage.readFile(arrayBuffer);
  const dataset = DicomMetaDictionary.naturalizeDataset(file.dict);
  dataset._meta = DicomMetaDictionary.namifyDataset(file.meta);
  return Normalizer.normalizeToDataset([dataset]);
}

// dcmjs's test for two numbers being the same.
function nearlyEqual(a, b) {
  if (a === b) return true;
  const difference = Math.abs(a - b);
  const sizes = Math.abs(a) + Math.abs(b);
  if (a === 0 || b === 0 || sizes < TOLERANCE * TOLERANCE) {
    return difference < TOLERANCE;
  }
  return difference / Math.min(sizes, Number.MAX_VALUE) < TOLERANCE;
}

const sameNumbers = (one, other) =>
  one.length === other.length &&
  Array.from(one).every((value, index) => nearlyEqual(value, other[index]));

// The directions the first image's rows and columns run in.
function orientationOfImages(volume, facts) {
  const plane = facts.get("imagePlaneModule", volume.imageIds[0]);
  const isKnown =
    Array.isArray(plane?.rowCosines) && Array.isArray(plane?.columnCosines);
  return isKnown ? [...plane.rowCosines, ...plane.columnCosines] : null;
}

// Whether every frame lies on the images the way the images lie: neither
// turned nor flipped against them.
function framesLieAsImages(seg, frames, imageOrientation) {
  const shared =
    seg.SharedFunctionalGroupsSequence.PlaneOrientationSequence
      ?.ImageOrientationPatient;
  if (shared) return sameNumbers(shared, imageOrientation);
  return frames.every((frame) =>
    sameNumbers(
      frame.PlaneOrientationSequence.ImageOrientationPatient,
      imageOrientation,
    ),
  );
}

// The number of the segment a frame marks, wherever the file says it.
function segmentOfFrame(seg, frame) {
  const own = frame.SegmentIdentificationSequence;
  const shared =
    seg.SharedFunctionalGroupsSequence.SegmentIdentificationSequence;
  return (own ?? shared)?.ReferencedSegmentNumber;
}

// What a frame says of the image it was drawn over, if it says.
function sourceImageOfFrame(seg, frame, frameIndex) {
  const firstOf = (sequence) =>
    Array.isArray(sequence) ? sequence[0] : sequence;
  if (frame.DerivationImageSequence) {
    const derivation = firstOf(frame.DerivationImageSequence);
    return derivation ? firstOf(derivation.SourceImageSequence) : undefined;
  }
  const listed = seg.SourceImageSequence;
  return listed && listed.length !== 0 ? listed[frameIndex] : undefined;
}

/**
 * Finds the slice each frame was drawn over, the ways dcmjs does: by the
 * image the frame names, or else by where the frame lies.
 *
 * @returns {(frame: object, frameIndex: number) => number | null |
 *   undefined} The slice's number; null for a frame over no image of the
 *   volume; undefined where dcmjs's own answer can't be told from here.
 */
function sliceFinder(seg, volume, facts) {
  const { imageIds } = volume;
  const instanceOf = (imageId) =>
    facts.get("sopCommonModule", imageId)?.sopInstanceUID;

  // The first slice of each image file.
  const sliceOfInstance = new Map();
  imageIds.forEach((imageId, slice) => {
    const instance = instanceOf(imageId);
    if (!sliceOfInstance.has(instance)) sliceOfInstance.set(instance, slice);
  });

  // An image file of many frames: the slice that is that frame of it.
  const sliceOfInstanceFrame = (instance, frameNumber) =>
    imageIds.findIndex(
      (imageId) =>
        instanceOf(imageId) === instance &&
        Number(imageId.split("frame=")[1]) === frameNumber - 1,
    );

  const series = Array.isArray(seg.ReferencedSeriesSequence)
    ? seg.ReferencedSeriesSequence[0]
    : seg.ReferencedSeriesSequence;
  const sliceAtPlaceOf = (frame) => {
    const place = frame.PlanePositionSequence?.[0]?.ImagePositionPatient;
    if (series.SeriesInstanceUID === undefined || place === undefined) {
      return -1;
    }
    return imageIds.findIndex((imageId) => {
      const image = facts.get("instance", imageId);
      return (
        image?.ImagePositionPatient !== undefined &&
        image.FrameOfReferenceUID === seg.FrameOfReferenceUID &&
        image.SeriesInstanceUID === series.SeriesInstanceUID &&
        sameNumbers(place, image.ImagePositionPatient)
      );
    });
  };

  return (frame, frameIndex) => {
    const source = sourceImageOfFrame(seg, frame, frameIndex);
    let slice = -1;
    if (source) {
      const instance = source.ReferencedSOPInstanceUID;
      // dcmjs would take an image that has no name of its own for this.
      if (instance === undefined) return undefined;
      slice = source.ReferencedFrameNumber
        ? sliceOfInstanceFrame(instance, source.ReferencedFrameNumber)
        : (sliceOfInstance.get(instance) ?? -1);
    }
    if (slice === -1 && seg.ReferencedSeriesSequence) {
      slice = sliceAtPlaceOf(frame);
    }
    return slice === -1 ? null : slice;
  };
}

/**
 * What the reading below needs of a SEG of the usual kind.
 *
 * @returns {object | null} Null for a SEG of another kind: its bits packed
 *   some other way, its frames another size than the images or turned
 *   against them, or anything about it that isn't as expected.
 */
function usualSegOf(seg, volume, facts) {
  const frames = seg.PerFrameFunctionalGroupsSequence;
  const bits = Array.isArray(seg.PixelData) ? seg.PixelData[0] : seg.PixelData;
  const [columns, rows] = volume.dimensions;
  const sliceLength = columns * rows;
  const imageOrientation = orientationOfImages(volume, facts);
  const isUsual =
    "FrameOfReferenceUID" in seg &&
    UNPACKED_SYNTAXES.has(seg._meta.TransferSyntaxUID.Value[0]) &&
    seg.SegmentationType === "BINARY" &&
    bits instanceof ArrayBuffer &&
    Array.isArray(frames) &&
    frames.length > 0 &&
    seg.Columns === columns &&
    seg.Rows === rows &&
    bits.byteLength * 8 >= frames.length * sliceLength &&
    imageOrientation !== null &&
    framesLieAsImages(seg, frames, imageOrientation);
  if (!isUsual) return null;

  const sliceOf = sliceFinder(seg, volume, facts);
  // Each segment's frames, in the file's order: where its bits start and
  // the slice it marks.
  const framesOfSegment = new Map();
  let framesLeftOut = 0;
  for (let index = 0; index < frames.length; index += 1) {
    const segment = segmentOfFrame(seg, frames[index]);
    const isLabel =
      Number.isInteger(segment) && segment >= 1 && segment <= HIGHEST_LABEL;
    const slice = sliceOf(frames[index], index);
    if (!isLabel || slice === undefined) return null;
    if (slice === null) {
      framesLeftOut += 1;
      continue;
    }
    if (!framesOfSegment.has(segment)) framesOfSegment.set(segment, []);
    framesOfSegment
      .get(segment)
      .push({ index, slice, firstBit: index * sliceLength });
  }
  if (framesLeftOut > 0) {
    console.warn(
      "[engine] SEG frames over no image of the exam, left out:",
      framesLeftOut,
    );
  }
  return {
    bits: new Uint8Array(bits),
    sliceLength,
    sliceCount: volume.imageIds.length,
    framesOfSegment,
    segmentCount: seg.SegmentSequence.length,
  };
}

/**
 * The voxels of one frame that are set, as their places in the slice. The
 * frames are packed one after another with nothing in between, a bit a
 * voxel, a byte's lowest bit first.
 *
 * @param {Int32Array} places Filled with the places.
 * @returns {number} How many there are.
 */
function setVoxelsOf(bits, firstBit, sliceLength, places) {
  const firstByte = Math.floor(firstBit / 8);
  const lastByte = Math.floor((firstBit + sliceLength - 1) / 8);
  let count = 0;
  for (let byte = firstByte; byte <= lastByte; byte += 1) {
    const packed = bits[byte];
    if (packed === 0) continue;
    for (let bit = 0; bit < 8; bit += 1) {
      if ((packed & (1 << bit)) === 0) continue;
      const place = byte * 8 + bit - firstBit;
      if (place < 0 || place >= sliceLength) continue;
      places[count] = place;
      count += 1;
    }
  }
  return count;
}

// Whether a segment's frames mark only voxels the layer has no label at.
function fitsIn(layer, frames, { bits, sliceLength }, places) {
  for (const frame of frames) {
    const slice = layer[frame.slice];
    if (!slice) continue;
    const count = setVoxelsOf(bits, frame.firstBit, sliceLength, places);
    for (let at = 0; at < count; at += 1) {
      if (slice[places[at]] !== 0) return false;
    }
  }
  return true;
}

// A slice's labels with room for this one: a byte a voxel while every label
// fits in one, as dcmjs's labels are kept (compactSlice).
function sliceWithRoomFor(slice, segment, sliceLength) {
  if (!slice) {
    return segment > HIGHEST_IN_A_BYTE
      ? new Uint16Array(sliceLength)
      : new Uint8Array(sliceLength);
  }
  const isTooNarrow =
    segment > HIGHEST_IN_A_BYTE && slice instanceof Uint8Array;
  return isTooNarrow ? Uint16Array.from(slice) : slice;
}

function writeInto(layer, frames, segment, { bits, sliceLength }, places) {
  for (const frame of frames) {
    const count = setVoxelsOf(bits, frame.firstBit, sliceLength, places);
    if (count === 0) continue;
    const slice = sliceWithRoomFor(layer[frame.slice], segment, sliceLength);
    for (let at = 0; at < count; at += 1) slice[places[at]] = segment;
    layer[frame.slice] = slice;
  }
}

/**
 * Whether dcmjs would have laid these segments out the same way. With
 * segments that overlap it goes through the segments the file lists by
 * number and leaves out any numbered past them, and a segment that has to
 * move to another layer loses the file's very first frame if that is its
 * own.
 */
function isAsDcmjsLaysOut(usual, moved) {
  if (moved.length === 0) return true;
  const { framesOfSegment, segmentCount } = usual;
  const listsThemAll =
    segmentCount >= 2 &&
    [...framesOfSegment.keys()].every((segment) => segment <= segmentCount);
  const movesTheFirstFrame = moved.some(
    (segment) => framesOfSegment.get(segment)[0].index === 0,
  );
  return listsThemAll && !movesTheFirstFrame;
}

/**
 * The layers of labels: each segment whole, in the first layer where it
 * overlaps nothing already there, taking the segments by number. That is
 * how dcmjs lays them out.
 *
 * @returns {Array<Array<Uint8Array | Uint16Array | null>> | null} Null
 *   where dcmjs would have laid them out differently.
 */
function layersOf(usual) {
  const { framesOfSegment, sliceLength, sliceCount } = usual;
  const emptyLayer = () => new Array(sliceCount).fill(null);
  const places = new Int32Array(sliceLength);
  const layers = [emptyLayer()];
  // The segments that didn't fit in the first layer.
  const moved = [];

  const segments = [...framesOfSegment.keys()].sort((a, b) => a - b);
  for (const segment of segments) {
    const frames = framesOfSegment.get(segment);
    let layer = 0;
    while (!fitsIn(layers[layer], frames, usual, places)) {
      layer += 1;
      if (layer === layers.length) layers.push(emptyLayer());
    }
    if (layer > 0) moved.push(segment);
    writeInto(layers[layer], frames, segment, usual, places);
  }
  return isAsDcmjsLaysOut(usual, moved) ? layers : null;
}

// What the SEG says of each segment, as dcmjs lists it: entry N is segment
// N, and there is no entry 0.
const segmentsOf = (seg) =>
  Array.isArray(seg.SegmentSequence)
    ? [undefined, ...seg.SegmentSequence]
    : [undefined, seg.SegmentSequence];

/**
 * A SEG of the usual kind, read here.
 *
 * @returns {{ layers: Array, segments: Array } | null} Null for a SEG that
 *   has to go to dcmjs's reader.
 */
function readUsualSeg(arrayBuffer, volume, facts) {
  const seg = openSeg(arrayBuffer);
  const usual = usualSegOf(seg, volume, facts);
  const layers = usual && layersOf(usual);
  return layers ? { layers, segments: segmentsOf(seg) } : null;
}

/**
 * @param {ArrayBuffer} arrayBuffer The SEG file.
 * @param {object} volume The volume it marks, every slice of it in: its
 *   `imageIds` give the slice order, and its `dimensions` a slice's size.
 * @returns {{ layers: Array<Array<Uint8Array | Uint16Array | null>>,
 *   segments: Array<object | undefined> }} `layers`: one or more sets of
 *   slices (more than one when segments overlap), each slice's labels row by
 *   row or null for none. `segments`: what the SEG says of each, where entry
 *   N is segment N and entries can be missing.
 * @throws {Error} for a SEG this reader doesn't take.
 */
export function readSeg(arrayBuffer, volume) {
  const facts = keptFacts();
  let usual = null;
  try {
    usual = readUsualSeg(arrayBuffer, volume, facts);
  } catch (error) {
    // Not as expected after all: dcmjs's reader has the last word on it.
    // Only the kind of error is noted.
    console.warn("[engine] SEG not read the short way:", error?.name);
  }
  return usual ?? readWithDcmjs(arrayBuffer, volume, facts);
}
