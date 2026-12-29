/**
 * The shaders of the Aurora fruit's graphics-card painter (auroraGl.js):
 * one pair for fills, one for lines, one for dots and one for a picture.
 *
 * Every place is in the canvas's own pixels, y down, as the 2D canvas counts
 * them. Every colour comes out multiplied by its alpha.
 */

/** The gradients' picture: one row of colours for each gradient. */
export const ATLAS_WIDTH = 128;
export const ATLAS_ROWS = 256;

const HEAD = `#version 300 es
precision highp float;
precision highp sampler2D;
`;

// A place in pixels, on the screen.
const ON_SCREEN = `
uniform vec2 uSize;
vec4 onScreen(vec2 pixel) {
  return vec4(pixel.x / uSize.x * 2.0 - 1.0, 1.0 - pixel.y / uSize.y * 2.0, 0.0, 1.0);
}
`;

// A paint's eight numbers, read by its row: its sort and gradient row, then
// what places it (auroraGl.js's gradients).
const READ_PAINT = `
uniform sampler2D uPaints;
flat out vec4 vPaint;
flat out vec4 vPlace;
void readPaint(float paint) {
  vPaint = texelFetch(uPaints, ivec2(0, int(paint)), 0);
  vPlace = texelFetch(uPaints, ivec2(1, int(paint)), 0);
}
`;

// The paint's colour at a pixel: a plain colour, or a gradient's colour from
// its row of the atlas. A straight gradient runs along a line, a round one
// out from its centre, a turning one round it.
const PAINT_COLOR = `
uniform sampler2D uAtlas;
flat in vec4 vPaint;
flat in vec4 vPlace;
vec4 paintColor(vec2 pixel) {
  if (vPaint.x < 0.5) return vec4(vPlace.rgb * vPlace.a, vPlace.a);
  vec2 from = pixel - vPaint.zw;
  float share;
  if (vPaint.x < 1.5) share = dot(from, vPlace.xy);
  else if (vPaint.x < 2.5) share = (length(from) - vPlace.x) * vPlace.y;
  else share = fract((atan(from.y, from.x) - vPlace.x) / 6.283185307);
  float across = (clamp(share, 0.0, 1.0) * ${ATLAS_WIDTH - 1}.0 + 0.5) / ${ATLAS_WIDTH}.0;
  vec4 color = texture(uAtlas, vec2(across, (vPaint.y + 0.5) / ${ATLAS_ROWS}.0));
  return vec4(color.rgb * color.a, color.a);
}
`;

// How much of a pixel a band reaching halfWidth each way covers, the pixel's
// middle being "away" from the band's middle. Right for a band thinner than
// a pixel too, which a hair-thin line of light is.
const COVERED = `
float covered(float halfWidth, float away) {
  return max(0.0, min(away + 0.5, halfWidth) - max(away - 0.5, -halfWidth));
}
`;

export const FILL_SHADERS = {
  vertex: `${HEAD}
layout(location = 0) in vec4 aCorner;
out vec2 vPixel;
flat out float vAlpha;
${ON_SCREEN}
${READ_PAINT}
void main() {
  readPaint(aCorner.z);
  vPixel = aCorner.xy;
  vAlpha = aCorner.w;
  gl_Position = onScreen(aCorner.xy);
}`,
  fragment: `${HEAD}
in vec2 vPixel;
flat in float vAlpha;
out vec4 color;
${PAINT_COLOR}
void main() {
  color = paintColor(vPixel) * vAlpha;
}`,
};

