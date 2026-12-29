/**
 * The Aurora fruit's scene: its plum-shaped glass body, stem and leaf, the
 * move it is making, its clock, and the painter that draws one frame of it on
 * a 2D canvas.
 *
 * three.js only holds the parts and works out where they are; nothing is drawn
 * with WebGL. Ported from the curator's Aurora Studio page, whose numbers these
 * are, so the fruit looks and moves the same here.
 */

import { Object3D } from "three";

import { paintEffects } from "./auroraEffects";
import {
  drawField,
  fieldDetailFor,
  fieldHeight,
  fieldSpeed,
} from "./auroraFields";
import { createGlassPainter, GLASS_SPAN, meshNormals } from "./auroraGlass";
import { paintGlasses } from "./auroraGlasses";
import {
  FIELDS,
  MIRABELLE_LOOK,
  MOTIONS,
  frontFacing,
  lookColors,
  mixColor,
} from "./auroraLook";

const { PI, sin, cos, exp, max, min, abs, sqrt, atan2 } = Math;
const TAU = PI * 2;
const clamp = (value, low, high) => min(high, max(low, value));

// Where the fruit leans for each move (MOTIONS): its turn, tilt and roll, and
// how far it sits right and up, in the fruit's units.
const MOTION_POSES = [
  [0.406, 0.142, 0.128, -0.052, -0.18],
  [0.24, -0.06, 0.35, -0.08, 0.015],
  [-0.32, 0.22, -0.45, -0.1, 0.035],
  [0.36, 0.41, -0.49, -0.11, -0.24],
  [1.075, 0.09, -0.08, -0.11, -0.12],
  [0.66, -0.13, 0.26, -0.13, -0.09],
  [0.085, 0.083, 0, -0.12, -0.13],
  [0.28, 0.14, -0.18, -0.18, -0.16],
  [3.36, 0, -0.18, 0.02, -0.1],
  [0, 0.18, 0.04, 0, -0.18],
  [0.18, 0.08, -0.11, 0, -0.12],
  [0.05, 0.11, 0.09, 0, -0.17],
  [0.32, 0.16, 0, 0, -0.17],
  [0.17, 0.12, 0.06, 0, -0.13],
  [0.25, 0.13, 0, 0, -0.18],
  [0.2, 0.1, 0, 0, -0.3],
  [0, 0.12, 0, 0, -0.18],
  [0.1, 0.12, 0, 0, -0.18],
  [0, 0.12, 0, 0, -0.18],
  [0.1, 0.12, 0, 0, -0.18],
  [0.15, 0.1, 0, 0, -0.34],
  [0.1, 0.12, 0, 0, -0.18],
  [0.12, 0.12, 0, 0, -0.18],
  [0.2, 0.22, 0.22, 0, -0.22],
  [0.1, 0.1, 0, 0, -0.26],
  [0.15, 0.12, 0.08, 0, -0.24],
];
// How high each move's reaction symbol floats beside the fruit.
const SYMBOL_HEIGHTS = [
  -0.13, 0.57, 0.19, -0.63, 0.62, -0.5, -0.09, -0.61, 0.38, 0.25, 0.37, 0.22,
  -0.19, 0.49, 0.46, 0.3, 0.3, 0.35, 0.3, 0.2, 0.4, 0.3, 0.45, 0.4, 0.35, 0.4,
];
const WAIT = 0;
const OFFLINE = 4;
const RETRY = 5;
const GOODBYE = 8;
// The small moves a fruit left alone makes by itself ("Idle moves"): Look
// around (twice as often), Nod, Peek, Bounce, Wobble, Curious and Wave.
const IDLE_MOVES = [16, 16, 17, 19, 20, 21, 22, 25];
// How long one of them lasts: one beat of a move.
const IDLE_MOVE_SECONDS = 3.8;
// A wave (-1 to 1) that stays a while at each end, as a look to one side
// does, and still crosses the middle smoothly.
const lingering = (wave) => Math.tanh(2.4 * wave) / Math.tanh(2.4);

const START_CLOCK = 1.26;
// How long a cycled field takes to fade into the next, and the fruit takes to
// blend from one move's pose into the next, in a smooth look.
const FIELD_FADE_SECONDS = 0.9;
const MOVE_BLEND_SECONDS = 0.8;
// How fast a fruit in glasses comes back round to the front, per second.
const FRONT_RETURN_RATE = 4;
// How long each move lasts when "Cycle motions" plays them, and when the
// fruit shows them off under the pointer: one beat of a move.
const CYCLE_SECONDS = 5.8;
const SHOW_SECONDS = 3.8;
// CSS pixels to the fruit's unit on the curator's full-window Studio page.
const FULL_SIZE_UNIT = 258;
const PITCH_LIMIT = 1.46;
export const ZOOM_RANGE = Object.freeze({ min: 0.58, max: 2.35 });

/**
 * The plum's surface at `down` (0 at the stem to PI underneath) and `around`
 * (0 to 2 PI): round, a little taller than wide, with a soft groove down one
 * side and a dimple where the stem meets it.
 */
export function plumShape(down, around) {
  const up = cos(down);
  const ring = max(0, sin(down));
  const side = ring * sin(around);
  const front = ring * cos(around);
  const fromGroove = side + 0.16 * front * up - 0.048 * front;
  const groove =
    exp(-fromGroove * fromGroove * 88) *
    max(0, front) *
    (0.029 + 0.035 * up * up);
  const swell =
    1 -
    0.011 * up +
    0.008 * up * up +
    0.023 * side * up +
    0.014 * front * side -
    groove;
  const dimple =
    up > 0
      ? 0.286 * up * up * exp(-10.4 * side * side - 2.85 * front * front)
      : -0.003 * up * up * exp(-8 * ring * ring);
  return [
    side * swell - 0.023 * up,
    up * 1.047 - dimple - 0.053 * side * up + 0.018 * front * up,
    front * swell * 0.97,
  ];
}

// ————— Shared by every fruit on the page —————

// The plum's surface grid: the page's own for a full-size fruit, and a grid
// with a quarter of the points for a small one, which looks the same at the
// assistant's sizes and draws its glass in about half the time.
const MESH_SIZES = Object.freeze({
  full: { rows: 96, columns: 160 },
  small: { rows: 48, columns: 80 },
  // For the outline of a small picture only (outlineGrid).
  little: { rows: 36, columns: 60 },
  tiny: { rows: 24, columns: 40 },
});
const OUTLINE_STEPS = 320;

/**
 * Which grid gives the outline of a picture `scale` device pixels to the
 * fruit's unit. The outline is worked out afresh on every frame from every
 * point of its grid, and is smoothed over OUTLINE_STEPS, so a coarse grid
 * gives nearly the same one. Measured on 2026-12-28 against the full grid's,
 * over sixty turns of the fruit: "small" strays 0.04 of a pixel as a rule and
 * 0.4 at worst on the Studio's stage, and each coarser grid no more than that
 * on a picture up to the size given here.
 */
function outlineGrid(scale) {
  if (scale <= 36) return "tiny";
  return scale <= 73 ? "little" : "small";
}

/**
 * How finely a frame is drawn. The full drawing is the Studio page's own. The
 * light one keeps every part of the fruit and lays fewer copies of each glow
 * and fewer strips, points and dots: at the floating assistant's sizes most
 * of those are finer than a pixel, so it looks much the same for a fraction
 * of the work (the `light` of paint, for a slow computer).
 *
 * Both are for a picture as large as the Studio's stage. A smaller one gets
 * fewer strips, points and dots (drawingFor), down to `least`.
 *
 * glowLayers: wider, fainter copies under each line of light.
 * bodyShadow: the blurred shadow that glows round the body.
 * sheetStrips, sheetSteps: strips across a sheet of light, points along it.
 * ribbonLayers, ribbonSteps, ribbonSparks: the silk ribbon round the fruit.
 * shimmerDots: specks of light on the glass.
 * seamSteps, stemSteps, leafSteps, veinSteps: points along each line.
 * veinGlow, twigs: the leaf's veins with their own glow, and their twigs.
 * sheetLines: the hairline along each strip of a sheet.
 * outlineEvery: the body's outline keeps one in this many of its points.
 * glassEvery: the glass is shaded afresh on every this many frames, and its
 *   last picture laid again between: its reflections drift slowly.
 * field: which of auroraFields' details draws the field.
 * along, across: the shares of these counts a picture gets for its size
 *   (drawingFor).
 */
