/**
 * The Aurora fruit's glass: its surface shaded by soft studio lights in the
 * palette's colours, drawn triangle by triangle into a small picture that is
 * then laid inside the fruit's outline.
 *
 * Ported from the curator's Aurora Studio page; the light positions and
 * strengths are that page's.
 */

const { PI, sin, cos, sqrt, exp, max, min, ceil, floor } = Math;

// The picture covers this many of the fruit's units, centred on the fruit.
export const GLASS_SPAN = 2.27;

const square = (value) => value * value;

/**
 * The surface normal at every vertex of a `rows` x `columns` mesh of
 * `shape(down, around)`, found from tiny steps either way.
 */
export function meshNormals(shape, rows, columns) {
  const rowLength = columns + 1;
  const normals = new Float32Array(rowLength * (rows + 1) * 3);
  const step = 3e-4;
  for (let row = 0; row <= rows; row++) {
    for (let column = 0; column <= columns; column++) {
      const around = (column * 2 * PI) / columns;
      const down = max(0.001, min(PI - 0.001, (row * PI) / rows));
      const left = shape(down, around - step);
      const right = shape(down, around + step);
      const above = shape(down - step, around);
      const below = shape(down + step, around);
      const [ax, ay, az] = right.map((value, i) => value - left[i]);
      const [bx, by, bz] = above.map((value, i) => value - below[i]);
      const nx = ay * bz - az * by;
      const ny = az * bx - ax * bz;
      const nz = ax * by - ay * bx;
      const inverse = 1 / sqrt(nx * nx + ny * ny + nz * nz);
      normals.set(
        [nx * inverse, ny * inverse, nz * inverse],
        3 * (row * rowLength + column),
      );
    }
  }
  return normals;
}

/**
 * The colour of one vertex, in 0-255 per channel, from its turned normal
 * (nx, ny, facing) and its place on the fruit (for the shade at the stem).
 */
function shadeVertex(out, at, normal, place, time, sway, glass, shine) {
  const [nx, ny, facing] = normal;
  const [primary, mid, accent] = glass;
  const rim = 1 - facing;
  const rim3 = rim ** 3;
  const keyLight = exp(-4 * square(nx + 0.46) - 6 * square(ny - 0.69));
  const bounce = exp(-5 * square(nx - 0.43) - 8 * square(ny + 0.77));
  const sideLight = exp(-18 * square(nx - 0.86) - 4 * square(ny - 0.3));
  const streak =
    exp(
      -square((nx + 0.47 - sway + 0.31 * (ny - 0.56)) / 0.21) -
        square((ny - 0.56) / 0.076),
    ) * facing;
  const crown =
    exp(-square((ny - 0.74 + 0.5 * nx * nx) / 0.15)) * max(0, facing);
  const lowLight = exp(-6 * square(nx + 0.63) - 8 * square(ny + 0.53));
  const band =
    exp(-square((facing - 0.29) / 0.118)) * (0.36 + 0.62 * square(ny));
  const ripple =
    0.46 + 0.52 * sin(4.2 * ny + 2.1 * nx + 0.7 + 0.2 * sin(time * 0.52));
  const primaryShare =
    keyLight * 0.87 + rim3 * (0.27 + ripple * 0.74) + band * 0.55;
  const shimmer =
    exp(
      -square(
        (facing - 0.47 - 0.11 * sin(4 * nx - 3 * ny + time * 0.4)) / 0.105,
      ),
    ) *
    (0.63 + 0.37 * cos(6 * ny + 2 * nx));
  const highlight =
    exp(
      -square((nx + 0.72 - 0.15 * ny - 0.23 * ny * ny + sway) / 0.041) -
        square((ny - 0.41) / 0.282),
    ) *
      facing *
      109 +
    streak * 74 +
    crown * 47;
  const [x, y, z] = place;
  const stemShade = 1 - 0.58 * exp(-21 * (x * x + z * z)) * max(0, y);
  const primaryAmount =
    117 * primaryShare + shimmer * (14 + 37 * ripple) + 29 * bounce;
  const accentAmount =
    50 * lowLight + 64 * sideLight + 16 * bounce + rim3 * 65 * (1 - ripple);
  const midAmount =
    38 + 50 * rim + 36 * keyLight + 19 * bounce + shimmer * 19 + 15 * band;
  const white = (highlight + rim3 * 29) * shine + 2;
  for (let channel = 0; channel < 3; channel++) {
    out[at + channel] =
      (white +
        primaryAmount * primary[channel] +
        accentAmount * accent[channel] +
        midAmount * mid[channel]) *
      stemShade;
  }
}

/**
 * A painter for the glass, `resolution` pixels square, over the mesh
 * (`positions` and `normals` of a `rows` x `columns` grid).
 *
 * @returns {(g: CanvasRenderingContext2D, matrix: number[], x: number,
 *   y: number, time: number, glass: number[][], shine?: number) => void}
 *   Draws the glass of the fruit turned by `matrix` (its body's matrixWorld
 *   elements), centred on (x, y) in the canvas's current units, its
 *   reflections at `shine` (1 as the page drew them). Its `again(g, x, y)`
 *   lays the same picture once more without shading it again.
 */
