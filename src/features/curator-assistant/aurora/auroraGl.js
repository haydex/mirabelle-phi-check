/**
 * The Aurora fruit painted on the graphics card.
 *
 * A 2D canvas takes each of her lines, sheets and dots as a draw of its own,
 * about two thousand a frame, and a slow or virtual graphics card takes a
 * long time over that many. Here the painters' calls are noted down as the
 * frame is painted and sent at its end as a few dozen draws: every line of a
 * stretch in one, every sheet in another, every dot in a third.
 *
 * createGlCanvas gives an object that stands in for the canvas's 2D context.
 * It knows the part of that context the painters use (auroraScene,
 * auroraFields, auroraEffects, auroraGlasses), and a few calls of its own
 * that say more than the 2D ones can: path, strip, dot, strand, drawMesh and
 * flush. A frame starts with clearRect and is drawn by flush.
 *
 * What it leaves out, because no painter asks for it: turned or skewed
 * transforms, curves other than whole circles, text, and line ends that are
 * not round.
 */

import { parseColor } from "./auroraGlColor";
import { polygonTriangles } from "./auroraGlPolygon";
import {
  ATLAS_ROWS,
  ATLAS_WIDTH,
  DOT_SHADERS,
  FILL_SHADERS,
  IMAGE_SHADERS,
  MESH_SHADERS,
  STROKE_SHADERS,
} from "./auroraGlShaders";

const { PI, ceil, cos, sin, min, max, sqrt, hypot, abs } = Math;
const TAU = PI * 2;

// Numbers kept for each point of a line, each dot and each corner of a fill.
const POINT_FLOATS = 9;
const DOT_FLOATS = 5;
const VERTEX_FLOATS = 4;
// The colours and gradients one frame may use, eight numbers each.
const PAINT_ROWS = 2048;
const PAINT_FLOATS = 8;
const PAINT_SOLID = 0;
const PAINT_LINEAR = 1;
const PAINT_RADIAL = 2;
const PAINT_CONIC = 3;
// How a line is drawn (the stroke shader's kinds): by itself, as a strand
// with its three lines and a glow of none, one or nine copies, or as the
// soft edge of a shadow.
const LINE_PLAIN = 0;
const LINE_STRAND = 1;
const LINE_SHADOW = 4;
// A point's tie to the one before it: joined by a line, a neighbour with no
// line between (the ends of a closed line), or the start of another line.
const JOINED = 0;
const NEIGHBOUR = 1;
const START = 2;
// Lines are told apart by a number each, so that a line laid over itself
// counts once (the depth test below). They start again after this many.
const LINE_NUMBERS = 4000;
// A canvas blurs a shadow by half its shadowBlur.
const SHADOW_SPREAD = 0.5;
// The graphics card is asked how long it took over one frame in this many,
// which is a few times a second: enough for a readout.
const TIMED_EVERY = 20;
// Its time is told as the middle one of this many answers. An answer counts
// whatever else the card was given while it drew her frame, so it jumps about
// (measured 2026-12-28 on an M2 Max: 1 to 5 ms on a calm page, 15 ms beside a
// 3D picture that takes all the card has).
const TIMES_KEPT = 5;

// No context from a computer that would work the graphics card out on its
// processor (Chrome's SwiftShader): measured on 2026-12-28, that paints her
// at 2.5 frames a second where the 2D canvas paints 17.
const CONTEXT_OPTIONS = Object.freeze({
  alpha: true,
  premultipliedAlpha: true,
  antialias: true,
  depth: true,
  stencil: true,
  preserveDrawingBuffer: false,
  failIfMajorPerformanceCaveat: true,
});

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(`Aurora shader: ${gl.getShaderInfoLog(shader)}`);
  }
  return shader;
}

function programOf(gl, { vertex, fragment }, uniforms) {
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, vertex));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fragment));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`Aurora program: ${gl.getProgramInfoLog(program)}`);
  }
  const places = {};
  for (const name of uniforms) {
    places[name] = gl.getUniformLocation(program, name);
  }
  return { program, places, array: gl.createVertexArray() };
}

/** A texture of plain numbers or colours, read as it is (no smoothing). */
function dataTexture(gl, unit, smooth) {
  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  const filter = smooth ? gl.LINEAR : gl.NEAREST;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return texture;
}

/** A gradient as the 2D context gives one: stops are added to it. */
function gradientOf(type, numbers) {
  return {
    auroraGradient: true,
    type,
    numbers,
    stops: [],
    key: null,
    frame: -1,
    paint: 0,
    addColorStop(offset, color) {
      this.stops.push(offset, color);
      this.key = null;
    },
  };
}

