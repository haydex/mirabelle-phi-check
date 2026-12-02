/**
 * Where a volume's slices sit in the patient, worked out from its files the
 * way Cornerstone works it out for the same image ids. Both engines then put
 * a voxel at the same place, which the mask's coordinates depend on.
 *
 * Cornerstone looks at the first and the middle file only: the slices are
 * taken to be evenly spaced and in order, and that order is turned round if
 * it runs against the direction the slices face.
 */

const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const subtract = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/** A volume whose files don't say where its slices are. */
export class NoVolumeGeometryError extends Error {
  constructor() {
    super("The files don't say where the slices are in the patient");
    this.name = "NoVolumeGeometryError";
  }
}

/**
 * @param {string[]} imageIds The slices, in the order they were listed.
 * @param {(imageId: string) => object | undefined} planeOf Each slice's
 *   "imagePlaneModule". The first, middle and last must be known.
 * @returns {{ imageIds: string[], dimensions: number[], spacing: number[],
 *   origin: number[], direction: number[] }} `imageIds` in the order the
 *   volume keeps them. `direction` is the columns', rows' and slices'
 *   directions in turn.
 * @throws {NoVolumeGeometryError}
 */
export function volumeGeometryOf(imageIds, planeOf) {
  const middleIndex = Math.floor(imageIds.length / 2);
  const first = planeOf(imageIds[0]);
  const middle = planeOf(imageIds[middleIndex]);
  const hasGeometry =
    first?.imageOrientationPatient &&
    first.imagePositionPatient &&
    first.pixelSpacing &&
    middle?.imagePositionPatient;
  if (!hasGeometry) throw new NoVolumeGeometryError();

  const rowDirection = first.imageOrientationPatient.slice(0, 3);
  const columnDirection = first.imageOrientationPatient.slice(3, 6);
  const sliceDirection = cross(rowDirection, columnDirection);
  // How far the middle slice lies behind the first, along the way they face.
  const middleBehind = dot(
    subtract(first.imagePositionPatient, middle.imagePositionPatient),
    sliceDirection,
  );
  const between = Math.abs(middleBehind) / middleIndex;
  const sliceSpacing =
    between > 0
      ? between
      : first.spacingBetweenSlices || first.sliceThickness || 1;

  const ordered = middleBehind > 0 ? [...imageIds].reverse() : [...imageIds];
  const origin = planeOf(ordered[0])?.imagePositionPatient;
  if (!origin) throw new NoVolumeGeometryError();

  return {
    imageIds: ordered,
    dimensions: [first.columns, first.rows, imageIds.length],
    spacing: [first.pixelSpacing[1], first.pixelSpacing[0], sliceSpacing],
    origin: [...origin],
    direction: [...rowDirection, ...columnDirection, ...sliceDirection],
  };
}
