/**
 * The 3D shape of each segment in a SEG, worked out from its labelmap slices.
 *
 * Cornerstone can turn a labelmap into surfaces by itself, but it sends the
 * whole volume to the converter once per segment, and a segment that touches
 * the edge of the volume comes back open or empty, which its surface code then
 * trips over. Here each segment is cut out with a border of empty voxels
 * first: the converter gets a small block, and the border closes the shape
 * wherever the segment sits.
 *
 * For an exam the Native renderer shows, the labels come from its label
 * layer and the block goes to the engine's own surface builder
 * (engine/labels/surfaceBuilder, in a worker), with no Cornerstone.
 */

import {
  cornerstone,
  cornerstoneTools,
  polySeg,
} from "@/engine/cornerstoneLink";
import { getLabelLayer } from "@/engine/labels/labelLayers";
import { buildSurface } from "@/engine/labels/surfaceBuilder";

// Cornerstone's own, reached through engine/cornerstoneLink: stand-ins until
// it is loaded.
const { cache, getWebWorkerManager } = cornerstone;
const { init: registerSurfaceWorker } = polySeg;

// Empty voxels left around a segment's block, so its surface closes.
const BORDER = 1;
// The block holds one segment, marked with this value.
const BLOCK_SEGMENT_INDEX = 1;
// Slices read between two chances for the page to respond.
const SLICES_PER_TURN = 24;

const AXES = [0, 1, 2];

const letThePageRespond = () =>
  new Promise((resolve) => setTimeout(resolve, 0));

/**
 * The labelmap's slices in the volume's slice order. A slice the labelmap has
 * nothing for is null.
 * @returns {Array<ArrayLike<number>|null>|null} null when the segmentation
 *   isn't made of slices drawn over this volume's images.
 */
export function labelmapSlices(segmentationId, volume) {
  // The Native renderer keeps a SEG's labels this way already.
  const layer = getLabelLayer(segmentationId);
  if (layer) return layer.slices;

  const labelmap =
    cornerstoneTools.segmentation.state.getSegmentation(segmentationId)
      ?.representationData?.Labelmap;
  if (!labelmap?.imageIds?.length || !volume?.imageIds?.length) return null;

  const sliceOfImage = new Map();
  for (const imageId of labelmap.imageIds) {
    const image = cache.getImage(imageId);
    if (image?.referencedImageId) {
      sliceOfImage.set(
        image.referencedImageId,
        image.voxelManager.getScalarData(),
      );
    }
  }
  if (sliceOfImage.size === 0) return null;
  return volume.imageIds.map((imageId) => sliceOfImage.get(imageId) ?? null);
}

function growBox(box, i, j, k) {
  if (i < box.min[0]) box.min[0] = i;
  if (i > box.max[0]) box.max[0] = i;
  if (j < box.min[1]) box.min[1] = j;
  if (j > box.max[1]) box.max[1] = j;
  if (k < box.min[2]) box.min[2] = k;
  if (k > box.max[2]) box.max[2] = k;
}

function addSliceToBoxes(slice, columns, k, boxes) {
  let lastIndex = 0;
  let box = null;
  for (let offset = 0; offset < slice.length; offset++) {
    const segmentIndex = slice[offset];
    if (segmentIndex === 0) continue;
    if (segmentIndex !== lastIndex) {
      lastIndex = segmentIndex;
      box = boxes.get(segmentIndex);
      if (!box) {
        box = { min: [Infinity, Infinity, k], max: [-1, -1, k] };
        boxes.set(segmentIndex, box);
      }
    }
    const i = offset % columns;
    growBox(box, i, (offset - i) / columns, k);
  }
}

/**
 * The voxel box around each segment the slices hold.
 * @returns {Promise<Map<number, {min: number[], max: number[]}>>}
 */
export async function findSegmentBoxes(slices, columns) {
  const boxes = new Map();
  for (let k = 0; k < slices.length; k++) {
    if (slices[k]) addSliceToBoxes(slices[k], columns, k, boxes);
    if (k % SLICES_PER_TURN === SLICES_PER_TURN - 1) await letThePageRespond();
  }
  return boxes;
}

/** Where a voxel position (fractions allowed) is in the patient. */
function worldOfVoxel(volume, voxel) {
  const { origin, spacing, direction } = volume;
  return AXES.map(
    (axis) =>
      origin[axis] +
      voxel[0] * spacing[0] * direction[axis] +
      voxel[1] * spacing[1] * direction[3 + axis] +
      voxel[2] * spacing[2] * direction[6 + axis],
  );
}