export const STROKE_SHADERS = {
  // One piece of a line, from aFrom to aTo, as a four-cornered patch wide
  // enough for all the line draws. aBefore and aAfter are its neighbours
  // along the line, where there are any (each point's third number says: 2
  // starts another line). Where the line goes on, the patch is cut along the
  // bend's middle, so that neighbours meet edge to edge and no pixel is in
  // two of them. At a line's end, and at a bend too sharp to cut that way,
  // it reaches round the point instead.
  vertex: `${HEAD}
layout(location = 0) in vec2 aBefore;
layout(location = 1) in vec3 aFrom;
layout(location = 2) in vec3 aTo;
layout(location = 3) in vec3 aAfter;
layout(location = 4) in vec4 aStyle;
layout(location = 5) in vec2 aKind;
out vec2 vPixel;
flat out vec4 vPiece;
flat out vec4 vAround;
flat out vec2 vHas;
flat out vec4 vLine;
flat out float vNumber;
${ON_SCREEN}
${READ_PAINT}
// How far the widest thing a line draws reaches, in half widths: itself, a
// strand's widest glow (none, one, nine copies), or a shadow's fading edge.
float reachOf(float kind) {
  if (kind < 0.5) return 1.0;
  if (kind < 1.5) return 5.0;
  if (kind < 2.5) return 7.5;
  if (kind < 3.5) return 15.5;
  return 3.2;
}
// A corner of the patch at "joint", one of the piece's two ends: "outward"
// is -1 at its start and 1 at its end, "other" the neighbour beyond it.
vec2 cornerAt(vec2 joint, vec2 other, float has, vec2 forward, float reach, float side, float outward) {
  vec2 sideways = vec2(-forward.y, forward.x);
  vec2 beyond = other - joint;
  float span = length(beyond);
  if (has > 0.5 && span > 1e-5) {
    // Which way the line runs on the neighbour, and half the bend's cosine.
    vec2 onward = beyond / span * outward;
    float halfTurn = sqrt(max(0.0, (1.0 + dot(onward, forward)) * 0.5));
    if (halfTurn > 0.3) {
      vec2 through = normalize(onward + forward);
      return joint + vec2(-through.y, through.x) * (reach / halfTurn) * side;
    }
  }
  return joint + forward * reach * outward + sideways * reach * side;
}
void main() {
  readPaint(aStyle.z);
  vPiece = vec4(aFrom.xy, aTo.xy);
  vAround = vec4(aBefore, aAfter.xy);
  vHas = vec2(aFrom.z < 1.5 ? 1.0 : 0.0, aAfter.z < 1.5 ? 1.0 : 0.0);
  vLine = vec4(aStyle.x, aStyle.y, aKind);
  vNumber = aStyle.w / 4096.0;
  // No line runs to a point that starts another, or that is only a neighbour.
  if (aTo.z > 0.5) {
    vPixel = vec2(0.0);
    gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
    return;
  }
  vec2 along = aTo.xy - aFrom.xy;
  float span = length(along);
  vec2 forward = span > 1e-5 ? along / span : vec2(1.0, 0.0);
  float reach = aStyle.x * reachOf(aKind.x) + 1.0;
  float side = float(gl_VertexID >> 1) * 2.0 - 1.0;
  vec2 pixel = (gl_VertexID & 1) == 0
    ? cornerAt(aFrom.xy, aBefore, vHas.x, forward, reach, side, -1.0)
    : cornerAt(aTo.xy, aAfter.xy, vHas.y, forward, reach, side, 1.0);
  vPixel = pixel;
  gl_Position = onScreen(pixel);
}`,
  fragment: `${HEAD}
in vec2 vPixel;
flat in vec4 vPiece;
flat in vec4 vAround;
flat in vec2 vHas;
flat in vec4 vLine;
flat in float vNumber;
out vec4 color;
${PAINT_COLOR}
${COVERED}
float awayFrom(vec2 from, vec2 to) {
  vec2 along = to - from;
  float lengthSquared = dot(along, along);
  float share = lengthSquared > 1e-8
    ? clamp(dot(vPixel - from, along) / lengthSquared, 0.0, 1.0)
    : 0.0;
  return distance(vPixel, from + along * share);
}
// A strand's three lines and its glow, added up as the 2D canvas adds them
// one over the other: each as wide and as bright as auroraScene's strandOf
// draws it.
float strandLight(float halfWidth, float away, float alpha, float boost, float kind) {
  float light = clamp(alpha, 0.0, 1.0) * covered(halfWidth, away)
    + clamp(alpha * 0.21 * boost, 0.0, 1.0) * covered(halfWidth * 2.5, away)
    + clamp(alpha * 0.067 * boost, 0.0, 1.0) * covered(halfWidth * 5.0, away);
  if (kind < 1.5) return light;
  if (kind < 2.5) {
    return light + clamp(alpha * 0.2 * boost, 0.0, 1.0) * covered(halfWidth * 7.5, away);
  }
  for (int copy = 2; copy <= 10; copy++) {
    float k = float(copy);
    light += clamp(alpha * 0.103 * boost * exp(-0.048 * k * k), 0.0, 1.0)
      * covered(halfWidth * k * 1.55, away);
  }
  return light;
}
// The edge of a blurred shape: half its colour on the edge, fading out
// over the blur (the tail of a bell curve "spread" wide).
float shadowEdge(float spread, float away) {
  float x = away / (spread * 1.41421356);
  float tail = 1.0 + x * (0.278393 + x * (0.230389 + x * (0.000972 + x * 0.078108)));
  tail *= tail;
  return 0.5 / (tail * tail);
}
void main() {
  // As far as the nearest of this piece and its two neighbours, so the line
  // rounds its bends and ends as one thing.
  float away = awayFrom(vPiece.xy, vPiece.zw);
  if (vHas.x > 0.5) away = min(away, awayFrom(vAround.xy, vPiece.xy));
  if (vHas.y > 0.5) away = min(away, awayFrom(vPiece.zw, vAround.zw));
  float light;
  if (vLine.z < 0.5) light = vLine.y * covered(vLine.x, away);
  else if (vLine.z < 3.5) light = strandLight(vLine.x, away, vLine.y, vLine.w, vLine.z);
  else light = vLine.y * shadowEdge(vLine.x, away);
  if (light <= 0.0) discard;
  // The line's own number, so its other pieces leave this pixel alone.
  gl_FragDepth = vNumber;
  color = paintColor(vPixel) * light;
}`,
};

