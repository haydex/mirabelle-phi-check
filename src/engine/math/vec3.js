/**
 * Three-number vectors for the native 3D pane: plain arrays, never changed in
 * place.
 */

export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

export const subtract = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

export const scale = (a, factor) => [
  a[0] * factor,
  a[1] * factor,
  a[2] * factor,
];

/** `a` plus `factor` times `b`. */
export const addScaled = (a, b, factor) => [
  a[0] + b[0] * factor,
  a[1] + b[1] * factor,
  a[2] + b[2] * factor,
];

export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

export const lengthOf = (a) => Math.hypot(a[0], a[1], a[2]);

/** The same direction at length 1, or zeros for a vector with no length. */
export function normalize(a) {
  const length = lengthOf(a);
  return length > 0 ? scale(a, 1 / length) : [0, 0, 0];
}

/**
 * `vector` turned by `radians` about `axis` (length 1), anticlockwise seen
 * from the axis's tip: the same way gl-matrix turns, which Cornerstone's
 * rotate tool uses.
 */
export function turnAbout(vector, axis, radians) {
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const across = cross(axis, vector);
  const along = dot(axis, vector) * (1 - cos);
  return vector.map(
    (value, i) => value * cos + across[i] * sin + axis[i] * along,
  );
}