export function createGlassPainter(mesh, resolution) {
  const { rows, columns, positions, normals } = mesh;
  const rowLength = columns + 1;
  const vertexCount = rowLength * (rows + 1);
  // Per vertex: x and y in pixels, depth, then red, green and blue.
  const projected = new Float32Array(vertexCount * 6);
  // The picture the glass is shaded on, opened by the first frame that asks
  // for it. The graphics card's painter never does: it lights the surface
  // itself, and in its worker (aurora.worker) there is no page to make a
  // canvas on.
  let canvas = null;
  let context = null;
  let image = null;
  let pixels = null;
  let depth = null;

  function openPicture() {
    canvas = document.createElement("canvas");
    canvas.width = resolution;
    canvas.height = resolution;
    context = canvas.getContext("2d");
    image = context.createImageData(resolution, resolution);
    pixels = image.data;
    depth = new Float32Array(resolution * resolution);
  }
  const pixelsPerUnit = resolution / GLASS_SPAN;
  const normal = [0, 0, 0];
  const place = [0, 0, 0];

  function fillTriangle(a, b, c) {
    const p = projected;
    const ax = p[a];
    const ay = p[a + 1];
    const bx = p[b] - ax;
    const by = p[b + 1] - ay;
    const cx = p[c] - ax;
    const cy = p[c + 1] - ay;
    const area = bx * cy - by * cx;
    if (area <= 1e-5) return;
    const inverse = 1 / area;
    const left = max(0, ceil(ax + min(0, bx, cx)));
    const right = min(resolution - 1, floor(ax + max(0, bx, cx)));
    const top = max(0, ceil(ay + min(0, by, cy)));
    const bottom = min(resolution - 1, floor(ay + max(0, by, cy)));
    for (let py = top; py <= bottom; py++) {
      let u = ((left - ax) * cy - (py - ay) * cx) * inverse;
      let v = ((py - ay) * bx - (left - ax) * by) * inverse;
      for (
        let px = left;
        px <= right;
        px++, u += cy * inverse, v -= by * inverse
      ) {
        if (u < -2e-5 || v < -2e-5 || u + v > 1.00002) continue;
        const w = 1 - u - v;
        const index = py * resolution + px;
        const z = w * p[a + 2] + u * p[b + 2] + v * p[c + 2];
        if (z < depth[index]) continue;
        depth[index] = z;
        const o = index * 4;
        pixels[o] = w * p[a + 3] + u * p[b + 3] + v * p[c + 3];
        pixels[o + 1] = w * p[a + 4] + u * p[b + 4] + v * p[c + 4];
        pixels[o + 2] = w * p[a + 5] + u * p[b + 5] + v * p[c + 5];
        pixels[o + 3] = 255;
      }
    }
  }

  function projectAndShade(m, time, glass, shine) {
    const sway = 0.034 * sin(0.67 * time);
    for (let i = 0; i < vertexCount; i++) {
      const p3 = 3 * i;
      const p6 = 6 * i;
      const x = positions[p3];
      const y = positions[p3 + 1];
      const z = positions[p3 + 2];
      projected[p6] =
        resolution * 0.5 +
        (m[0] * x + m[4] * y + m[8] * z) * pixelsPerUnit -
        0.5;
      projected[p6 + 1] =
        resolution * 0.5 -
        (m[1] * x + m[5] * y + m[9] * z) * pixelsPerUnit -
        0.5;
      projected[p6 + 2] = m[2] * x + m[6] * y + m[10] * z;
      const nx = normals[p3];
      const ny = normals[p3 + 1];
      const nz = normals[p3 + 2];
      const tx = m[0] * nx + m[4] * ny + m[8] * nz;
      const ty = m[1] * nx + m[5] * ny + m[9] * nz;
      const tz = m[2] * nx + m[6] * ny + m[10] * nz;
      // Turned well away: hidden behind the front, so it keeps its old colour.
      if (tz < -0.26) continue;
      const inverse = 1 / sqrt(tx * tx + ty * ty + tz * tz);
      normal[0] = tx * inverse;
      normal[1] = ty * inverse;
      normal[2] = max(0, tz * inverse);
      place[0] = x;
      place[1] = y;
      place[2] = z;
      shadeVertex(projected, p6 + 3, normal, place, time, sway, glass, shine);
    }
  }

  // What the glass was last lit with, for the graphics-card painter
  // (auroraGl), which lights the surface itself instead of this picture.
  let lit = null;

  /** Lays the last glass picture again, centred on (x, y). */
  function layGlass(g, x, y) {
    if (g.drawMesh) {
      if (lit) {
        g.drawMesh(mesh, lit.matrix, x, y, lit.time, lit.glass, lit.shine);
      }
      return;
    }
    // No picture yet: the graphics card painted every frame so far.
    if (!canvas) return;
    g.drawImage(
      canvas,
      x - GLASS_SPAN / 2,
      y - GLASS_SPAN / 2,
      GLASS_SPAN,
      GLASS_SPAN,
    );
  }

  function paintGlass(g, matrix, x, y, time, glass, shine = 1) {
    if (g.drawMesh) {
      lit = { matrix: Array.from(matrix), time, glass, shine };
      layGlass(g, x, y);
      return;
    }
    if (!canvas) openPicture();
    projectAndShade(matrix, time, glass, shine);
    pixels.fill(0);
    depth.fill(-10);
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const a = (row * rowLength + column) * 6;
        const below = a + rowLength * 6;
        fillTriangle(a, a + 6, below);
        fillTriangle(below, a + 6, below + 6);
      }
    }
    context.putImageData(image, 0, 0);
    layGlass(g, x, y);
  }
  paintGlass.again = layGlass;
  return paintGlass;
}