export const DOT_SHADERS = {
  vertex: `${HEAD}
layout(location = 0) in vec4 aDot;
layout(location = 1) in float aAlpha;
out vec2 vPixel;
flat out vec4 vDot;
${ON_SCREEN}
${READ_PAINT}
void main() {
  readPaint(aDot.w);
  vDot = vec4(aDot.xyz, aAlpha);
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;
  vec2 pixel = aDot.xy + corner * (aDot.z + 1.0);
  vPixel = pixel;
  gl_Position = onScreen(pixel);
}`,
  fragment: `${HEAD}
in vec2 vPixel;
flat in vec4 vDot;
out vec4 color;
${PAINT_COLOR}
${COVERED}
void main() {
  // A dot smaller than a pixel covers its own area of one, not its width.
  float light = vDot.w * covered(vDot.z, distance(vPixel, vDot.xy))
    * min(1.0, vDot.z * 1.5707963);
  if (light <= 0.0) discard;
  color = paintColor(vPixel) * light;
}`,
};

export const IMAGE_SHADERS = {
  vertex: `${HEAD}
uniform vec4 uBox;
out vec2 vAcross;
${ON_SCREEN}
void main() {
  vAcross = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  gl_Position = onScreen(uBox.xy + vAcross * uBox.zw);
}`,
  fragment: `${HEAD}
uniform sampler2D uPicture;
uniform float uAlpha;
in vec2 vAcross;
out vec4 color;
void main() {
  color = texture(uPicture, vAcross) * uAlpha;
}`,
};

