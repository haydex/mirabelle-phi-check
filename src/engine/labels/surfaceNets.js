/**
 * The surface of a block of voxels that are each inside a shape or outside
 * it, as points and triangles: the 3D shape of one segment of a SEG, for
 * the exams Mirabelle's own engine shows. (Cornerstone sends the block to a
 * converter of its own.)
 *
 * The method is "surface nets". Think of the voxels' centres as the corners
 * of small cubes. Every cube with corners both inside and outside gets one
 * point, placed in the middle of where the surface crosses the cube's
 * edges. Wherever two neighbouring voxels differ, the four cubes that share
 * the edge between them are joined into a square, facing outwards. The
 * result is a closed, slightly rounded skin around the voxels.
 *
 * The block has to have a layer of outside voxels all round, so that every
 * crossing has its four cubes.
 *
 * A large block takes a moment, and nothing here pauses for the page: the
 * page hands its blocks to a worker (surfaceBuilder.js).
 */

// A cube's eight corners, as steps from its lowest one.
const CORNERS = Object.freeze([
  [0, 0, 0],
  [1, 0, 0],
  [0, 1, 0],
  [1, 1, 0],
  [0, 0, 1],
  [1, 0, 1],
  [0, 1, 1],
  [1, 1, 1],
]);

// A cube's twelve edges, as pairs of its corners.
const EDGES = Object.freeze([
  [0, 1],
  [2, 3],
  [4, 5],
  [6, 7],
  [0, 2],
  [1, 3],
  [4, 6],
  [5, 7],
  [0, 4],
  [1, 5],
  [2, 6],
  [3, 7],
]);

// Which of a cube's corners are inside, as one bit each.
const ALL_OUTSIDE = 0;
const ALL_INSIDE = 255;
const NO_POINT = -1;
// Room for this many points and triangles to start with. It doubles as it
// fills.
const FIRST_ROOM = 4096;

// Where a cube's point goes: the middle of the crossings on its edges, as
// steps from its lowest corner.
function pointInCube(inside) {
  const sum = [0, 0, 0];
  let crossings = 0;
  for (const [from, to] of EDGES) {
    const fromInside = (inside >> from) & 1;
    const toInside = (inside >> to) & 1;
    if (fromInside === toInside) continue;
    crossings += 1;
    for (let axis = 0; axis < 3; axis += 1) {
      sum[axis] += (CORNERS[from][axis] + CORNERS[to][axis]) / 2;
    }
  }
  return sum.map((total) => total / crossings);
}

// The same for each of the ways a cube's corners can be inside, three steps
// each, worked out once.
const POINT_IN_CUBE = new Float64Array(256 * 3);
for (let inside = ALL_OUTSIDE + 1; inside < ALL_INSIDE; inside += 1) {
  POINT_IN_CUBE.set(pointInCube(inside), inside * 3);
}

// The array itself if it has room for that many numbers, or a larger one
// holding what it held.
function withRoomFor(array, needed) {
  if (needed <= array.length) return array;
  const larger = new array.constructor(Math.max(needed, array.length * 2));
  larger.set(array);
  return larger;
}

// Which voxels of one column are inside, of the four rows of voxels a row of
// cubes lies between: the bits of a cube's four corners on its low side.
function insideAcross(voxels, row00, row10, row01, row11, x) {
  return (
    (voxels[row00 + x] ? 1 : 0) |
    (voxels[row10 + x] ? 4 : 0) |
    (voxels[row01 + x] ? 16 : 0) |
    (voxels[row11 + x] ? 64 : 0)
  );
}

/**
 * One normal per point, averaged over the triangles that meet there, so the
 * shape is shaded as a smooth surface instead of as its separate triangles.
 */
