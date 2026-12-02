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

const ALL_OUTSIDE = 0;
const ALL_INSIDE = 255;
const NO_POINT = -1;
// Layers of cubes worked through between two chances for the page to respond.
const LAYERS_PER_TURN = 16;

const letThePageRespond = () =>
  new Promise((resolve) => setTimeout(resolve, 0));

// Which of a cube's corners are inside, as one bit each.
function cornersInside(voxels, [sizeX, sizeY], x, y, z) {
  let inside = 0;
  for (let corner = 0; corner < 8; corner += 1) {
    const [dx, dy, dz] = CORNERS[corner];
    const at = (z + dz) * sizeY * sizeX + (y + dy) * sizeX + (x + dx);
    if (voxels[at]) inside |= 1 << corner;
  }
  return inside;
}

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

// A square as two triangles, turned to face the outside.
function addSquare(polys, [a, b, c, d], facesForward) {
  if (facesForward) polys.push(3, a, b, c, 3, a, c, d);
  else polys.push(3, a, c, b, 3, a, d, c);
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
 * @returns {Promise<{ points: Float32Array, polys: Uint32Array }>} The
 *   points in the patient, and the triangles as vtk.js lists cells: 3 and
 *   then a triangle's three points, over and over. Empty for a block with
 *   nothing inside.
 */
export async function surfaceOfBlock(voxels, size, place) {
  const [sizeX, sizeY, sizeZ] = size;
  const cubesX = sizeX - 1;
  const cubesY = sizeY - 1;
  const points = [];
  const polys = [];
  // The number of each cube's point, for this layer of cubes and the last.
  let below = new Int32Array(cubesX * cubesY).fill(NO_POINT);
  let here = new Int32Array(cubesX * cubesY).fill(NO_POINT);

  const { origin, spacing, direction } = place;
  const addPoint = (x, y, z) => {
    const steps = [x * spacing[0], y * spacing[1], z * spacing[2]];
    for (let axis = 0; axis < 3; axis += 1) {
      points.push(
        origin[axis] +
          steps[0] * direction[axis] +
          steps[1] * direction[3 + axis] +
          steps[2] * direction[6 + axis],
      );
    }
    return points.length / 3 - 1;
  };

  for (let z = 0; z < sizeZ - 1; z += 1) {
    here.fill(NO_POINT);
    for (let y = 0; y < cubesY; y += 1) {
      for (let x = 0; x < cubesX; x += 1) {
        const inside = cornersInside(voxels, size, x, y, z);
        if (inside === ALL_OUTSIDE || inside === ALL_INSIDE) continue;
        const [stepX, stepY, stepZ] = pointInCube(inside);
        const cube = y * cubesX + x;
        here[cube] = addPoint(x + stepX, y + stepY, z + stepZ);

        // The three edges that leave this cube's lowest corner: each one
        // crossed is a square between the four cubes around it.
        const lowestInside = (inside & 1) === 1;
        const alongColumns = ((inside >> 1) & 1) === 1;
        const alongRows = ((inside >> 2) & 1) === 1;
        const alongSlices = ((inside >> 4) & 1) === 1;
        if (lowestInside !== alongColumns && y > 0 && z > 0) {
          addSquare(
            polys,
            [
              below[cube - cubesX],
              below[cube],
              here[cube],
              here[cube - cubesX],
            ],
            lowestInside,
          );
        }
        if (lowestInside !== alongRows && x > 0 && z > 0) {
          addSquare(
            polys,
            [below[cube - 1], here[cube - 1], here[cube], below[cube]],
            lowestInside,
          );
        }
        if (lowestInside !== alongSlices && x > 0 && y > 0) {
          addSquare(
            polys,
            [
              here[cube - cubesX - 1],
              here[cube - cubesX],
              here[cube],
              here[cube - 1],
            ],
            lowestInside,
          );
        }
      }
    }
    [below, here] = [here, below];
    if (z % LAYERS_PER_TURN === LAYERS_PER_TURN - 1) await letThePageRespond();
  }
  return { points: Float32Array.from(points), polys: Uint32Array.from(polys) };
}