const DRAWINGS = Object.freeze({
  full: Object.freeze({
    glowLayers: 9,
    bodyShadow: true,
    sheetStrips: 12,
    sheetSteps: 75,
    ribbonLayers: 21,
    ribbonSteps: 192,
    ribbonSparks: 175,
    shimmerDots: 1250,
    seamSteps: 159,
    stemSteps: 99,
    leafSteps: 149,
    veinSteps: 31,
    veinGlow: true,
    twigs: true,
    glassEvery: 1,
    sheetLines: true,
    outlineEvery: 1,
    field: "usual",
    along: 1,
    across: 1,
  }),
  light: Object.freeze({
    glowLayers: 1,
    bodyShadow: false,
    sheetStrips: 5,
    sheetSteps: 30,
    ribbonLayers: 7,
    ribbonSteps: 72,
    ribbonSparks: 50,
    shimmerDots: 260,
    seamSteps: 48,
    stemSteps: 32,
    leafSteps: 44,
    veinSteps: 10,
    veinGlow: false,
    twigs: false,
    glassEvery: 2,
    sheetLines: true,
    outlineEvery: 1,
    field: "light",
    along: 1,
    across: 1,
  }),
  // The fewest of each that still give a part its shape, however small:
  // points along a line, then lines and dots across a part.
  least: Object.freeze({
    along: Object.freeze({
      sheetSteps: 14,
      ribbonSteps: 36,
      seamSteps: 28,
      stemSteps: 18,
      leafSteps: 26,
      veinSteps: 6,
    }),
    across: Object.freeze({
      sheetStrips: 3,
      ribbonLayers: 5,
      ribbonSparks: 30,
      shimmerDots: 200,
    }),
  }),
});

// The Studio's stage draws the fruit about this many pixels to her unit, and
// DRAWINGS' counts are right for a picture that large. A smaller picture gets
// fewer and looks the same. (The floating fruit is a quarter to a half as
// large: until 2026-12-28 she was drawn with the stage's 22,000 points a
// frame, more than half of them under a pixel apart.)
const FULL_DETAIL_UNIT = 160;
// Sizes are told apart in this many steps up to the stage's.
const DETAIL_STEPS = 32;
// A twig is a quarter of a pixel wide on the stage, and a sheet's hairlines
// are fainter still. Under this share of the stage's size, in device pixels,
// they are too thin to show.
const THIN_LINES_FROM = 0.6;
// The outline's 320 points are a pixel apart on a picture a third the size of
// the stage's: it keeps every second one under the first of these shares of
// its points along a line, and every fourth under the second.
const OUTLINE_HALVED_UNDER = 0.7;
const OUTLINE_QUARTERED_UNDER = 0.35;

/**
 * The shares of a drawing's counts that a picture `unit` CSS pixels to the
 * fruit's unit needs, at `ratio` device pixels to the CSS pixel, each from
 * 1 / DETAIL_STEPS to 1 in steps of that.
 *
 * along: of the points along a line. Straight pieces stray from a curve by
 *   the square of their length, so the square root of the size keeps a
 *   smaller picture's lines as true, in pixels, as the stage's.
 * across: of the lines side by side in a sheet, and of the dots. These are
 *   as far apart in device pixels as on the stage: closer than that the
 *   screen can't tell them apart.
 */
export function detailFor(unit, ratio) {
  const share = (size) =>
    clamp(
      Math.ceil((size / FULL_DETAIL_UNIT) * DETAIL_STEPS),
      1,
      DETAIL_STEPS,
    ) / DETAIL_STEPS;
  return {
    along: share(sqrt(unit * FULL_DETAIL_UNIT)),
    across: share(unit * ratio),
  };
}

const sizedDrawings = new Map();

/** `most` (one of DRAWINGS) with the counts those shares of the full ones. */
function sizedDrawing(most, along, across) {
  const thinLines = across >= THIN_LINES_FROM;
  const drawing = {
    ...most,
    twigs: most.twigs && thinLines,
    sheetLines: most.sheetLines && thinLines,
    outlineEvery:
      along < OUTLINE_QUARTERED_UNDER
        ? 4
        : along < OUTLINE_HALVED_UNDER
          ? 2
          : 1,
    along,
    across,
  };
  const size = (leasts, share) => {
    for (const [count, least] of Object.entries(leasts)) {
      drawing[count] = min(
        most[count],
        max(least, Math.round(DRAWINGS.full[count] * share)),
      );
    }
  };
  size(DRAWINGS.least.along, along);
  size(DRAWINGS.least.across, across);
  return Object.freeze(drawing);
}

/**
 * The drawing for a picture `unit` CSS pixels to the fruit's unit at `ratio`
 * device pixels to the CSS pixel: the full one or the light one, with the
 * counts its size needs. Each is made once.
 */
function drawingFor(light, unit, ratio) {
  const most = light ? DRAWINGS.light : DRAWINGS.full;
  const { along, across } = detailFor(unit, ratio);
  if (along === 1 && across === 1) return most;
  const key = `${light} ${along} ${across}`;
  if (!sizedDrawings.has(key)) {
    sizedDrawings.set(key, sizedDrawing(most, along, across));
  }
  return sizedDrawings.get(key);
}

const sharedMeshes = {};

/** The plum's surface as a grid of points, made once for each detail. */
function plumMesh(detail) {
  if (sharedMeshes[detail]) return sharedMeshes[detail];
  const { rows, columns } = MESH_SIZES[detail];
  const rowLength = columns + 1;
  const count = rowLength * (rows + 1);
  const positions = new Float32Array(count * 3);
  for (let row = 0; row <= rows; row++) {
    for (let column = 0; column <= columns; column++) {
      positions.set(
        plumShape((row * PI) / rows, (column * TAU) / columns),
        (row * rowLength + column) * 3,
      );
    }
  }
  sharedMeshes[detail] = {
    rows,
    columns,
    count,
    positions,
    normals: meshNormals(plumShape, rows, columns),
    // Working space for the outline, filled afresh on every frame.
    angles: new Float32Array(count),
    reaches: new Float32Array(count),
  };
  return sharedMeshes[detail];
}

/** The starfield: always the same 470 stars, from a fixed seed. */
const STARS = (() => {
  let seed = 793;
  const next = () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const stars = [];
  for (let i = 0; i < 470; i++) {
    stars.push(next() * 8 - 4, next() * 5 - 2.5, next() * -3 - 2);
  }
  return stars;
})();

/**
 * CSS pixels to the fruit's unit on a `width` x `height` stage, framed as the
 * Studio page frames it: the fruit, its leaf and glow fit with room around.
 */
export function stageUnit(width, height) {
  return min(width / (width < 540 ? 2.94 : 3.26), height / 3.38);
}

/**
 * A fruit to draw: its parts, its look, its clock and its pose.
 *
 * @param {object} [options]
 * @param {object} [options.look] - The look to start with (auroraLook).
 * @param {"full" | "small"} [options.detail] - "small" for a fruit drawn at
 *   the assistant's sizes: a lighter surface grid that looks the same there.
 * @param {boolean} [options.idles] - Makes the look's idle moves when left
 *   alone: for the floating fruit, not the Studio's stage.
 */
