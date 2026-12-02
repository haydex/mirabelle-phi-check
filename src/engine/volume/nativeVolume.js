/**
 * A volume in Mirabelle's own engine: a stack of slices with a place in the
 * patient. It is shaped the way Cornerstone shapes its volumes (dimensions,
 * spacing, origin, direction, imageIds, imageData, voxelManager, loadStatus),
 * so code that reads a volume works with either engine.
 *
 * The voxels stay in the slices' own images (nativeStore): a volume holds no
 * second copy of them.
 */
import { getImage } from "../nativeStore";

/**
 * Where a block of voxels lies in the patient, as the "image data" Cornerstone
 * hands out for a volume or an image: voxel to patient position and back,
 * and the numbers themselves.
 *
 * @param {object} place
 * @param {number[]} place.dimensions Voxels across, down and deep.
 * @param {number[]} place.spacing A voxel's size in millimetres.
 * @param {number[]} place.origin The first voxel's patient position.
 * @param {number[]} place.direction The columns', rows' and slices'
 *   directions in turn.
 */
export function placeInPatient({ dimensions, spacing, origin, direction }) {
  const axes = [0, 3, 6].map((start) => direction.slice(start, start + 3));

  // The patient position of a voxel's centre. Fills `out` when given one,
  // as the image data Cornerstone hands out does.
  function indexToWorld(index, out = [0, 0, 0]) {
    for (let axis = 0; axis < 3; axis += 1) {
      out[axis] =
        origin[axis] +
        index[0] * spacing[0] * axes[0][axis] +
        index[1] * spacing[1] * axes[1][axis] +
        index[2] * spacing[2] * axes[2][axis];
    }
    return out;
  }

  // The voxel a patient position falls in, with fractions.
  function worldToIndex(world, out = [0, 0, 0]) {
    const offset = [
      world[0] - origin[0],
      world[1] - origin[1],
      world[2] - origin[2],
    ];
    for (let axis = 0; axis < 3; axis += 1) {
      const along =
        offset[0] * axes[axis][0] +
        offset[1] * axes[axis][1] +
        offset[2] * axes[axis][2];
      out[axis] = along / spacing[axis];
    }
    return out;
  }

  // The box around the whole of every voxel, along the patient's axes, as
  // vtk.js gives an image's bounds: [x low, x high, y low, y high, z low,
  // z high]. Half a voxel past the outer voxels' centres.
  function getBounds() {
    const ends = dimensions.map((count) => [-0.5, count - 0.5]);
    const bounds = [
      Infinity,
      -Infinity,
      Infinity,
      -Infinity,
      Infinity,
      -Infinity,
    ];
    for (const column of ends[0]) {
      for (const row of ends[1]) {
        for (const slice of ends[2]) {
          indexToWorld([column, row, slice]).forEach((along, axis) => {
            bounds[axis * 2] = Math.min(bounds[axis * 2], along);
            bounds[axis * 2 + 1] = Math.max(bounds[axis * 2 + 1], along);
          });
        }
      }
    }
    return bounds;
  }

  return {
    indexToWorld,
    worldToIndex,
    getBounds,
    getDimensions: () => [...dimensions],
    getSpacing: () => [...spacing],
    getOrigin: () => [...origin],
    getDirection: () => [...direction],
  };
}

/**
 * @param {object} props
 * @param {string} props.volumeId
 * @param {string[]} props.imageIds The slices, first to last.
 * @param {number[]} props.dimensions Voxels across, down and deep.
 * @param {number[]} props.spacing A voxel's size in millimetres.
 * @param {number[]} props.origin The first voxel's patient position.
 * @param {number[]} props.direction The columns', rows' and slices'
 *   directions in turn.
 * @param {string} props.dataType The kind of array the values are kept in.
 * @param {object} props.metadata What the first file says of the series.
 * @param {boolean} [props.isColour] Its slices hold red, green and blue for
 *   each voxel, in turn, where a grey volume holds one value.
 */
export function createNativeVolume(props) {
  const { volumeId, imageIds, dimensions, dataType, metadata } = props;
  const isColour = Boolean(props.isColour);
  const [columns, rows, slices] = dimensions;

  const pixelsOfSlice = (slice) => getImage(imageIds[slice])?.getPixelData();

  // One number for a voxel: its value, or for a colour the brightest of its
  // three, which is what the checks that read voxels go by.
  function valueAt(column, row, slice) {
    const pixels = pixelsOfSlice(slice);
    if (!pixels) return undefined;
    const at = row * columns + column;
    if (!isColour) return pixels[at];
    return Math.max(pixels[at * 3], pixels[at * 3 + 1], pixels[at * 3 + 2]);
  }

  const volume = {
    volumeId,
    imageIds,
    dimensions,
    spacing: props.spacing,
    origin: props.origin,
    direction: props.direction,
    dataType,
    metadata,
    numVoxels: columns * rows * slices,
    // Marks it as the native engine's, for the code that has to tell.
    isNative: true,
    isColour,
    numberOfComponents: isColour ? 3 : 1,
    imageData: placeInPatient(props),
    loadStatus: { loaded: false, loading: false, cancelled: false },
    framesProcessed: 0,
    framesFailed: 0,
    voxelManager: {
      /** A voxel's value, or undefined while its slice hasn't arrived. */
      getAtIJK: valueAt,
      getAtIJKPoint: ([column, row, slice]) => valueAt(column, row, slice),
    },
    /**
     * A slice's voxels, row by row, or undefined before it arrives: one
     * value a voxel, or three (red, green, blue) in a colour volume.
     */
    getSlicePixels: pixelsOfSlice,
  };
  return volume;
}