/** The middle of a segment's box, in the patient. */
export function boxCenter(volume, { min, max }) {
  return worldOfVoxel(
    volume,
    AXES.map((axis) => (min[axis] + max[axis]) / 2),
  );
}

// The segment alone in a block of its own, with the empty border around it.
function blockOfSegment(slices, columns, segmentIndex, { min, max }) {
  const size = AXES.map((axis) => max[axis] - min[axis] + 1 + 2 * BORDER);
  const voxels = new Uint8Array(size[0] * size[1] * size[2]);

  for (let k = min[2]; k <= max[2]; k++) {
    const slice = slices[k];
    if (!slice) continue;
    for (let j = min[1]; j <= max[1]; j++) {
      const sliceRow = j * columns;
      const blockRow =
        ((k - min[2] + BORDER) * size[1] + (j - min[1] + BORDER)) * size[0] +
        BORDER -
        min[0];
      for (let i = min[0]; i <= max[0]; i++) {
        if (slice[sliceRow + i] === segmentIndex) {
          voxels[blockRow + i] = BLOCK_SEGMENT_INDEX;
        }
      }
    }
  }
  return { voxels, size };
}

/**
 * One normal per point, averaged over the triangles that meet there, so the
 * shape is shaded as a smooth surface instead of as its separate triangles.
 */
function pointNormals(points, polys) {
  const normals = new Float32Array(points.length);
  for (let cell = 0; cell < polys.length; cell += polys[cell] + 1) {
    if (polys[cell] < 3) continue;
    const a = polys[cell + 1] * 3;
    const b = polys[cell + 2] * 3;
    const c = polys[cell + 3] * 3;
    const abX = points[b] - points[a];
    const abY = points[b + 1] - points[a + 1];
    const abZ = points[b + 2] - points[a + 2];
    const acX = points[c] - points[a];
    const acY = points[c + 1] - points[a + 1];
    const acZ = points[c + 2] - points[a + 2];
    const normalX = abY * acZ - abZ * acY;
    const normalY = abZ * acX - abX * acZ;
    const normalZ = abX * acY - abY * acX;
    for (const point of [a, b, c]) {
      normals[point] += normalX;
      normals[point + 1] += normalY;
      normals[point + 2] += normalZ;
    }
  }
  for (let point = 0; point < normals.length; point += 3) {
    const length = Math.hypot(
      normals[point],
      normals[point + 1],
      normals[point + 2],
    );
    if (length === 0) continue;
    normals[point] /= length;
    normals[point + 1] /= length;
    normals[point + 2] /= length;
  }
  return normals;
}

// The block's surface from Cornerstone's converter, in its worker.
function surfaceFromCornerstone(block, place) {
  // Cornerstone registers the converter's worker on first use; so does this.
  registerSurfaceWorker();
  return getWebWorkerManager().executeTask(
    "polySeg",
    "convertLabelmapToSurface",
    {
      scalarData: block.voxels,
      dimensions: block.size,
      ...place,
      segmentIndex: BLOCK_SEGMENT_INDEX,
    },
    // The converter reports its progress to the first callback it is given.
    { callbacks: [() => {}] },
  );
}

/**
 * The surface of one segment, as points and triangles in the patient, with
 * a normal for each point. The triangles are three point numbers each
 * (`triangles`) from the Native renderer's builder, and listed the way
 * vtk.js lists cells (`polys`) from Cornerstone's.
 * @returns {Promise<{points: Float32Array, normals: Float32Array,
 *   triangles?: Uint32Array, polys?: Uint32Array}|null>} null when the
 *   segment has no surface.
 */
export async function shapeOfSegment(volume, slices, segmentIndex, box) {
  const block = blockOfSegment(slices, volume.dimensions[0], segmentIndex, box);
  const place = {
    spacing: Array.from(volume.spacing),
    origin: worldOfVoxel(
      volume,
      box.min.map((start) => start - BORDER),
    ),
    direction: Array.from(volume.direction),
  };
  // A volume the Native renderer loaded gets its shapes from that engine.
  if (volume.isNative) {
    const built = await buildSurface(block.voxels, block.size, place);
    return built.triangles.length > 0 ? built : null;
  }
  const surface = await surfaceFromCornerstone(block, place);
  if (!surface?.points?.length || !surface?.polys?.length) return null;

  const points = Float32Array.from(surface.points);
  const polys = Uint32Array.from(surface.polys);
  return { points, polys, normals: pointNormals(points, polys) };
}