export function createAuroraScene({
  look: startLook = MIRABELLE_LOOK,
  detail = "full",
  idles = false,
} = {}) {
  const root = new Object3D();
  // The curator's view of it, then the move's lean, the body, stem and leaf.
  const viewTurn = new Object3D();
  const moveTurn = new Object3D();
  const body = new Object3D();
  const stem = new Object3D();
  const leaf = new Object3D();
  root.add(viewTurn);
  viewTurn.add(moveTurn);
  moveTurn.add(body);
  body.add(stem);
  stem.add(leaf);
  stem.position.set(-0.023, 0.761, 0);
  leaf.position.set(0.162, 0.467, 0);
  moveTurn.rotation.order = "ZXY";
  viewTurn.rotation.order = "YXZ";

  const mesh = plumMesh(detail);
  let glass = null;
  let glassResolution = 0;
  // Frames drawn since the glass was last shaded (DRAWINGS' glassEvery):
  // none yet, so the first frame shades it.
  let glassAge = Infinity;

  const state = {
    look: startLook,
    colors: lookColors(startLook),
    // The look as drawn: its field can run ahead when "Cycle fields" is on.
    drawnLook: startLook,
    field: startLook.mode,
    motion: startLook.motion,
    clock: START_CLOCK,
    age: 0,
    surgeAt: -10,
    pitch: 0,
    yaw: 0,
    yawSpeed: 0,
    turnLeft: 0,
    zoom: 1,
    dim: 1,
    motionTimer: 0,
    fieldTimer: 0,
    holding: false,
    // This move's beat: where it is in its 3.8 s loop, and its swell.
    beat: 0,
    swell: 0,
    // For a smooth look: the field's running phase (and the overlay's),
    // added up at each move's speed; its height, eased towards the move's;
    // and the field a cycle has just left, fading out as the next comes in.
    fieldPhase: 0,
    overlayPhase: 0,
    fieldHeight: 1,
    fadingField: -1,
    fieldFade: 1,
    // The move before this one, and how far into it it was (setMotion).
    leavingMotion: -1,
    leavingAge: 0,
    // Seconds since the fruit was last turned by hand (settleToFront).
    idleFor: 0,
    // Pointed at (setAwake): it shows its moves, and turns as it likes.
    awake: false,
    // Making an idle move, and the seconds since the last one ended (or,
    // while making one, since it began).
    idling: false,
    idleTimer: 0,
  };

  /** Showing its moves off under the pointer, one after another. */
  const showingMoves = () => state.awake && state.look.hoverMoves;

  /**
   * How the fruit is kept to the front for its glasses right now, or null.
   * "Front when idle" lets go while it is pointed at.
   */
  function facingNow() {
    const facing = frontFacing(state.look);
    return facing === "idle" && state.awake ? null : facing;
  }

  /** Whether the look holds the fruit to the front, never to be turned. */
  const lockedToFront = () => frontFacing(state.look) === "always";

  /**
   * A fruit in glasses that faces front: once it has been left alone for the
   * look's seconds (at once, when it always faces front), its view eases back
   * round to the front, the short way.
   */
  function settleToFront(seconds) {
    const facing = facingNow();
    if (!facing) {
      state.idleFor = 0;
      return;
    }
    const turning =
      state.holding || state.turnLeft !== 0 || abs(state.yawSpeed) > 1e-3;
    state.idleFor = turning ? 0 : state.idleFor + seconds;
    if (facing === "idle" && state.idleFor < state.look.glassesReturn) return;
    const share = 1 - exp(-seconds * FRONT_RETURN_RATE);
    state.yaw -= share * atan2(sin(state.yaw), cos(state.yaw));
    state.pitch -= share * state.pitch;
  }

  /**
   * A move's turn as a fruit that faces front makes it: none when it always
   * does, else a sway to each side, as wide as the look's sway, so a move
   * that spins right round only looks left and right.
   */
  function frontTurn(turn) {
    const facing = facingNow();
    if (!facing) return turn;
    if (facing === "always") return 0;
    return (state.look.glassesSway / 100) * sin(turn);
  }

  /** The running phases and height as the clock has them now. */
  function catchUpField() {
    const speed = fieldSpeed(state.motion);
    state.fieldPhase = state.clock * speed;
    state.overlayPhase = (5.14 - state.clock * 0.52) * speed;
    state.fieldHeight = fieldHeight(state.motion);
  }

  function updateDrawnLook() {
    const { look, field } = state;
    state.drawnLook =
      field === look.mode ? look : { ...look, mode: field, core: true };
  }

  function setMotion(motion) {
    // Where the last move was, so a smooth look can blend out of it.
    state.leavingMotion = state.motion;
    state.leavingAge = state.age;
    state.motion = motion;
    state.age = 0;
    state.motionTimer = 0;
    state.idling = false;
    state.idleTimer = 0;
  }

  /**
   * Left alone, a fruit with "Idle moves" makes one of IDLE_MOVES every few
   * seconds for a beat, then goes back to its own. `seconds` is real time,
   * `step` the look's.
   */
  function playIdleMoves(seconds, step) {
    const { look } = state;
    if (!idles || !look.idleMoves || look.cycle) return;
    if (state.idling) {
      state.idleTimer += step;
      if (state.idleTimer >= IDLE_MOVE_SECONDS) setMotion(look.motion);
      return;
    }
    if (state.awake) return;
    state.idleTimer += seconds;
    if (state.idleTimer < look.idleEvery) return;
    startIdleMove();
  }

  function startIdleMove() {
    const others = IDLE_MOVES.filter((move) => move !== state.look.motion);
    setMotion(others[Math.floor(Math.random() * others.length)]);
    state.idling = true;
  }

  function setLook(look) {
    const previous = state.look;
    state.look = look;
    state.colors = lookColors(look);
    // New colours or reflections: the glass is shaded afresh.
    glassAge = Infinity;
    if (look.motion !== previous.motion) setMotion(look.motion);
    if (look.mode !== previous.mode) {
      state.field = look.mode;
      state.fieldTimer = 0;
      // A field picked by the curator shows at once.
      state.fieldFade = 1;
    }
    // Turned on, it carries on from where the clock had the field.
    if (look.smooth && !previous.smooth) catchUpField();
    updateDrawnLook();
  }

  /**
   * Moves the clock on by `seconds` of real time (at the look's speed):
   * cycling, spinning and gliding as the look asks. Returns the look's time.
   */
  function advance(seconds) {
    const { look } = state;
    const step = seconds * (look.rate / 100);
    state.clock += step;
    state.age += step;
    if (!state.holding) {
      playIdleMoves(seconds, step);
      const moveSeconds = showingMoves() ? SHOW_SECONDS : CYCLE_SECONDS;
      if (
        (look.cycle || showingMoves()) &&
        (state.motionTimer += step) >= moveSeconds
      ) {
        setMotion((state.motion + 1) % MOTIONS.length);
      }
      if (look.cycleField && (state.fieldTimer += step) >= 7.5) {
        state.fadingField = state.field;
        state.fieldFade = 0;
        state.field = (state.field + 1) % FIELDS.length;
        state.fieldTimer = 0;
        updateDrawnLook();
      }
      // A fruit kept to the front for its glasses doesn't spin away.
      if (look.spin && !facingNow()) {
        state.yaw += (step * 0.53 * look.rotation) / 100;
      }
      state.yaw += state.yawSpeed * step * 30;
      state.yawSpeed *= exp(-step * 9);
    }
    // At the move's speed from here on, so a new move only changes how fast
    // the field runs, not where it is.
    const fieldStep = step * fieldSpeed(state.motion);
    state.fieldPhase += fieldStep;
    state.overlayPhase -= 0.52 * fieldStep;
    state.fieldFade = min(1, state.fieldFade + step / FIELD_FADE_SECONDS);
    // A requested turn eases in over about a third of a second.
    const turned = state.turnLeft * (1 - exp(-seconds * 8));
    state.yaw += turned;
    state.turnLeft -= turned;
    if (abs(state.turnLeft) < 1e-4) state.turnLeft = 0;
    settleToFront(seconds);
    return step;
  }

  /**
   * A move's target pose this instant, `age` into it: lean, offset, squash,
   * dim, leaf. The move being made by default.
   */
  function motionTarget(motion = state.motion, age = state.age) {
    const { clock, look } = state;
    const beat = age % 3.8;
    const bump = beat < 1 ? sin(PI * beat) ** 2 : 0;
    const wobble = exp(-beat * 3.7) * sin(beat * 10);
    let [turn, tilt, roll, right, up] = MOTION_POSES[motion];
    let stretch = 1;
    let stemLean = 0;
    let dim = 1;
    let leafLean = 0;
    let bob = 0.038 * sin(clock * 1.85);
    switch (motion) {
      case 0:
        up += 0.009 * sin(clock * 2.4);
        stretch = 0.995 + 0.004 * cos(clock * 2.2);
        stemLean = 0.05;
        break;
      case 1:
        up += 0.245 * bump - 0.06 * wobble;
        roll += bump * 0.17;
        stemLean = 0.33;
        leafLean = 2.94;
        dim += 0.25 * bump;
        break;
      case 2:
        up += 0.28 * wobble;
        right -= 0.32 * wobble;
        roll += wobble * 0.48;
        tilt = -0.14;
        stemLean = 0.18;
        break;
      case 3:
        tilt += wobble * 0.5;
        stemLean = 0.05;
        break;
      case 4:
        dim = 0.53;
        stemLean = 0.53;
        leafLean = 3.67;
        bob *= 0.25;
        break;
      case 5:
        up += 0.16 * bump;
        turn +=
          0.16 * sin(clock * 2.2) -
          TAU * (beat < 1 ? 0.5 - 0.5 * cos(beat * PI) : 1);
        stemLean = 0.6;
        leafLean = 2.89;
        break;
      case 7:
        stemLean = -0.09;
        leafLean = -0.8;
        break;
      case 8:
        turn += 0.35 * sin(age * 2.2);
        right += 0.34 * sin(age * 2.2);
        stemLean = -0.2;
        leafLean = 0.12;
        break;
      case 9:
        turn = 0.31 * sin(age * 1.52);
        roll += 0.14 * sin(age * 1.52);
        tilt += 0.12 * cos(age * 1.52);
        stemLean = 0.13 * sin(age * 2);
        break;
      case 10:
        turn += 0.67 * cos(age * 1.57);
        roll += 0.2 * sin(age * 1.57);
        tilt += 0.29 * sin(age * 1.57);
        stemLean = -0.2;
        break;
      case 11:
        stretch = 1 + 0.022 * sin(age * 6) + 0.018 * cos(age * 10);
        up += 0.042 * sin(age * 5);
        stemLean = 0.09 * sin(age * 4);
        break;
      case 12:
        stretch = 1 + 0.043 * cos(clock * TAU * 0.61);
        dim = 1 - 0.17 * cos(clock * TAU * 0.61);
        break;
      case 13:
        up += 0.16 * sin(clock * 1.6);
        right += 0.27 * sin(clock * 0.8);
        roll += 0.19 * sin(clock * 0.8);
        break;
      case 14:
        turn += TAU * (age / 4 - sin((TAU * age) / 4) / TAU);
        roll += 0.27 * cos((TAU * age) / 4);
        up += 0.12 * sin((TAU * age) / 4);
        break;
      case 15: {
        // Up and down: rises and sinks twice a beat, a touch taller while
        // rising. Its pose sits low and its leaf stays still, so at the top
        // it is no higher than Wait, inside the floating fruit's canvas.
        const swing = (TAU * age) / 1.9;
        up += 0.16 * sin(swing);
        stretch = 1 + 0.03 * cos(swing);
        stemLean = 0.05 + 0.04 * cos(swing);
        bob *= 0.3;
        break;
      }
      case 16: {
        // Look around: to one side, then the other, with a glance up and
        // down on the way; the stem trails behind.
        const side = lingering(sin((TAU * beat) / 3.8));
        turn += 0.85 * side;
        right += 0.05 * side;
        tilt += 0.07 * sin((2 * TAU * beat) / 3.8);
        stemLean = 0.05 - 0.12 * side;
        break;
      }
      case 17: {
        // Nod: three nods to a beat.
        const nod = sin((3 * TAU * beat) / 3.8);
        tilt += 0.22 * nod;
        up -= 0.02 * nod;
        stemLean = 0.05 + 0.06 * nod;
        break;
      }
      case 18: {
        // Shake: no, four times to a beat.
        const shake = sin((4 * TAU * beat) / 3.8);
        turn += 0.42 * shake;
        roll += 0.05 * shake;
        stemLean = 0.05 - 0.08 * shake;
        break;
      }
      case 19: {
        // Peek: leans out to one side, stays, and comes back.
        const out = lingering(sin((PI * beat) / 3.8) * 1.4);
        right += 0.22 * out;
        roll -= 0.28 * out;
        turn += 0.3 * out;
        stemLean = 0.05 + 0.1 * out;
        break;
      }
      case 20: {
        // Bounce: two hops to a beat, squashed on landing.
        const hop = abs(sin((TAU * beat) / 3.8));
        up += 0.13 * hop;
        stretch = 0.95 + 0.08 * hop;
        stemLean = 0.05 + 0.08 * (1 - hop);
        bob *= 0.2;
        break;
      }
      case 21: {
        // Wobble: rocks from side to side on its base.
        const rock = sin((2 * TAU * beat) / 3.8);
        roll += 0.3 * rock;
        right += 0.1 * rock;
        stemLean = 0.05 - 0.1 * rock;
        break;
      }
      case 22: {
        // Curious: tips its head to one side and leans in.
        const lean = lingering(sin((PI * beat) / 3.8) * 1.4);
        roll += 0.3 * lean;
        tilt += 0.12 * lean;
        turn += 0.18 * lean;
        stemLean = 0.05 + 0.14 * lean;
        break;
      }
      case 23:
        // Sleep: dim, slumped, breathing slowly, its leaf drooping.
        dim = 0.6;
        stretch = 1 + 0.025 * sin(clock * 1.1);
        stemLean = 0.42;
        leafLean = 3.3;
        bob *= 0.25;
        break;
      case 24: {
        // Dance: steps from side to side with a hop on each.
        const step = sin((2 * TAU * beat) / 3.8);
        right += 0.2 * step;
        roll += 0.22 * step;
        up += 0.08 * abs(step);
        turn += 0.3 * sin((TAU * beat) / 3.8);
        stemLean = 0.05 - 0.1 * step;
        break;
      }
      case 25: {
        // Wave: its stem and leaf wave, five times to a beat.
        const wave = sin((5 * TAU * beat) / 3.8);
        stemLean = 0.22 + 0.2 * wave;
        leafLean = 0.3 * wave;
        roll += 0.03 * wave;
        break;
      }
      default:
        break;
    }
    // Without a leaf the fruit sits higher; without symbols, a little right.
    if (!look.leaf) up += 0.23;
    if (!look.symbols && motion < GOODBYE) right += 0.045;
    if (motion === 1) up -= 0.115;
    if (motion === 2) up -= 0.06;
    // The symbol follows the move being made, not one being blended out of.
    if (motion === state.motion) {
      state.beat = beat;
      state.swell = bump;
    }
    const stemTurn =
      motion === OFFLINE
        ? -1.3
        : motion === GOODBYE
          ? -0.37
          : motion === RETRY
            ? -0.47
            : 0;
    return {
      turn,
      tilt,
      roll,
      right,
      up,
      stretch,
      stemLean,
      dim,
      leafLean,
      bob,
      stemTurn,
    };
  }

  /**
   * The move's target pose, which a smooth look blends into from the last
   * move's over MOVE_BLEND_SECONDS, so a new move never snaps the fruit.
   */
  function blendedTarget() {
    const target = motionTarget();
    const { look, leavingMotion, leavingAge, age } = state;
    if (!look.smooth || leavingMotion < 0 || age >= MOVE_BLEND_SECONDS) {
      return target;
    }
    const from = motionTarget(leavingMotion, leavingAge + age);
    const along = age / MOVE_BLEND_SECONDS;
    const share = along * along * (3 - 2 * along);
    const blended = {};
    for (const key of Object.keys(target)) {
      // The turn goes the short way round, as the lean follows it.
      const gap =
        key === "turn"
          ? atan2(sin(target.turn - from.turn), cos(target.turn - from.turn))
          : target[key] - from[key];
      blended[key] = from[key] + share * gap;
    }
    return blended;
  }

  /**
   * Eases every part towards the move's pose: `seconds` of easing, or all
   * the way with `snap`. Then sets the curator's own view on top.
   */
  function pose(seconds, snap = false) {
    const target = blendedTarget();
    const share = snap ? 1 : 1 - exp(-seconds * 10);
    const follow = (object, key, value) => {
      object[key] += share * (value - object[key]);
    };
    const { clock } = state;
    const lean = moveTurn.rotation;
    const turn = frontTurn(target.turn);
    lean.y += share * atan2(sin(turn - lean.y), cos(turn - lean.y));
    follow(lean, "x", target.tilt);
    follow(lean, "z", target.roll + 0.026 * sin(clock * 2.28));
    follow(viewTurn.position, "x", target.right);
    follow(viewTurn.position, "y", target.up + target.bob - 0.12);
    follow(body.scale, "y", target.stretch);
    body.scale.x = 1 / sqrt(body.scale.y);
    follow(stem.rotation, "y", target.stemTurn);
    follow(stem.rotation, "z", target.stemLean + 0.064 * sin(clock * 2.5));
    follow(leaf.rotation, "z", target.leafLean - target.stemLean * 0.94);
    state.dim += share * (target.dim - state.dim);
    state.fieldHeight +=
      share * (fieldHeight(state.motion) - state.fieldHeight);
    viewTurn.rotation.set(state.pitch, state.yaw, 0);
  }

  function glassPainter(resolution) {
    if (!glass || resolution !== glassResolution) {
      glass = createGlassPainter(mesh, resolution);
      glassResolution = resolution;
      glassAge = Infinity;
    }
    return glass;
  }

  /**
   * Whether this frame lays the glass's last picture again instead of
   * shading it afresh, which a drawing with `glassEvery` above 1 does between
   * its shadings. Counts the frame.
   */
  function reusesGlass(drawing) {
    glassAge = glassAge + 1 < drawing.glassEvery ? glassAge + 1 : 0;
    return glassAge > 0;
  }

  return {
    get motion() {
      return state.motion;
    },
    get field() {
      return state.field;
    },
    get zoom() {
      return state.zoom;
    },
    get look() {
      return state.look;
    },
    setLook,
    setMotion,
    advance,
    pose,
    /**
     * Pointed at, or left again. Pointed at, a look with "Show moves on
     * hover" starts on its next move at once; left, it goes back to its own.
     */
    setAwake(isAwake) {
      if (isAwake === state.awake) return;
      state.awake = isAwake;
      if (!state.look.hoverMoves) return;
      setMotion(
        isAwake ? (state.motion + 1) % MOTIONS.length : state.look.motion,
      );
    },
    /**
     * Makes one of its idle moves now, if its look has them and it is left
     * alone: for a fruit that rests between them, whose clock stands still.
     * Returns whether it began one.
     */
    idleNow() {
      const { look } = state;
      const free = idles && look.idleMoves && !look.cycle;
      if (!free || state.idling || state.awake || state.holding) return false;
      startIdleMove();
      return true;
    },
    /** Pressed or touched: no cycling or gliding while held. */
    hold(isHeld) {
      state.holding = isHeld;
    },
    /** Turns by `yaw` and tilts by `pitch` radians, as a drag does. */
    rotateBy(yaw, pitch) {
      if (lockedToFront()) return;
      state.idleFor = 0;
      state.yaw += yaw;
      state.pitch = clamp(state.pitch + pitch, -PITCH_LIMIT, PITCH_LIMIT);
    },
    /**
     * A drag on the Studio's stage by (dx, dy) CSS pixels: turns with the
     * pointer's speed, which carries on as a glide once let go, and tilts.
     */
    dragBy(dx, dy) {
      if (lockedToFront()) return;
      state.idleFor = 0;
      state.yawSpeed = clamp(dx * 0.009, -0.14, 0.14);
      state.yaw += state.yawSpeed;
      state.pitch = clamp(state.pitch + dy * 0.008, -PITCH_LIMIT, PITCH_LIMIT);
    },
    /** Lets go of a turn at `yawSpeed` radians per millisecond. */
    glide(yawSpeed) {
      if (lockedToFront()) return;
      state.yawSpeed = clamp((yawSpeed * 1000) / 30, -0.14, 0.14);
    },
    /** Turns by `yaw` radians, easing in. */
    spin(yaw) {
      if (lockedToFront()) return;
      state.turnLeft += yaw;
    },
    stop() {
      state.yawSpeed = 0;
      state.turnLeft = 0;
    },
    zoomBy(factor) {
      state.zoom = clamp(state.zoom * factor, ZOOM_RANGE.min, ZOOM_RANGE.max);
    },
    setView({ pitch = 0, yaw = 0, zoom = 1 } = {}) {
      state.pitch = clamp(pitch, -PITCH_LIMIT, PITCH_LIMIT);
      state.yaw = yaw;
      state.zoom = clamp(zoom, ZOOM_RANGE.min, ZOOM_RANGE.max);
    },
    get view() {
      return { pitch: state.pitch, yaw: state.yaw, zoom: state.zoom };
    },
    /** Back to facing the curator, unzoomed and still. */
    resetView() {
      state.pitch = 0;
      state.yaw = 0;
      state.yawSpeed = 0;
      state.turnLeft = 0;
      state.zoom = 1;
    },
    /** The energy pulse: rings spread out and the lightning flares. */
    pulse() {
      state.surgeAt = state.clock;
    },
    /** Back to the start of the clock and the move, as on a fresh page. */
    restart() {
      state.clock = START_CLOCK;
      state.surgeAt = -10;
      state.field = state.look.mode;
      state.fieldTimer = 0;
      state.fieldFade = 1;
      setMotion(state.look.motion);
      state.leavingMotion = -1;
      catchUpField();
      updateDrawnLook();
      pose(0, true);
    },
    /**
     * Where the move's reaction symbol goes on a `width` x `height` stage
     * whose fruit is `unit` CSS pixels to its unit, or null when it hides.
     */
    symbolPlacement(width, height, unit, lift = 0) {
      const { look, motion, clock, beat, swell, zoom, yaw, pitch, holding } =
        state;
      const shows =
        look.symbols &&
        zoom < 1.32 &&
        !holding &&
        abs(sin(yaw / 2)) < 0.55 &&
        abs(pitch) < 0.65;
      if (!shows) return null;
      const scale = unit * zoom;
      const spin =
        motion === WAIT
          ? 180 * clamp((beat - 1.4) * 2, 0, 1)
          : motion === RETRY
            ? 360 * swell
            : 0;
      return {
        left: width / 2 + scale * (motion === GOODBYE ? -1.34 : 1.23),
        top:
          height / 2 -
          scale * (lift + SYMBOL_HEIGHTS[motion] + 0.045 * sin(2 * clock)),
        rotate: spin,
        scale: 1 + swell * 0.14,
      };
    },
    /**
     * Where the fruit's body is on a `width` x `height` picture drawn at
     * `unit` CSS pixels to the unit and raised by `lift`: its centre (left,
     * top) and the radius it reaches, in CSS pixels. Call after paint.
     */
    bodyPlacement(width, height, unit, lift = 0) {
      const scale = unit * state.zoom;
      const [x, y] = toCanvas(body);
      const e = body.matrixWorld.elements;
      return {
        left: width / 2 + x * scale,
        top: height / 2 + (y - lift) * scale,
        radius: Math.hypot(e[0], e[1], e[2]) * scale,
      };
    },
    /**
     * Draws the fruit on `g`'s whole canvas, `unit` CSS pixels to the fruit's
     * unit at `ratio` device pixels to the CSS pixel. `glassPixels` sizes the
     * glass picture: smaller is faster, and softer. `lift` raises the whole
     * picture by that many of the fruit's units. Without `backdrop` the
     * starfield is left out, for a fruit floating on the page. `light` draws
     * the light drawing (DRAWINGS), for a slow computer. Either is drawn as
     * finely as a picture of this size needs (drawingFor).
     */
    paint(
      g,
      { unit, ratio, glassPixels, lift = 0, backdrop = true, light = false },
    ) {
      root.updateMatrixWorld();
      const drawing = drawingFor(light, unit * state.zoom, ratio);
      const paintGlass = glassPainter(glassPixels);
      const scale = unit * state.zoom * ratio;
      paintScene(g, {
        scale,
        lift,
        backdrop,
        drawing,
        reuseGlass: reusesGlass(drawing),
        ratio,
        state,
        body,
        stem,
        leaf,
        mesh: plumMesh(outlineGrid(scale)),
        paintGlass,
      });
    },
    /** How many glass pixels match the page's own softness at this size. */
    glassPixelsFor(unit, ratio) {
      const drawn = GLASS_SPAN * unit * state.zoom * ratio;
      return clamp(Math.round(drawn / 2.44 / 16) * 16, 96, 480);
    },
  };
}