/** The colour of a gradient's `stops` at `share` (0 to 1) along it. */
function stopColor(stops, share, out) {
  const last = stops.length - 2;
  if (share <= stops[0]) return parseColor(stops[1], out);
  if (share >= stops[last]) return parseColor(stops[last + 1], out);
  let at = 0;
  while (stops[at + 2] < share) at += 2;
  const from = parseColor(stops[at + 1], FROM_COLOR);
  const to = parseColor(stops[at + 3], out);
  const span = stops[at + 2] - stops[at];
  const mix = span > 0 ? (share - stops[at]) / span : 1;
  for (let channel = 0; channel < 4; channel++) {
    out[channel] = from[channel] + (to[channel] - from[channel]) * mix;
  }
  return out;
}
const FROM_COLOR = [0, 0, 0, 0];
const STOP_COLOR = [0, 0, 0, 0];

/** How many straight pieces draw a circle `radius` pixels round smoothly. */
const circleSteps = (radius) =>
  max(16, min(160, ceil(TAU * sqrt(max(1, radius)) * 0.9)));

/**
 * A stand-in for `canvas`'s 2D context that draws on the graphics card, or
 * null when this browser or computer has no WebGL 2 to draw with, or only a
 * software one.
 *
 * @param {HTMLCanvasElement} canvas - One that has no context yet.
 * @param {object} [options]
 * @param {() => void} [options.onLost] - Called when the graphics card takes
 *   the context away (not when `release` gives it back); the canvas then
 *   draws nothing more.
 */