function pointNormals(points, triangles) {
  const normals = new Float32Array(points.length);
  for (let corner = 0; corner < triangles.length; corner += 3) {
    const a = triangles[corner] * 3;
    const b = triangles[corner + 1] * 3;
    const c = triangles[corner + 2] * 3;
    const abX = points[b] - points[a];
    const abY = points[b + 1] - points[a + 1];
    const abZ = points[b + 2] - points[a + 2];
    const acX = points[c] - points[a];
    const acY = points[c + 1] - points[a + 1];
    const acZ = points[c + 2] - points[a + 2];
    const normalX = abY * acZ - abZ * acY;
    const normalY = abZ * acX - abX * acZ;
    const normalZ = abX * acY - abY * acX;
    normals[a] += normalX;
    normals[a + 1] += normalY;
    normals[a + 2] += normalZ;
    normals[b] += normalX;
    normals[b + 1] += normalY;
    normals[b + 2] += normalZ;
    normals[c] += normalX;
    normals[c + 1] += normalY;
    normals[c + 2] += normalZ;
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

/**
 * @param {Uint8Array} voxels The block: 1 (or more) inside, 0 outside,
 *   column by column, row by row, slice by slice.
 * @param {number[]} size Its voxels along each axis.
 * @param {object} place Where the block lies in the patient.
 * @param {number[]} place.origin Its first voxel's centre.
 * @param {number[]} place.spacing A voxel's size, in millimetres.
 * @param {ArrayLike<number>} place.direction Nine numbers: the direction
 *   the columns, the rows and the slices run in.
 * @returns {{ points: Float32Array, triangles: Uint32Array,
 *   normals: Float32Array }} The points in the patient, the triangles as
 *   three point numbers each, and a normal for each point. Each is an array
 *   of its own, the size of what it holds. Empty for a block with nothing
 *   inside.
 */
export function surfaceOfBlock(voxels, size, place) {
  const [sizeX, sizeY, sizeZ] = size;
  const cubesX = sizeX - 1;
  const cubesY = sizeY - 1;
  const layer = sizeX * sizeY;
  let points = new Float32Array(FIRST_ROOM * 3);
  let pointCount = 0;
  let triangles = new Uint32Array(FIRST_ROOM * 3);
  let cornerCount = 0;
  // The number of each cube's point, for this layer of cubes and the last.
  let below = new Int32Array(cubesX * cubesY).fill(NO_POINT);
  let here = new Int32Array(cubesX * cubesY).fill(NO_POINT);

  const { origin, spacing, direction } = place;
  const addPoint = (x, y, z) => {
    points = withRoomFor(points, (pointCount + 1) * 3);
    const alongColumns = x * spacing[0];
    const alongRows = y * spacing[1];
    const alongSlices = z * spacing[2];
    for (let axis = 0; axis < 3; axis += 1) {
      points[pointCount * 3 + axis] =
        origin[axis] +
        alongColumns * direction[axis] +
        alongRows * direction[3 + axis] +
        alongSlices * direction[6 + axis];
    }
    pointCount += 1;
    return pointCount - 1;
  };

  // A square as two triangles, turned to face the outside.
  const addSquare = (a, b, c, d, facesForward) => {
    triangles = withRoomFor(triangles, cornerCount + 6);
    triangles[cornerCount] = a;
    triangles[cornerCount + 1] = facesForward ? b : c;
    triangles[cornerCount + 2] = facesForward ? c : b;
    triangles[cornerCount + 3] = a;
    triangles[cornerCount + 4] = facesForward ? c : d;
    triangles[cornerCount + 5] = facesForward ? d : c;
    cornerCount += 6;
  };

  for (let z = 0; z < sizeZ - 1; z += 1) {
    here.fill(NO_POINT);
    for (let y = 0; y < cubesY; y += 1) {
      // The four rows of voxels this row of cubes lies between.
      const row00 = z * layer + y * sizeX;
      const row10 = row00 + sizeX;
      const row01 = row00 + layer;
      const row11 = row01 + sizeX;
      let lowSide = insideAcross(voxels, row00, row10, row01, row11, 0);
      for (let x = 0; x < cubesX; x += 1) {
        const highSide = insideAcross(
          voxels,
          row00,
          row10,
          row01,
          row11,
          x + 1,
        );
        const inside = lowSide | (highSide << 1);
        lowSide = highSide;
        if (inside === ALL_OUTSIDE || inside === ALL_INSIDE) continue;
        const cube = y * cubesX + x;
        here[cube] = addPoint(
          x + POINT_IN_CUBE[inside * 3],
          y + POINT_IN_CUBE[inside * 3 + 1],
          z + POINT_IN_CUBE[inside * 3 + 2],
        );

        // The three edges that leave this cube's lowest corner: each one
        // crossed is a square between the four cubes around it.
        const lowestInside = (inside & 1) === 1;
        const alongColumns = ((inside >> 1) & 1) === 1;
        const alongRows = ((inside >> 2) & 1) === 1;
        const alongSlices = ((inside >> 4) & 1) === 1;
        if (lowestInside !== alongColumns && y > 0 && z > 0) {
          addSquare(
            below[cube - cubesX],
            below[cube],
            here[cube],
            here[cube - cubesX],
            lowestInside,
          );
        }
        if (lowestInside !== alongRows && x > 0 && z > 0) {
          addSquare(
            below[cube - 1],
            here[cube - 1],
            here[cube],
            below[cube],
            lowestInside,
          );
        }
        if (lowestInside !== alongSlices && x > 0 && y > 0) {
          addSquare(
            here[cube - cubesX - 1],
            here[cube - cubesX],
            here[cube],
            here[cube - 1],
            lowestInside,
          );
        }
      }
    }
    [below, here] = [here, below];
  }

  points = points.slice(0, pointCount * 3);
  triangles = triangles.slice(0, cornerCount);
  return { points, triangles, normals: pointNormals(points, triangles) };
}