// ————— The painter —————

function canvasHelpers(g) {
  // The graphics-card painter (auroraGl) takes a whole line, sheet, dot or
  // strand in one call, where a 2D canvas is told it point by point.
  const onCard = Boolean(g.isAuroraGl);
  const trace = onCard
    ? (points, close = false) => g.path(points, close)
    : (points, close = false) => {
        g.beginPath();
        g.moveTo(points[0][0], points[0][1]);
        for (let i = 1; i < points.length; i++)
          g.lineTo(points[i][0], points[i][1]);
        if (close) g.closePath();
      };
  /** The sheet between two edges that run the same way, as the path. */
  const strip = onCard
    ? (edge, other) => g.strip(edge, other)
    : (edge, other) => trace(edge.concat(other.slice().reverse()), true);
  const fill = (style) => {
    g.fillStyle = style;
    g.fill();
  };
  const stroke = (style, width) => {
    g.strokeStyle = style;
    g.lineWidth = width;
    g.stroke();
  };
  const dot = onCard
    ? (x, y, radius, style) => g.dot(x, y, radius, style)
    : (x, y, radius, style) => {
        g.beginPath();
        g.arc(x, y, radius, 0, TAU);
        fill(style);
      };
  const grad = (from, to, stops) => {
    const gradient = g.createLinearGradient(from[0], from[1], to[0], to[1]);
    stops.forEach((color, i) =>
      gradient.addColorStop(i / (stops.length - 1), color),
    );
    return gradient;
  };
  const ray = (point, radius, color) => {
    const [x, y] = point;
    const gradient = g.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, `${color.slice(0, 7)}00`);
    dot(x, y, radius, gradient);
  };
  const colorline = (points, style, width, alpha) => {
    trace(points);
    g.globalAlpha = clamp(alpha, 0, 1);
    stroke(style, width);
  };
  /**
   * A line with a soft glow of wider, fainter copies around it: nine of them,
   * or in the light drawing one copy as bright as the nine together.
   */
  const strandOf = (look, drawing) => (points, stops, width, alpha, boost) => {
    const paint = grad(points[0], points[points.length - 1], stops);
    if (onCard && g.globalCompositeOperation === "lighter") {
      const glow = look.glow ? (drawing.glowLayers === 1 ? 1 : 2) : 0;
      g.strand(points, paint, width, alpha, boost, glow);
      // As the last of the lines below leaves it.
      g.globalAlpha = clamp(alpha, 0, 1);
      return;
    }
    if (look.glow && drawing.glowLayers === 1) {
      colorline(points, paint, width * 7.5, alpha * 0.2 * boost);
    } else if (look.glow) {
      for (let k = 2; k <= 10; k++) {
        colorline(
          points,
          paint,
          width * k * 1.55,
          alpha * 0.103 * boost * exp(-0.048 * k * k),
        );
      }
    }
    colorline(points, paint, width * 5, alpha * 0.067 * boost);
    colorline(points, paint, width * 2.5, alpha * 0.21 * boost);
    colorline(points, paint, width, alpha);
  };
  return { trace, strip, fill, stroke, dot, grad, ray, colorline, strandOf };
}

