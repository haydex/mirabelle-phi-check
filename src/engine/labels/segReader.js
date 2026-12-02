/**
 * Reads a DICOM SEG file into label layers for the volume it was drawn over,
 * without Cornerstone.
 *
 * The reading itself is dcmjs's: the library Cornerstone's own SEG adapter
 * was written from, and one the app already uses. It is handed the engine's
 * facts about the volume's images in place of Cornerstone's, so the same
 * file gives the same labels in either engine. It takes what Cornerstone's
 * adapter takes: a SEG whose frames lie in the planes of the images, each
 * voxel in a segment or not (no fractions).
 */
import dcmjs from "dcmjs";

import { nativeMetadata } from "../dicom/volumeLoader";

// dcmjs keeps a label as 16 bits.
const BYTES_PER_LABEL = 2;
const HIGHEST_IN_A_BYTE = 255;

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
  const { labelmapBufferArray, segMetadata } =
    dcmjs.adapters.Cornerstone.Segmentation.generateToolState(
      volume.imageIds,
      arrayBuffer,
      keptFacts(),
    );
  const [columns, rows] = volume.dimensions;
  return {
    layers: labelmapBufferArray.map((buffer) =>
      slicesOf(buffer, columns * rows),
    ),
    segments: segMetadata.data,
  };
}