// The glass body: the plum's surface itself, each of its points lit as
// auroraGlass.js lights it on a 2D canvas (the lights and their strengths are
// that file's, which has them from the curator's Aurora Studio page). The
// nearer side hides the farther by depth.
export const MESH_SHADERS = {
  vertex: `${HEAD}
layout(location = 0) in vec3 aPlace;
layout(location = 1) in vec3 aNormal;
uniform mat3 uTurn;
uniform vec2 uCentre;
uniform float uScale;
uniform float uTime;
uniform float uShine;
uniform vec3 uPrimary;
uniform vec3 uMid;
uniform vec3 uAccent;
out vec3 vColor;
${ON_SCREEN}
float square(float value) {
  return value * value;
}
void main() {
  vec3 turned = uTurn * aPlace;
  vec3 normal = normalize(uTurn * aNormal);
  float nx = normal.x;
  float ny = normal.y;
  float facing = max(0.0, normal.z);
  float sway = 0.034 * sin(0.67 * uTime);
  float rim = 1.0 - facing;
  float rim3 = rim * rim * rim;
  float keyLight = exp(-4.0 * square(nx + 0.46) - 6.0 * square(ny - 0.69));
  float bounce = exp(-5.0 * square(nx - 0.43) - 8.0 * square(ny + 0.77));
  float sideLight = exp(-18.0 * square(nx - 0.86) - 4.0 * square(ny - 0.3));
  float streak = exp(
    -square((nx + 0.47 - sway + 0.31 * (ny - 0.56)) / 0.21)
    - square((ny - 0.56) / 0.076)) * facing;
  float crown = exp(-square((ny - 0.74 + 0.5 * nx * nx) / 0.15)) * facing;
  float lowLight = exp(-6.0 * square(nx + 0.63) - 8.0 * square(ny + 0.53));
  float band = exp(-square((facing - 0.29) / 0.118)) * (0.36 + 0.62 * square(ny));
  float ripple = 0.46 + 0.52 * sin(4.2 * ny + 2.1 * nx + 0.7 + 0.2 * sin(uTime * 0.52));
  float primaryShare = keyLight * 0.87 + rim3 * (0.27 + ripple * 0.74) + band * 0.55;
  float shimmer = exp(
    -square((facing - 0.47 - 0.11 * sin(4.0 * nx - 3.0 * ny + uTime * 0.4)) / 0.105))
    * (0.63 + 0.37 * cos(6.0 * ny + 2.0 * nx));
  float highlight = exp(
    -square((nx + 0.72 - 0.15 * ny - 0.23 * ny * ny + sway) / 0.041)
    - square((ny - 0.41) / 0.282)) * facing * 109.0
    + streak * 74.0 + crown * 47.0;
  float stemShade = 1.0
    - 0.58 * exp(-21.0 * (aPlace.x * aPlace.x + aPlace.z * aPlace.z)) * max(0.0, aPlace.y);
  float primaryAmount = 117.0 * primaryShare + shimmer * (14.0 + 37.0 * ripple) + 29.0 * bounce;
  float accentAmount = 50.0 * lowLight + 64.0 * sideLight + 16.0 * bounce
    + rim3 * 65.0 * (1.0 - ripple);
  float midAmount = 38.0 + 50.0 * rim + 36.0 * keyLight + 19.0 * bounce
    + shimmer * 19.0 + 15.0 * band;
  float white = (highlight + rim3 * 29.0) * uShine + 2.0;
  vColor = (white + primaryAmount * uPrimary + accentAmount * uAccent + midAmount * uMid)
    * stemShade / 255.0;
  vec4 place = onScreen(uCentre + vec2(turned.x, -turned.y) * uScale);
  gl_Position = vec4(place.xy, clamp(turned.z * 0.4, -0.99, 0.99), 1.0);
}`,
  fragment: `${HEAD}
uniform float uAlpha;
in vec3 vColor;
out vec4 color;
void main() {
  color = vec4(clamp(vColor, 0.0, 1.0), 1.0) * uAlpha;
}`,
};