/** A point in `object`'s units, on the canvas (y down) with its depth. */
function toCanvas(object, x = 0, y = 0, z = 0) {
  const e = object.matrixWorld.elements;
  return [
    e[0] * x + e[4] * y + e[8] * z + e[12],
    -(e[1] * x + e[5] * y + e[9] * z + e[13]),
    e[2] * x + e[6] * y + e[10] * z + e[14],
  ];
}

/**
 * The fruit's outline as seen: the farthest its surface reaches each way, as
 * one point in `every` of OUTLINE_STEPS round it.
 */
function outlineOf(mesh, m, cx, cy, every) {
  const { positions, count, columns, angles, reaches } = mesh;
  const outline = new Float32Array(OUTLINE_STEPS);
  const perRadian = OUTLINE_STEPS / TAU;
  const spread = (a, b) => {
    if (reaches[a] < 0.27 || reaches[b] < 0.27) return;
    let from = angles[a];
    let to = angles[b];
    if (to - from > OUTLINE_STEPS / 2) from += OUTLINE_STEPS;
    if (from - to > OUTLINE_STEPS / 2) to += OUTLINE_STEPS;
    for (let k = Math.ceil(min(from, to)); k <= max(from, to); k++) {
      const share = (k - from) / (to - from || 1);
      const slot = k % OUTLINE_STEPS;
      outline[slot] = max(
        outline[slot],
        reaches[a] + (reaches[b] - reaches[a]) * share,
      );
    }
  };
  for (let i = 0; i < count; i++) {
    const p = i * 3;
    const x =
      m[0] * positions[p] + m[4] * positions[p + 1] + m[8] * positions[p + 2];
    const y =
      -m[1] * positions[p] - m[5] * positions[p + 1] - m[9] * positions[p + 2];
    reaches[i] = x * x + y * y;
    angles[i] = atan2(y, x) * perRadian + OUTLINE_STEPS;
    if (i % (columns + 1)) spread(i - 1, i);
    if (i > columns) spread(i - columns - 1, i);
  }
  const at = (k) => outline[(k + OUTLINE_STEPS) % OUTLINE_STEPS];
  return Array.from({ length: OUTLINE_STEPS / every }, (_, point) => {
    const k = point * every;
    const angle = k / perRadian;
    const radius = sqrt(
      (at(k - 2) + 4 * at(k - 1) + 6 * at(k) + 4 * at(k + 1) + at(k + 2)) / 16,
    );
    return [cx + radius * cos(angle), cy + radius * sin(angle)];
  });
}