export function createGlCanvas(canvas, { onLost } = {}) {
  const gl = canvas.getContext("webgl2", CONTEXT_OPTIONS);
  if (!gl) return null;
  let programs;
  try {
    programs = {
      fill: programOf(gl, FILL_SHADERS, ["uSize", "uPaints", "uAtlas"]),
      stroke: programOf(gl, STROKE_SHADERS, ["uSize", "uPaints", "uAtlas"]),
      dot: programOf(gl, DOT_SHADERS, ["uSize", "uPaints", "uAtlas"]),
      image: programOf(gl, IMAGE_SHADERS, [
        "uSize",
        "uBox",
        "uAlpha",
        "uPicture",
      ]),
      mesh: programOf(gl, MESH_SHADERS, [
        "uSize",
        "uTurn",
        "uCentre",
        "uScale",
        "uTime",
        "uShine",
        "uPrimary",
        "uMid",
        "uAccent",
        "uAlpha",
      ]),
    };
  } catch (error) {
    console.warn("[assistant] Aurora can't draw on the graphics card:", error);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return null;
  }

  let lost = false;
  let released = false;
  canvas.addEventListener("webglcontextlost", () => {
    lost = true;
    if (!released) onLost?.();
  });

  // ————— What a frame holds, noted down as it is painted —————

  let points = new Float32Array(POINT_FLOATS * 32768);
  let pointCount = 0;
  let dots = new Float32Array(DOT_FLOATS * 4096);
  let dotCount = 0;
  let vertices = new Float32Array(VERTEX_FLOATS * 32768);
  let vertexCount = 0;
  let indices = new Uint32Array(131072);
  let indexCount = 0;
  const paints = new Float32Array(PAINT_ROWS * PAINT_FLOATS);
  let paintCount = 0;
  let commands = [];
  let frame = 0;
  let lineNumber = 0;
  const solidPaints = new Map();

  // Each gradient's colours are a row of a small picture (the atlas), kept
  // from frame to frame: most gradients have the same colours every frame.
  const atlas = new Uint8Array(ATLAS_WIDTH * ATLAS_ROWS * 4);
  const atlasRows = new Map();
  let atlasFrom = ATLAS_ROWS;
  let atlasTo = 0;

  const pointBuffer = gl.createBuffer();
  const dotBuffer = gl.createBuffer();
  const vertexBuffer = gl.createBuffer();
  const indexBuffer = gl.createBuffer();
  const paintTexture = dataTexture(gl, 0, false);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA32F,
    2,
    PAINT_ROWS,
    0,
    gl.RGBA,
    gl.FLOAT,
    null,
  );
  const atlasTexture = dataTexture(gl, 1, true);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    ATLAS_WIDTH,
    ATLAS_ROWS,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    atlas,
  );
  const pictures = new WeakMap();
  const meshes = new WeakMap();

  // The card's own time over a frame, where the browser tells it (Chrome and
  // Edge do): the answer to one question at a time, which comes frames later.
  const timing = gl.getExtension("EXT_disjoint_timer_query_webgl2");
  const timer = timing ? gl.createQuery() : null;
  let timerAsked = false;
  let cardTimes = [];
  let cardTime = null;

  function readTimer() {
    if (!timerAsked) return;
    if (!gl.getQueryParameter(timer, gl.QUERY_RESULT_AVAILABLE)) return;
    timerAsked = false;
    // Not when the card's clock was disturbed while it timed the frame.
    if (gl.getParameter(timing.GPU_DISJOINT_EXT)) return;
    const answer = gl.getQueryParameter(timer, gl.QUERY_RESULT) / 1e6;
    cardTimes = [...cardTimes.slice(1 - TIMES_KEPT), answer];
    const inOrder = [...cardTimes].sort((a, b) => a - b);
    cardTime = inOrder[Math.floor(inOrder.length / 2)];
  }

  // ————— The 2D context's state —————

  let state = {
    alpha: 1,
    lighter: false,
    scale: 1,
    shiftX: 0,
    shiftY: 0,
    lineWidth: 1,
    strokeStyle: "#000000",
    fillStyle: "#000000",
    shadowBlur: 0,
    shadowColor: "#00000000",
    clips: 0,
  };
  const saved = [];
  // The path being built: lines of points, whole circles, or a strip
  // between two edges.
  let path = [];
  let strip = null;

  // ————— Draws that can still take more —————

  // Light adds up the same in any order, so while the painters add light
  // ("lighter") a stretch keeps one draw of each sort open. Paint that covers
  // what is under it has to keep its order: there a new sort starts a draw.
  const open = { fill: null, stroke: null, dot: null };
  let lastSort = null;

  function closeDraws() {
    open.fill = null;
    open.stroke = null;
    open.dot = null;
    lastSort = null;
  }

  function drawOf(sort, first) {
    if (!state.lighter && lastSort !== sort) closeDraws();
    lastSort = sort;
    if (!open[sort]) {
      open[sort] = {
        sort,
        first,
        count: 0,
        lighter: state.lighter,
        clips: state.clips,
      };
      commands.push(open[sort]);
    }
    return open[sort];
  }

  // ————— Colours and gradients —————

  function nextPaint() {
    if (paintCount >= PAINT_ROWS) return PAINT_ROWS - 1;
    paintCount += 1;
    return paintCount - 1;
  }

  function solidPaint(color) {
    const known = solidPaints.get(color);
    if (known !== undefined) return known;
    const paint = nextPaint();
    const at = paint * PAINT_FLOATS;
    paints[at] = PAINT_SOLID;
    parseColor(color, STOP_COLOR);
    paints[at + 4] = STOP_COLOR[0];
    paints[at + 5] = STOP_COLOR[1];
    paints[at + 6] = STOP_COLOR[2];
    paints[at + 7] = STOP_COLOR[3];
    solidPaints.set(color, paint);
    return paint;
  }

  function atlasRow(gradient) {
    gradient.key ??= gradient.stops.join("|");
    const known = atlasRows.get(gradient.key);
    if (known !== undefined) return known;
    // Full: start again. The rows this frame still needs are written again
    // as they are asked for.
    if (atlasRows.size >= ATLAS_ROWS) atlasRows.clear();
    const row = atlasRows.size;
    atlasRows.set(gradient.key, row);
    const { stops } = gradient;
    for (let texel = 0; texel < ATLAS_WIDTH; texel++) {
      const color = stops.length
        ? stopColor(stops, texel / (ATLAS_WIDTH - 1), STOP_COLOR)
        : parseColor("#00000000", STOP_COLOR);
      const at = (row * ATLAS_WIDTH + texel) * 4;
      atlas[at] = color[0] * 255 + 0.5;
      atlas[at + 1] = color[1] * 255 + 0.5;
      atlas[at + 2] = color[2] * 255 + 0.5;
      atlas[at + 3] = color[3] * 255 + 0.5;
    }
    atlasFrom = min(atlasFrom, row);
    atlasTo = max(atlasTo, row + 1);
    return row;
  }

  function gradientPaint(gradient) {
    if (gradient.frame === frame) return gradient.paint;
    const paint = nextPaint();
    const at = paint * PAINT_FLOATS;
    paints[at] = gradient.type;
    paints[at + 1] = atlasRow(gradient);
    for (let k = 0; k < 6; k++) paints[at + 2 + k] = gradient.numbers[k];
    gradient.frame = frame;
    gradient.paint = paint;
    return paint;
  }

  const paintOf = (style) =>
    style?.auroraGradient ? gradientPaint(style) : solidPaint(style);

  // ————— Room in the lists —————

  function roomForPoints(count) {
    const needed = (pointCount + count + 4) * POINT_FLOATS;
    if (needed <= points.length) return;
    const bigger = new Float32Array(max(needed, points.length * 2));
    bigger.set(points.subarray(0, pointCount * POINT_FLOATS));
    points = bigger;
  }

  function roomForDots(count) {
    const needed = (dotCount + count) * DOT_FLOATS;
    if (needed <= dots.length) return;
    const bigger = new Float32Array(max(needed, dots.length * 2));
    bigger.set(dots.subarray(0, dotCount * DOT_FLOATS));
    dots = bigger;
  }

  function roomForVertices(count, indexRoom) {
    const needed = (vertexCount + count) * VERTEX_FLOATS;
    if (needed > vertices.length) {
      const bigger = new Float32Array(max(needed, vertices.length * 2));
      bigger.set(vertices.subarray(0, vertexCount * VERTEX_FLOATS));
      vertices = bigger;
    }
    if (indexCount + indexRoom > indices.length) {
      const bigger = new Uint32Array(
        max(indexCount + indexRoom, indices.length * 2),
      );
      bigger.set(indices.subarray(0, indexCount));
      indices = bigger;
    }
  }

  // ————— Lines —————

  /** A whole circle as the points of a closed line. */
  function circlePoints({ x, y, radius }) {
    const steps = circleSteps(radius * state.scale);
    const round = new Array(steps);
    for (let k = 0; k < steps; k++) {
      const angle = (TAU * k) / steps;
      round[k] = [x + radius * cos(angle), y + radius * sin(angle)];
    }
    return round;
  }

  /**
   * Notes down the path as one line `half` pixels to each side. `kind` and
   * `boost` are the stroke shader's: how the line is drawn.
   */
  function addLine(half, alpha, paint, kind, boost) {
    if (alpha <= 0 || half <= 0) return;
    const { scale, shiftX, shiftY } = state;
    lineNumber = (lineNumber % LINE_NUMBERS) + 1;
    const number = lineNumber;
    let draw = null;
    let lastX = NaN;
    let lastY = NaN;
    const put = (point, tie) => {
      const x = point[0] * scale + shiftX;
      const y = point[1] * scale + shiftY;
      // A point on top of the one before it gives a piece no direction.
      if (tie === JOINED && x === lastX && y === lastY) return;
      lastX = x;
      lastY = y;
      const at = pointCount * POINT_FLOATS;
      points[at] = x;
      points[at + 1] = y;
      points[at + 2] = tie;
      points[at + 3] = half;
      points[at + 4] = alpha;
      points[at + 5] = paint;
      points[at + 6] = number;
      points[at + 7] = kind;
      points[at + 8] = boost;
      pointCount += 1;
    };
    for (const line of path) {
      const list = line.circle ? circlePoints(line.circle) : line.points;
      let count = list.length;
      if (count < 2) continue;
      // A line that ends on its first point is a closed one: joined there,
      // not two round ends laid over each other.
      const meets =
        count > 3 &&
        list[0][0] === list[count - 1][0] &&
        list[0][1] === list[count - 1][1];
      if (meets) count -= 1;
      draw ??= drawOf("stroke", pointCount);
      roomForPoints(count + 3);
      if ((line.closed || meets) && count > 2) {
        // Round and a little further, so every piece has its neighbours.
        put(list[count - 1], START);
        put(list[0], NEIGHBOUR);
        for (let k = 1; k < count; k++) put(list[k], JOINED);
        put(list[0], JOINED);
        put(list[1], NEIGHBOUR);
      } else {
        put(list[0], START);
        for (let k = 1; k < count; k++) put(list[k], JOINED);
      }
    }
    if (draw) draw.count = pointCount - draw.first;
  }

  // ————— Dots —————

  function addDot(x, y, radius, alpha, paint) {
    if (alpha <= 0 || radius <= 0) return;
    const draw = drawOf("dot", dotCount);
    roomForDots(1);
    const at = dotCount * DOT_FLOATS;
    dots[at] = x * state.scale + state.shiftX;
    dots[at + 1] = y * state.scale + state.shiftY;
    dots[at + 2] = radius * state.scale;
    dots[at + 3] = paint;
    dots[at + 4] = alpha;
    dotCount += 1;
    draw.count = dotCount - draw.first;
  }

  // ————— Fills —————

  function putVertex(x, y, alpha, paint) {
    const at = vertexCount * VERTEX_FLOATS;
    vertices[at] = x * state.scale + state.shiftX;
    vertices[at + 1] = y * state.scale + state.shiftY;
    vertices[at + 2] = paint;
    vertices[at + 3] = alpha;
    vertexCount += 1;
  }

  /** The sheet between two edges, point for point. */
  function addStrip(edge, other, alpha, paint) {
    const count = min(edge.length, other.length);
    if (count < 2) return;
    roomForVertices(count * 2, (count - 1) * 6);
    const first = vertexCount;
    for (let k = 0; k < count; k++) {
      putVertex(edge[k][0], edge[k][1], alpha, paint);
      putVertex(other[k][0], other[k][1], alpha, paint);
    }
    for (let k = 0; k < count - 1; k++) {
      const corner = first + 2 * k;
      indices[indexCount] = corner;
      indices[indexCount + 1] = corner + 1;
      indices[indexCount + 2] = corner + 2;
      indices[indexCount + 3] = corner + 1;
      indices[indexCount + 4] = corner + 3;
      indices[indexCount + 5] = corner + 2;
      indexCount += 6;
    }
  }

  function addPolygon(list, alpha, paint) {
    if (list.length < 3) return;
    const { middle, triangles } = polygonTriangles(list);
    roomForVertices(list.length + 1, triangles.length);
    const first = vertexCount;
    for (const point of list) putVertex(point[0], point[1], alpha, paint);
    // Triangles that fan out from the middle name it one past the last point.
    if (middle) putVertex(middle[0], middle[1], alpha, paint);
    for (let k = 0; k < triangles.length; k++) {
      indices[indexCount + k] = first + triangles[k];
    }
    indexCount += triangles.length;
  }

  /** Notes down the path's inside as triangles. Circles go in as polygons. */
  function addShapes(alpha, paint) {
    if (strip) {
      addStrip(strip.edge, strip.other, alpha, paint);
      return;
    }
    for (const line of path) {
      addPolygon(
        line.circle ? circlePoints(line.circle) : line.points,
        alpha,
        paint,
      );
    }
  }

  function fillShapes(alpha, paint) {
    if (alpha <= 0) return;
    if (!strip && path.every((line) => line.circle)) {
      for (const { circle } of path) {
        addDot(circle.x, circle.y, circle.radius, alpha, paint);
      }
      return;
    }
    const draw = drawOf("fill", indexCount);
    addShapes(alpha, paint);
    draw.count = indexCount - draw.first;
  }

  /**
   * The blurred shadow a 2D canvas lays under a fill: the shape in the
   * shadow's colour, with an edge that fades out over the blur.
   */
  function fillShadow(alpha) {
    const paint = solidPaint(state.shadowColor);
    const spread = state.shadowBlur * SHADOW_SPREAD;
    const shape = path;
    path = shape.map((line) => ({ ...line, closed: true }));
    addLine(spread, alpha, paint, LINE_SHADOW, 0);
    path = shape;
    fillShapes(alpha, paint);
  }

  // ————— Sending the frame —————

  function send(buffer, target, data) {
    gl.bindBuffer(target, buffer);
    gl.bufferData(target, data, gl.STREAM_DRAW);
  }

  function sendFrame() {
    // Two more points, so the last line's last piece has a neighbour to ask
    // after (and finds none).
    roomForPoints(2);
    for (let k = 0; k < 2; k++) {
      points[(pointCount + k) * POINT_FLOATS + 2] = START;
    }
    send(
      pointBuffer,
      gl.ARRAY_BUFFER,
      points.subarray(0, (pointCount + 2) * POINT_FLOATS),
    );
    send(dotBuffer, gl.ARRAY_BUFFER, dots.subarray(0, dotCount * DOT_FLOATS));
    send(
      vertexBuffer,
      gl.ARRAY_BUFFER,
      vertices.subarray(0, vertexCount * VERTEX_FLOATS),
    );
    gl.bindVertexArray(programs.fill.array);
    send(indexBuffer, gl.ELEMENT_ARRAY_BUFFER, indices.subarray(0, indexCount));
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, paintTexture);
    if (paintCount) {
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        2,
        paintCount,
        gl.RGBA,
        gl.FLOAT,
        paints,
      );
    }
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, atlasTexture);
    if (atlasTo > atlasFrom) {
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        atlasFrom,
        ATLAS_WIDTH,
        atlasTo - atlasFrom,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        atlas.subarray(atlasFrom * ATLAS_WIDTH * 4, atlasTo * ATLAS_WIDTH * 4),
      );
      atlasFrom = ATLAS_ROWS;
      atlasTo = 0;
    }
  }

  function drawWith({ program, places, array }) {
    gl.useProgram(program);
    gl.bindVertexArray(array);
    gl.uniform2f(places.uSize, canvas.width, canvas.height);
    if (places.uPaints) gl.uniform1i(places.uPaints, 0);
    if (places.uAtlas) gl.uniform1i(places.uAtlas, 1);
  }

  /** Blending, and drawing only inside the clips in force. */
  function setUp({ lighter, clips }, lines) {
    gl.blendFunc(gl.ONE, lighter ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
    if (clips > 0) {
      const inside = (1 << clips) - 1;
      gl.enable(gl.STENCIL_TEST);
      gl.stencilFunc(gl.EQUAL, inside, inside);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
    } else {
      gl.disable(gl.STENCIL_TEST);
    }
    // A line's pieces overlap at every bend. Each line writes its own number
    // as depth and is kept off wherever that number already is, so a line
    // never lies twice on a pixel.
    if (lines) {
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.NOTEQUAL);
      gl.depthMask(true);
    } else {
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
    }
  }

  function attribute(place, size, stride, offset, perPiece) {
    gl.enableVertexAttribArray(place);
    gl.vertexAttribPointer(place, size, gl.FLOAT, false, stride, offset);
    gl.vertexAttribDivisor(place, perPiece ? 1 : 0);
  }

  function drawFills(command) {
    drawWith(programs.fill);
    setUp(command, false);
    gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
    attribute(0, 4, VERTEX_FLOATS * 4, 0, false);
    gl.drawElements(
      gl.TRIANGLES,
      command.count,
      gl.UNSIGNED_INT,
      command.first * 4,
    );
  }

  /**
   * One piece of line for each pair of points. Each piece reads four points
   * from the same list, the one before and the one after its own two, so
   * its ends can round into its neighbours.
   */
  function drawLines(command) {
    drawWith(programs.stroke);
    setUp(command, true);
    gl.bindBuffer(gl.ARRAY_BUFFER, pointBuffer);
    const stride = POINT_FLOATS * 4;
    const from = command.first * stride;
    attribute(0, 2, stride, from - stride, true);
    attribute(1, 3, stride, from, true);
    attribute(2, 3, stride, from + stride, true);
    attribute(3, 3, stride, from + 2 * stride, true);
    attribute(4, 4, stride, from + 12, true);
    attribute(5, 2, stride, from + 28, true);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, command.count - 1);
  }

  function drawDots(command) {
    drawWith(programs.dot);
    setUp(command, false);
    gl.bindBuffer(gl.ARRAY_BUFFER, dotBuffer);
    const stride = DOT_FLOATS * 4;
    const from = command.first * stride;
    attribute(0, 4, stride, from, true);
    attribute(1, 1, stride, from + 16, true);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, command.count);
  }

  /** Marks the pixels inside a clip's shape, within the clips round it. */
  function drawClip(command) {
    const bit = 1 << command.clips;
    drawWith(programs.fill);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.colorMask(false, false, false, false);
    gl.enable(gl.STENCIL_TEST);
    gl.stencilMask(bit);
    gl.stencilFunc(gl.EQUAL, bit | (bit - 1), bit - 1);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
    gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
    attribute(0, 4, VERTEX_FLOATS * 4, 0, false);
    gl.drawElements(
      gl.TRIANGLES,
      command.count,
      gl.UNSIGNED_INT,
      command.first * 4,
    );
    gl.colorMask(true, true, true, true);
    gl.stencilMask(0xff);
  }

  function dropClip(command) {
    gl.stencilMask(1 << command.clips);
    gl.clear(gl.STENCIL_BUFFER_BIT);
    gl.stencilMask(0xff);
  }

  function pictureTexture(source) {
    let texture = pictures.get(source);
    if (!texture) {
      texture = dataTexture(gl, 2, true);
      pictures.set(source, texture);
    }
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }

  /** The surface's points, normals and triangles, sent across once. */
  function meshOnCard(mesh) {
    const known = meshes.get(mesh);
    if (known) return known;
    const { rows, columns, positions, normals } = mesh;
    const array = gl.createVertexArray();
    gl.bindVertexArray(array);
    [positions, normals].forEach((numbers, place) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, numbers, gl.STATIC_DRAW);
      attribute(place, 3, 0, 0, false);
    });
    const rowLength = columns + 1;
    const corners = new Uint16Array(rows * columns * 6);
    let at = 0;
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const a = row * rowLength + column;
        const below = a + rowLength;
        corners.set([a, a + 1, below, below, a + 1, below + 1], at);
        at += 6;
      }
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, corners, gl.STATIC_DRAW);
    const onCard = { array, count: corners.length };
    meshes.set(mesh, onCard);
    return onCard;
  }

  /**
   * The glass body. Depth, which elsewhere tells lines apart, here hides the
   * body's far side, so it is emptied before and after.
   */
  function drawMesh(command) {
    const { places, program } = programs.mesh;
    const { array, count } = meshOnCard(command.mesh);
    gl.useProgram(program);
    gl.bindVertexArray(array);
    setUp(command, false);
    gl.uniform2f(places.uSize, canvas.width, canvas.height);
    gl.uniformMatrix3fv(places.uTurn, false, command.turn);
    gl.uniform2f(places.uCentre, command.x, command.y);
    gl.uniform1f(places.uScale, command.scale);
    gl.uniform1f(places.uTime, command.time);
    gl.uniform1f(places.uShine, command.shine);
    gl.uniform3fv(places.uPrimary, command.glass[0]);
    gl.uniform3fv(places.uMid, command.glass[1]);
    gl.uniform3fv(places.uAccent, command.glass[2]);
    gl.uniform1f(places.uAlpha, command.alpha);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.depthFunc(gl.GEQUAL);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
    gl.clear(gl.DEPTH_BUFFER_BIT);
  }

  function drawPicture(command) {
    drawWith(programs.image);
    setUp(command, false);
    pictureTexture(command.source);
    const { places } = programs.image;
    gl.uniform4f(places.uBox, ...command.box);
    gl.uniform1f(places.uAlpha, command.alpha);
    gl.uniform1i(places.uPicture, 2);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  const DRAWERS = {
    fill: drawFills,
    stroke: drawLines,
    dot: drawDots,
    clip: drawClip,
    unclip: dropClip,
    picture: drawPicture,
    mesh: drawMesh,
  };

  function drawFrame() {
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.colorMask(true, true, true, true);
    gl.depthMask(true);
    gl.stencilMask(0xff);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(0);
    gl.clearStencil(0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    for (const command of commands) {
      if (command.count === 0) continue;
      DRAWERS[command.sort](command);
    }
    gl.bindVertexArray(null);
  }

  function startFrame() {
    frame += 1;
    pointCount = 1;
    points[2] = START;
    dotCount = 0;
    vertexCount = 0;
    indexCount = 0;
    paintCount = 0;
    lineNumber = 0;
    commands = [];
    solidPaints.clear();
    closeDraws();
    path = [];
    strip = null;
  }

  function addPicture(source, x, y, width, height) {
    if (state.alpha <= 0) return;
    closeDraws();
    commands.push({
      sort: "picture",
      count: 1,
      source,
      box: [
        x * state.scale + state.shiftX,
        y * state.scale + state.shiftY,
        width * state.scale,
        height * state.scale,
      ],
      alpha: state.alpha,
      lighter: state.lighter,
      clips: state.clips,
    });
  }

  const toPixelX = (x) => x * state.scale + state.shiftX;
  const toPixelY = (y) => y * state.scale + state.shiftY;

  return {
    canvas,
    isAuroraGl: true,
    get lost() {
      return lost;
    },

    // ————— State —————

    get globalAlpha() {
      return state.alpha;
    },
    set globalAlpha(alpha) {
      state.alpha = min(1, max(0, alpha));
    },
    get globalCompositeOperation() {
      return state.lighter ? "lighter" : "source-over";
    },
    set globalCompositeOperation(operation) {
      const lighter = operation === "lighter";
      if (lighter === state.lighter) return;
      state.lighter = lighter;
      closeDraws();
    },
    get lineWidth() {
      return state.lineWidth;
    },
    set lineWidth(width) {
      state.lineWidth = width;
    },
    get strokeStyle() {
      return state.strokeStyle;
    },
    set strokeStyle(style) {
      state.strokeStyle = style;
    },
    get fillStyle() {
      return state.fillStyle;
    },
    set fillStyle(style) {
      state.fillStyle = style;
    },
    get shadowBlur() {
      return state.shadowBlur;
    },
    set shadowBlur(blur) {
      state.shadowBlur = blur;
    },
    get shadowColor() {
      return state.shadowColor;
    },
    set shadowColor(color) {
      state.shadowColor = color;
    },
    // Every line end and corner is round, as the painters ask.
    lineCap: "round",
    lineJoin: "round",

    save() {
      saved.push({ ...state });
    },
    restore() {
      const before = saved.pop();
      if (!before) return;
      while (state.clips > before.clips) {
        state.clips -= 1;
        closeDraws();
        commands.push({ sort: "unclip", count: 1, clips: state.clips });
      }
      if (before.lighter !== state.lighter) closeDraws();
      state = before;
    },
    setTransform(a, b, c, d, e, f) {
      if (b !== 0 || c !== 0 || abs(a - d) > 1e-9) {
        throw new RangeError("Aurora's painter keeps its pictures upright");
      }
      state.scale = a;
      state.shiftX = e;
      state.shiftY = f;
    },
    translate(x, y) {
      state.shiftX += x * state.scale;
      state.shiftY += y * state.scale;
    },
    /** Clearing the whole canvas starts a frame. */
    clearRect() {
      startFrame();
    },

    // ————— Paths —————

    beginPath() {
      path = [];
      strip = null;
    },
    moveTo(x, y) {
      path.push({ points: [[x, y]], closed: false, circle: null });
    },
    lineTo(x, y) {
      if (!path.length || path[path.length - 1].circle) {
        path.push({ points: [], closed: false, circle: null });
      }
      path[path.length - 1].points.push([x, y]);
    },
    closePath() {
      if (path.length) path[path.length - 1].closed = true;
    },
    /** Whole circles only: every arc the painters draw is one. */
    arc(x, y, radius, from, to) {
      if (abs(abs(to - from) - TAU) > 1e-6) {
        throw new RangeError("Aurora's painter draws whole circles only");
      }
      path.push({ points: [], closed: true, circle: { x, y, radius } });
    },
    /** The path is this line: `list` of [x, y], not copied. */
    path(list, closed = false) {
      path = [{ points: list, closed, circle: null }];
      strip = null;
    },
    /** The path is the sheet between two edges, point for point. */
    strip(edge, other) {
      path = [];
      strip = { edge, other };
    },

    // ————— Paint —————

    createLinearGradient(x0, y0, x1, y1) {
      const fromX = toPixelX(x0);
      const fromY = toPixelY(y0);
      const alongX = toPixelX(x1) - fromX;
      const alongY = toPixelY(y1) - fromY;
      const length = alongX * alongX + alongY * alongY || 1;
      return gradientOf(PAINT_LINEAR, [
        fromX,
        fromY,
        alongX / length,
        alongY / length,
        0,
        0,
      ]);
    },
    /** Rings round one centre only: every one the painters make is. */
    createRadialGradient(x0, y0, inner, x1, y1, outer) {
      if (hypot(x1 - x0, y1 - y0) > 1e-9) {
        throw new RangeError("Aurora's painter keeps a gradient's centre");
      }
      const from = inner * state.scale;
      const span = (outer - inner) * state.scale || 1;
      return gradientOf(PAINT_RADIAL, [
        toPixelX(x0),
        toPixelY(y0),
        from,
        1 / span,
        0,
        0,
      ]);
    },
    createConicGradient(start, x, y) {
      return gradientOf(PAINT_CONIC, [
        toPixelX(x),
        toPixelY(y),
        start,
        0,
        0,
        0,
      ]);
    },

    stroke() {
      addLine(
        (state.lineWidth * state.scale) / 2,
        state.alpha,
        paintOf(state.strokeStyle),
        LINE_PLAIN,
        0,
      );
    },
    fill() {
      if (state.shadowBlur > 0) fillShadow(state.alpha);
      fillShapes(state.alpha, paintOf(state.fillStyle));
    },
    clip() {
      closeDraws();
      const first = indexCount;
      addShapes(1, 0);
      commands.push({
        sort: "clip",
        first,
        count: indexCount - first,
        clips: state.clips,
      });
      state.clips += 1;
    },

    // ————— More than the 2D context says —————

    /** A filled dot, in `style`, at the alpha in force. */
    dot(x, y, radius, style) {
      addDot(x, y, radius, state.alpha, paintOf(style));
    },
    /**
     * A line of light `width` wide with its two wider, fainter lines, and
     * under them a glow of `glow` copies: 0 for none, 1 for the light
     * drawing's one, 2 for the full nine. All of it in one line here: the
     * shader adds the copies up. Only while light adds ("lighter").
     */
    strand(list, style, width, alpha, boost, glow) {
      path = [{ points: list, closed: false, circle: null }];
      strip = null;
      addLine(
        (width * state.scale) / 2,
        alpha,
        paintOf(style),
        LINE_STRAND + glow,
        boost,
      );
    },
    /**
     * The glass body: `mesh`'s surface (auroraScene's plumMesh) turned by
     * `matrix` (its body's matrixWorld elements), centred on (x, y), its
     * reflections at `time` in the three `glass` colours, as bright as
     * `shine`. Lit on the graphics card, point by point.
     */
    drawMesh(mesh, matrix, x, y, time, glass, shine) {
      if (state.alpha <= 0) return;
      closeDraws();
      const m = matrix;
      commands.push({
        sort: "mesh",
        count: 1,
        mesh,
        turn: [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]],
        x: toPixelX(x),
        y: toPixelY(y),
        scale: state.scale,
        time,
        glass,
        shine,
        alpha: state.alpha,
        lighter: state.lighter,
        clips: state.clips,
      });
    },
    drawImage(source, x, y, width, height) {
      addPicture(source, x, y, width, height);
    },
    /** Draws the frame noted down since clearRect. */
    flush() {
      if (lost) return;
      if (timer) readTimer();
      const timed = timer && !timerAsked && frame % TIMED_EVERY === 0;
      if (timed) gl.beginQuery(timing.TIME_ELAPSED_EXT, timer);
      sendFrame();
      drawFrame();
      if (timed) {
        gl.endQuery(timing.TIME_ELAPSED_EXT);
        timerAsked = true;
      }
    },
    /** How many draws the last frame took, for a readout. */
    get draws() {
      return commands.length;
    },
    /**
     * How many milliseconds the graphics card took over a frame lately, sent
     * to it and drawn, or null where the browser doesn't tell.
     */
    get cardTime() {
      return cardTime;
    },
    /** Gives the graphics card's context back. */
    release() {
      released = true;
      lost = true;
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
