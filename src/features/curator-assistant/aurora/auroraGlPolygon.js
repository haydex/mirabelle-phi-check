/**
 * Cuts a flat shape into triangles, for the graphics-card painter
 * (auroraGl.js): the graphics card fills triangles, nothing else.
 *
 * Most of the fruit's shapes can be seen whole from their middle (its body's
 * outline, a round lens), and are cut like a cake from there. The rest are
 * cut ear by ear.
 */

const cross = (o, a, b) =>
  (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

function middleOf(points) {
  let x = 0;
  let y = 0;
  for (const point of points) {
    x += point[0];
    y += point[1];
  }
  return [x / points.length, y / points.length];
}

/** Whether every edge of the shape turns the same way round `middle`. */
function seenWholeFrom(middle, points) {
  let turn = 0;
  for (let k = 0; k < points.length; k++) {
    const side = cross(middle, points[k], points[(k + 1) % points.length]);
    if (side === 0) continue;
    if (turn !== 0 && side > 0 !== turn > 0) return false;
    turn = side;
  }
  return true;
}

/** Triangles from the middle to each edge; the middle is one past the last. */
function cake(count) {
  const triangles = new Array(count * 3);
  for (let k = 0; k < count; k++) {
    triangles[3 * k] = count;
    triangles[3 * k + 1] = k;
    triangles[3 * k + 2] = (k + 1) % count;
  }
  return triangles;
}

function twiceArea(points) {
  let area = 0;
  for (let k = 0; k < points.length; k++) {
    const next = points[(k + 1) % points.length];
    area += points[k][0] * next[1] - next[0] * points[k][1];
  }
  return area;
}

function holdsAnotherCorner(points, next, a, b, c, way) {
  for (let k = next[c]; k !== a; k = next[k]) {
    const point = points[k];
    if (
      cross(points[a], points[b], point) * way >= 0 &&
      cross(points[b], points[c], point) * way >= 0 &&
      cross(points[c], points[a], point) * way >= 0
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Cuts off one corner after another that sticks out and holds no other
 * corner. A shape that crosses itself leaves corners it can't cut; those are
 * cut anyway, so every point is used and the cutting always ends.
 */
function ears(points) {
  const count = points.length;
  const way = twiceArea(points) < 0 ? -1 : 1;
  const next = Array.from({ length: count }, (_, k) => (k + 1) % count);
  const before = Array.from(
    { length: count },
    (_, k) => (k + count - 1) % count,
  );
  const triangles = [];
  let left = count;
  let corner = 0;
  let passed = 0;
  while (left > 3) {
    const a = before[corner];
    const c = next[corner];
    const sticksOut = cross(points[a], points[corner], points[c]) * way > 0;
    const isEar =
      sticksOut && !holdsAnotherCorner(points, next, a, corner, c, way);
    if (isEar || passed > left) {
      triangles.push(a, corner, c);
      next[a] = c;
      before[c] = a;
      left -= 1;
      passed = 0;
      corner = c;
    } else {
      passed += 1;
      corner = c;
    }
  }
  triangles.push(before[corner], corner, next[corner]);
  return triangles;
}

const cut = new WeakMap();

/**
 * @param {number[][]} points - The shape's corners, [x, y] each, in order.
 * @returns {{ middle: number[] | null, triangles: number[] }} Corners three
 *   by three, as places in `points`; with a `middle`, that point comes one
 *   past the last corner. Kept for the list, so a shape filled and clipped
 *   to in one frame is cut once.
 */
export function polygonTriangles(points) {
  const known = cut.get(points);
  if (known) return known;
  let result;
  if (points.length === 3) {
    result = { middle: null, triangles: [0, 1, 2] };
  } else {
    const middle = middleOf(points);
    result = seenWholeFrom(middle, points)
      ? { middle, triangles: cake(points.length) }
      : { middle: null, triangles: ears(points) };
  }
  cut.set(points, result);
  return result;
}