function paintStars(g, dot, clock) {
  for (let i = 0; i < STARS.length; i += 3) {
    dot(
      STARS[i] + 0.045 * sin(i + clock),
      STARS[i + 1] + 0.08 * cos(i + clock * 0.4),
      0.0015 + (0.0018 * (i % 7)) / 6,
      `rgba(156,185,255,${0.25 + 0.21 * sin(clock + i)})`,
    );
  }
}

/** A bright four-pointed star with a soft halo, as on the stem's tip. */
function flamePainter(g, helpers, colors) {
  const { ray, trace, fill } = helpers;
  return (point, size, alpha) => {
    g.save();
    g.globalCompositeOperation = "lighter";
    g.globalAlpha = alpha;
    ray(point, size * 2, `${colors.start}eb`);
    ray(point, size, "#fff5ffdb");
    for (let k = 0; k < 4; k++) {
      const angle = (k * PI) / 2 + 0.57;
      const reach = size * (k % 2 ? 1.25 : 2.3);
      const half = size * 0.09;
      trace(
        [
          [point[0] - sin(angle) * half, point[1] + cos(angle) * half],
          [point[0] + cos(angle) * reach, point[1] + sin(angle) * reach],
          [point[0] + sin(angle) * half, point[1] - cos(angle) * half],
        ],
        true,
      );
      fill("#fffaff");
    }
    g.restore();
  };
}

/** A translucent sheet between two edges of `curveAt`, edged with a strand. */
function sheetPainter(g, helpers, strand, drawing) {
  const { strip, fill, grad, colorline } = helpers;
  const { sheetStrips: strips, sheetSteps: steps, sheetLines } = drawing;
  return (curveAt, stops, alpha, widthScale = 1) => {
    const edge = (across) =>
      Array.from({ length: steps + 1 }, (_, k) => curveAt(k / steps, across));
    const first = edge(0);
    let previous = first;
    const last = edge(1);
    const paint = grad(first[0], first[steps], stops);
    for (let k = 1; k <= strips; k++) {
      const share = k / strips;
      const current = k === strips ? last : edge(share);
      strip(previous, current);
      // Lit as the page's twelve strips are at this strip's middle, so
      // fewer, wider strips shine as brightly (with twelve, lit is the share).
      const lit = share - 0.5 / strips + 0.5 / 12;
      g.globalAlpha =
        alpha * (0.116 + 0.4 * (1 - lit) ** 2 + 0.065 * cos(lit * PI * 1.5));
      fill(paint);
      // The sheet's far edge always, the hairlines between its strips only
      // where they are wide enough to show.
      if (k === strips) colorline(current, paint, 0.0035, alpha * 0.32);
      else if (sheetLines) colorline(current, paint, 0.0035, alpha * 0.081);
      previous = current;
    }
    strand(first, stops, 0.009 * widthScale, alpha, 1);
  };
}

/** The silk ribbon round the fruit, its back half or its front half. */
function paintRibbon(g, helpers, scene, behind) {
  const { look, colors, body, cx, cy, time, strength, drawing } = scene;
  const { grad, colorline, dot } = helpers;
  const { ribbonLayers, ribbonSteps, ribbonSparks } = drawing;
  const drift = time * 0.63;
  const ribbonPoint = (angle, share) => {
    let radius =
      1.107 +
      0.052 * sin(angle * 3 + drift) +
      0.076 * share * cos(angle * 2 + drift);
    const height =
      -0.562 +
      0.215 * sin(angle + 0.35 * sin(drift)) +
      0.142 * sin(2 * angle + drift) +
      0.185 * share * (0.28 + 0.72 * sin(angle - drift * 0.6) ** 2);
    radius *= sqrt(1 - 0.84 * height * height);
    return toCanvas(body, radius * sin(angle), height, radius * cos(angle));
  };
  const stops = [
    colors.end,
    mixColor(colors.end, "#ffffff", 0.34),
    colors.center,
    colors.start,
    mixColor(colors.start, "#ffffff", 0.19),
  ];
  g.save();
  g.globalCompositeOperation = "lighter";
  for (let layer = 0; layer <= ribbonLayers; layer++) {
    const share = layer / ribbonLayers;
    const drawRun = (run) => {
      if (run.length < 2) return;
      const paint = grad([cx - 1.3, cy], [cx + 1.3, cy], stops);
      colorline(
        run,
        paint,
        0.09 / ribbonLayers,
        (0.054 + 0.24 * (1 - share) ** 3) * strength,
      );
      if (layer === 0 || layer === ribbonLayers) {
        colorline(run, paint, 0.044, 0.064 * strength);
        colorline(run, paint, 0.018, 0.18 * strength);
        colorline(run, paint, 0.004, (layer === 0 ? 0.9 : 0.43) * strength);
      }
    };
    const run = [];
    for (let k = 0; k <= ribbonSteps; k++) {
      const point = ribbonPoint(-PI + (TAU * k) / ribbonSteps, share);
      if (behind ? point[2] < 0.016 : point[2] > -0.016) run.push(point);
      else if (run.length) {
        drawRun(run);
        run.length = 0;
      }
    }
    drawRun(run);
  }
  if (look.sparks) {
    for (let k = 0; k < ribbonSparks; k++) {
      const point = ribbonPoint(
        k * 2.39996 + time * 0.22,
        0.4 + 0.8 * sin(k * 6.14),
      );
      if (point[2] < 0 !== behind) continue;
      g.globalAlpha = strength * (0.35 + 0.33 * sin(k * 353 + time * 2));
      dot(
        point[0],
        point[1] + 0.04 * sin(k * 92),
        0.0019 + (0.0029 * (k % 5)) / 4,
        "#def8ff",
      );
    }
  }
  g.restore();
}

/** The glass body: dark fill, glass shading, light sheets, seam and shimmer. */
function paintShell(g, helpers, scene) {
  const {
    look,
    colors,
    body,
    cx,
    cy,
    time,
    strength,
    matrix,
    outline,
    glowBlur,
    drawing,
  } = scene;
  const { trace, fill, dot, strand, sheet } = helpers;
  const { primary, mid, accent } = colors;
  const drift = time * 0.63;
  g.save();
  trace(outline, true);
  // A blurred shadow is the dearest thing on the canvas: the light drawing
  // leaves it to the soft glow already painted behind the fruit.
  g.shadowBlur = look.glow && drawing.bodyShadow ? glowBlur : 0;
  g.shadowColor = mid;
  // See-through: the dark body and its glass fade, and the glass's light is
  // added instead, so its reflections stay on a clear body.
  const clear = look.clarity / 100;
  const shine = look.shine / 100;
  const alpha = g.globalAlpha;
  g.globalAlpha = alpha * (1 - clear);
  fill(mixColor(mid, "#030522", 0.51));
  g.shadowBlur = 0;
  g.shadowColor = "transparent";
  g.clip();
  // The graphics card lights the glass afresh for nothing, so only a 2D
  // canvas lays its last picture again.
  if (scene.reuseGlass && !g.isAuroraGl) scene.paintGlass.again(g, cx, cy);
  else scene.paintGlass(g, matrix, cx, cy, time, colors.glass, shine);
  if (clear > 0) {
    g.globalAlpha = alpha * clear * 0.22;
    g.globalCompositeOperation = "lighter";
    scene.paintGlass.again(g, cx, cy);
  }
  g.globalAlpha = alpha;
  g.globalCompositeOperation = "lighter";
  const facing = atan2(matrix[2], matrix[10]);
  const onPlum = (down, around) => toCanvas(body, ...plumShape(down, around));
  for (const side of [-1, 1]) {
    sheet(
      (along, across) =>
        onPlum(
          along * PI,
          facing +
            side *
              (0.87 +
                0.58 * sin(3.86 * along + 0.34 * sin(drift + side)) +
                0.52 * across +
                0.13 * cos(6 * along + drift)),
        ),
      ["#ecffff", `${primary}8f`, `${mid}00`, `${accent}48`, `${mid}ce`],
      0.43 * strength,
      0.66,
    );
  }
  for (const side of [-1, 1]) {
    sheet(
      (along, across) =>
        onPlum(
          along * PI,
          facing +
            side *
              (0.65 +
                0.72 * sin(3.4 * along + 0.19 * sin(drift + side)) +
                0.52 * across +
                0.36 * cos(5 * along + drift * 0.35)),
        ),
      [primary, `${mid}b6`, `${mid}00`, `${accent}6c`, `${primary}de`],
      0.6 * strength,
      0.55,
    );
  }
  const { seamSteps } = drawing;
  const seam = Array.from({ length: seamSteps + 1 }, (_, k) => {
    const down = (k / seamSteps) * PI;
    return onPlum(down, Math.atan(0.048 - 0.16 * cos(down)));
  });
  if (seam[Math.ceil(seamSteps / 2)][2] > 0) {
    strand(
      seam,
      ["#ffffff", `${primary}6a`, `${mid}15`, `${mid}36`, primary],
      0.003,
      0.46 * strength,
      1.3,
    );
  }
  if (look.trim) {
    for (let k = 0; k < drawing.shimmerDots; k++) {
      const height = ((k * 0.7642231) % 1) * 2 - 1;
      const point = onPlum(
        Math.acos(height),
        k * 2.399963 + sin(k * 193) * 0.166,
      );
      if (point[2] < 0) continue;
      const twinkle = sin(k * 274.73 + time * 0.87);
      g.globalAlpha = strength * (0.07 + 0.46 * twinkle ** 8);
      dot(
        point[0],
        point[1],
        (67e-5 + (0.00132 * (k % 11)) / 10) * (k % 97 === 0 ? 2.6 : 1),
        k % 4 ? primary : accent,
      );
    }
  }
  g.restore();
  // The rim, in four quarters that blend into each other.
  g.save();
  g.globalCompositeOperation = "lighter";
  const rimColors = [primary, accent, mid, primary, primary];
  const quarterLength = outline.length / 4;
  for (let k = 0; k < 4; k++) {
    // Each runs on to the next one's first point, the last to the first's.
    const quarter = Array.from(
      { length: quarterLength + 1 },
      (_, step) => outline[(k * quarterLength + step) % outline.length],
    );
    strand(
      quarter,
      [
        rimColors[k],
        mixColor(rimColors[k + 1], "#ffffff", 0.33),
        rimColors[k + 1],
      ],
      0.004,
      0.68 * strength,
      1.2,
    );
  }
  g.restore();
}

/** The stem, and the leaf with its veins. */
function paintStemAndLeaf(g, helpers, scene) {
  const { look, colors, stem, leaf, time, strength, stemBase, drawing } = scene;
  const { fill, stroke, trace, strip, grad, colorline, strand, sheet, flame } =
    helpers;
  const { stemSteps, leafSteps, veinSteps } = drawing;
  const { primary, mid, petal } = colors;
  const leafPoint = (along, across) => {
    const width = max(0, sin(PI * along)) ** 0.86 * (1.14 - 0.31 * along);
    const offset = across - 0.5;
    return toCanvas(
      leaf,
      0.993 * along + 0.079 * width * offset,
      0.215 * along +
        0.082 * sin(TAU * along) +
        0.41 * width * offset +
        0.04 * along * sin(time * 1.68 + along * 3),
      width * (0.069 - 0.195 * abs(offset)) +
        0.21 * width * offset * cos(PI * along) +
        0.126 * sin(4 * along),
    );
  };
  g.save();
  const stemCurve = Array.from({ length: stemSteps + 1 }, (_, k) => {
    const t = k / stemSteps;
    return toCanvas(
      stem,
      0.162 * t ** 3 - 0.076 * sin(t * PI),
      0.467 * (1 - (1 - t) ** 1.47),
      0.042 * sin(PI * t),
    );
  });
  trace(stemCurve);
  stroke(
    grad(stemBase, stemCurve[stemSteps], [
      primary,
      mid,
      petal,
      mixColor(petal, "#ffffff", 0.51),
    ]),
    0.033,
  );
  g.globalCompositeOperation = "lighter";
  strand(stemCurve, [primary, "#cbfaff", petal, "#ffefff"], 0.009, 0.87, 1.12);
  g.globalCompositeOperation = "source-over";
  const leafEdge = (across) =>
    Array.from({ length: leafSteps + 1 }, (_, k) =>
      leafPoint(k / leafSteps, across),
    );
  const edgeA = leafEdge(0);
  const edgeB = leafEdge(1);
  const midrib = leafEdge(0.5);
  strip(edgeA, edgeB);
  fill(
    grad(
      edgeA[0],
      edgeA[leafSteps],
      [0.58, 0.38, 0.28, 0.39, 0.68].map((share) =>
        mixColor("#050928", petal, share),
      ),
    ),
  );
  g.globalCompositeOperation = "lighter";
  for (const side of [-1, 1]) {
    sheet(
      (along, across) => leafPoint(along, 0.5 + side * 0.5 * (1 - across)),
      [
        mixColor(petal, "#ffffff", 0.51),
        petal,
        mixColor(petal, look.match ? mid : petal, 0.42),
        petal,
      ],
      0.89,
      0.7,
    );
    for (let vein = 0; vein < 12; vein++) {
      const from = 0.024 + vein * 0.071 + 0.013 * side;
      const veinAt = (t) =>
        leafPoint(
          from + (0.245 - 0.183 * from) * t,
          0.5 + side * 0.493 * t ** 1.58,
        );
      const veinCurve = Array.from({ length: veinSteps + 1 }, (_, k) =>
        veinAt(k / veinSteps),
      );
      if (drawing.veinGlow) {
        strand(veinCurve, ["#ffffff", petal, `${petal}32`], 0.003, 0.6, 1.1);
      } else {
        // A vein is a hair's width at the assistant's sizes: one line, a
        // little wider and fainter, stands for it and its glow.
        colorline(
          veinCurve,
          grad(veinCurve[0], veinCurve[veinSteps], [
            "#ffffff",
            petal,
            `${petal}32`,
          ]),
          0.0075,
          0.5,
        );
      }
      for (let twig = 1; drawing.twigs && twig <= 4; twig++) {
        const startAt = twig * 0.173;
        const twigCurve = Array.from({ length: 12 }, (_, k) => {
          const t = startAt + ((1 - startAt) * k) / 11;
          return leafPoint(
            from + (0.245 - 0.183 * from) * t - 0.048 * (t - startAt),
            0.5 + side * 0.493 * t ** 1.58,
          );
        });
        colorline(twigCurve, petal, 0.0015, 0.26);
      }
    }
  }
  strand(midrib, ["#fffaff", petal, petal, "#fffaff"], 0.004, 0.92, 1.24);
  g.restore();
  flame(stemBase, 0.046 + 0.007 * sin(time * 2.3), 0.87 * strength);
}

function paintScene(
  g,
  {
    scale,
    lift,
    backdrop,
    drawing,
    reuseGlass,
    ratio,
    state,
    body,
    stem,
    leaf,
    mesh,
    paintGlass,
  },
) {
  const { canvas } = g;
  const { drawnLook: look, colors, clock, age, motion, surgeAt } = state;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, canvas.width, canvas.height);
  g.setTransform(
    scale,
    0,
    0,
    scale,
    canvas.width / 2,
    canvas.height / 2 - lift * scale,
  );
  g.globalAlpha = 1;
  g.globalCompositeOperation = "source-over";
  g.lineCap = "round";
  g.lineJoin = "round";
  const base = canvasHelpers(g);
  const strand = base.strandOf(look, drawing);
  const helpers = {
    ...base,
    strand,
    sheet: sheetPainter(g, base, strand, drawing),
    flame: flamePainter(g, base, colors),
  };
  const [cx, cy] = toCanvas(body);
  const time = clock;
  if (look.stars && backdrop) paintStars(g, base.dot, clock);
  if (look.glow) base.ray([cx, cy], 1.62, `${colors.mid}3d`);
  g.globalAlpha = min(1, state.dim);
  const matrix = body.matrixWorld.elements;
  const outline = outlineOf(mesh, matrix, cx, cy, drawing.outlineEvery);
  const strength = min(1, state.dim);
  const scene = {
    look,
    colors,
    body,
    stem,
    leaf,
    cx,
    cy,
    time,
    strength,
    matrix,
    outline,
    // The page blurs its glow 18 device pixels round a fruit about 258 CSS
    // pixels to the unit; a smaller fruit gets a glow in proportion.
    glowBlur: 18 * ratio * min(1, scale / ratio / FULL_SIZE_UNIT),
    paintGlass,
    drawing,
    reuseGlass,
    stemBase: toCanvas(stem),
    // A point in the body's units on the canvas, for the glasses.
    project: (x, y, z) => toCanvas(body, x, y, z),
  };
  const since = clock - surgeAt;
  const place = { look, colors, cx, cy, time, strength, since };
  paintEffects(g, helpers, place, "behind");
  g.globalAlpha = strength;
  if (look.veil) paintRibbon(g, helpers, scene, true);
  // The far half of worn glasses, which the body then hides.
  paintGlasses(g, helpers, scene, "behind");
  g.globalAlpha = strength;
  if (look.shell) paintShell(g, helpers, scene);
  const frame = {
    g,
    x: cx,
    y: cy,
    samples: outline,
    point: toCanvas,
    body,
    time,
    motion,
    detail: fieldDetailFor(drawing.field, drawing.along, drawing.across),
    trace: base.trace,
    strip: base.strip,
    ray: base.ray,
    grad: base.grad,
    colorline: base.colorline,
    dot: base.dot,
    flame: helpers.flame,
    // A see-through body softens the field's light too, or it would fill
    // the body and hide what is behind it.
    strength: strength * (1 - 0.45 * (look.clarity / 100)),
    age,
    kick: since < 1.5 ? sin((PI * since) / 1.5) ** 2 : 0,
    since,
    // A smooth look's own phase and height (else drawField works them out).
    phase: look.smooth ? state.fieldPhase : undefined,
    height: look.smooth ? state.fieldHeight : undefined,
  };
  if (look.overlay >= 0) {
    const overlayLook = {
      ...look,
      second: true,
      mode: look.overlay,
      gain: look.opacity,
      size: look.size * 0.81,
      complexity: 60,
      core: true,
      wings: false,
      arcs: false,
      sparks: false,
    };
    const overlayFrame = {
      ...frame,
      time: 5.14 - time * 0.52,
      kick: 0,
      phase: look.smooth ? state.overlayPhase : undefined,
    };
    drawField(overlayFrame, overlayLook, {
      start: colors.end,
      center: colors.center,
      end: colors.start,
    });
  }
  // A cycled field fades out as the next fades in (a smooth look only).
  const fading = look.smooth && state.fieldFade < 1 && state.fadingField >= 0;
  if (fading) {
    const leaving = {
      ...look,
      mode: state.fadingField,
      core: true,
      gain: look.gain * (1 - state.fieldFade),
      // Its pulse and orbit rings are the coming field's, drawn once.
      second: true,
      wings: false,
    };
    drawField(frame, leaving, colors);
  }
  drawField(
    frame,
    fading ? { ...look, gain: look.gain * state.fieldFade } : look,
    colors,
  );
  if (look.veil) paintRibbon(g, helpers, scene, false);
  const { stemBase } = scene;
  const stemShows =
    !look.shell ||
    stemBase[2] > -0.27 ||
    Math.hypot(stemBase[0] - cx, stemBase[1] - cy) > 0.56;
  if (look.leaf && stemShows) paintStemAndLeaf(g, helpers, scene);
  paintGlasses(g, helpers, scene, "front");
  paintEffects(g, helpers, place, "front");
  g.globalAlpha = 1;
  // The graphics-card painter draws the frame now; a 2D canvas already has.
  g.flush?.();
}
