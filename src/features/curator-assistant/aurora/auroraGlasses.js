/**
 * Glasses for the Aurora fruit: the frame shapes (GLASSES_SHAPES), where they
 * sit on the fruit, and the painter that draws them on its canvas.
 *
 * A pair is laid out flat first, in the fruit's units round the middle of the
 * lenses (u to the right, v up), then put on the fruit one of two ways
 * (GLASSES_FITS): worn, curved round its front with arms reaching back, so it
 * turns with the fruit and its far half hides behind the body; or flat on the
 * picture, always facing the curator.
 *
 * Painted in two layers, like the effects (paintScene in auroraScene.js):
 * what is behind the fruit's middle before its shell, the rest after its
 * leaf.
 */

import { mixColor } from "./auroraLook";

const { PI, sin, cos, abs, max, min, sign, atan2, hypot } = Math;
const TAU = PI * 2;
const clamp = (value, low, high) => min(high, max(low, value));

// Points round one lens: a multiple of 6 and of 10, so the hexagon's and the
// star's corners each land on one.
const LENS_STEPS = 60;
// The gap between the two lenses, and how high the lenses' middle sits above
// the fruit's, in the fruit's units.
const BRIDGE = 0.13;
const EYE_HEIGHT = 0.1;
// Worn: the frame follows a curve of this radius, this far in front of the
// fruit's middle, a little wider than the body so it stands off it.
const WRAP = 1.2;
const FRONT = 1.07;
// The arms hug the body at this radius and end this far round it.
const ARM_RADIUS = 1.04;
const ARM_END = PI * 0.62;
const ARM_STEPS = 24;
// The frame's line at 100% thickness, in the fruit's units.
const FRAME_WIDTH = 0.04;

// ————— Shapes —————

/**
 * A rounded outline: a circle at power 2, squarer as the power grows, with a
 * power of its own for the lower half.
 */
const superellipse =
  (power, powerBelow = power) =>
  (angle) => {
    const across = cos(angle);
    const up = sin(angle);
    const bend = 2 / (up < 0 ? powerBelow : power);
    return [sign(across) * abs(across) ** bend, sign(up) * abs(up) ** bend];
  };

/** An outline with straight sides through `corners`, in order. */
const cornered = (corners) => (angle) => {
  const along = (((angle / TAU) % 1) + 1) % 1;
  const place = along * corners.length;
  const from = corners[Math.floor(place) % corners.length];
  const to = corners[(Math.floor(place) + 1) % corners.length];
  const share = place - Math.floor(place);
  return [
    from[0] + (to[0] - from[0]) * share,
    from[1] + (to[1] - from[1]) * share,
  ];
};

const HEXAGON = Array.from({ length: 6 }, (_, k) => [
  cos((k * TAU) / 6),
  sin((k * TAU) / 6),
]);

// Five points, one straight up; the first corner is the one by the temple.
const STAR = Array.from({ length: 10 }, (_, k) => {
  const reach = k % 2 ? 0.5 : 1.08;
  const angle = PI / 10 + (k * TAU) / 10;
  return [reach * cos(angle), reach * sin(angle) - 0.06];
});

/** Each outline changed by `bend`, which takes and returns [x, y]. */
const bent = (outline, bend) => (angle) => bend(outline(angle));

/** The classic heart curve, fitted to the lens's box. */
function heart(angle) {
  const t = PI / 2 - angle;
  return [
    sin(t) ** 3,
    (13 * cos(t) - 5 * cos(2 * t) - 2 * cos(3 * t) - cos(4 * t) + 2.5) / 14.5,
  ];
}

/**
 * The frames. Each lens's outline is in a box of -1 to 1 (x away from the
 * nose, y up), `width` and `height` being half the lens's size in the fruit's
 * units. `hinge` is where round the outline the arm joins it.
 */
const SHAPES = Object.freeze({
  round: { width: 0.25, height: 0.25, outline: superellipse(2) },
  oval: { width: 0.3, height: 0.2, outline: superellipse(2) },
  square: { width: 0.24, height: 0.23, outline: superellipse(5) },
  rectangle: { width: 0.31, height: 0.17, outline: superellipse(6) },
  // Wider at the top, lifting a little towards the temples.
  classic: {
    width: 0.28,
    height: 0.21,
    outline: bent(superellipse(4), ([x, y]) => [
      x * (1 + 0.14 * y),
      y + 0.08 * x * max(0, y),
    ]),
  },
  // A teardrop: flatter on top, drooping towards the cheek.
  aviator: {
    width: 0.29,
    height: 0.26,
    doubleBridge: true,
    outline: bent(superellipse(2.6, 2.1), ([x, y]) =>
      y > 0 ? [x, y * 0.78] : [x * (1 - 0.1 * y * y) - 0.14 * y, y],
    ),
  },
  // The outer top corner sweeps up and out.
  cateye: {
    width: 0.28,
    height: 0.18,
    hinge: 0.62,
    outline: bent(superellipse(3), ([x, y]) => {
      const sweep = max(0, x) ** 2;
      return [x + 0.14 * sweep * max(0, y), y + 0.5 * sweep * (0.5 + 0.5 * y)];
    }),
  },
  // Straight across the top, round underneath.
  flattop: { width: 0.3, height: 0.2, outline: superellipse(9, 2.4) },
  // A bold bar over each lens, a thin wire under it.
  browline: {
    width: 0.27,
    height: 0.21,
    brow: true,
    outline: superellipse(3.2, 2.2),
  },
  hexagon: { width: 0.27, height: 0.25, outline: cornered(HEXAGON) },
  heart: { width: 0.28, height: 0.25, hinge: 0.3, outline: heart },
  star: { width: 0.29, height: 0.29, hinge: 0, outline: cornered(STAR) },
  // One lens across both eyes, notched for the nose.
  visor: {
    width: 0.64,
    height: 0.18,
    single: true,
    hinge: 0.2,
    outline: bent(superellipse(5, 3), ([x, y]) => [
      x,
      y < 0 ? y * (1 - 0.42 * Math.exp(-((x * 6) ** 2))) : y,
    ]),
  },
});

const shapeOf = (name) => SHAPES[name] ?? SHAPES.round;

const layouts = new Map();

/**
 * A frame laid out flat, in the fruit's units round the middle of the lenses:
 * its lenses (closed outlines), the bars between them, the bold brows of a
 * browline, and where each arm joins.
 */
function layoutOf(name) {
  if (layouts.has(name)) return layouts.get(name);
  const shape = shapeOf(name);
  const { width, height, outline, hinge = 0.42 } = shape;
  const middle = shape.single ? 0 : BRIDGE / 2 + width;
  const onLens = (side, [x, y]) => [side * (middle + x * width), y * height];
  const sides = shape.single ? [1] : [-1, 1];
  const lenses = sides.map((side) =>
    Array.from({ length: LENS_STEPS }, (_, k) =>
      onLens(side, outline((TAU * k) / LENS_STEPS)),
    ),
  );
  const bars = [];
  if (!shape.single) {
    // An arch between the lenses' inner edges, and for aviators a straight
    // bar over it.
    const [inner, low] = onLens(1, outline(PI - 0.3));
    bars.push(
      Array.from({ length: 9 }, (_, k) => [
        inner * (k / 4 - 1),
        low + 0.035 * sin((PI * k) / 8),
      ]),
    );
    if (shape.doubleBridge) {
      const [top, high] = onLens(1, outline(PI - 1.1));
      bars.push([
        [-top, high],
        [0, high - 0.012],
        [top, high],
      ]);
    }
  }
  const brows = shape.brow
    ? sides.map((side) =>
        Array.from({ length: 25 }, (_, k) =>
          onLens(side, outline(-0.3 + ((PI + 0.6) * k) / 24)),
        ),
      )
    : [];
  const [hingeX, hingeY] = onLens(1, outline(hinge));
  const layout = {
    shape,
    lenses,
    bars,
    brows,
    hinges: [
      [-hingeX, hingeY],
      [hingeX, hingeY],
    ],
  };
  layouts.set(name, layout);
  return layout;
}

// ————— A small picture of each frame, for the Studio —————

export const SKETCH_BOX = Object.freeze({ width: 96, height: 44 });
const SKETCH_SCALE = 62;

const sketchPath = (points, closed) =>
  `${points
    .map(
      ([u, v], i) =>
        `${i ? "L" : "M"}${(SKETCH_BOX.width / 2 + u * SKETCH_SCALE).toFixed(1)} ${(
          SKETCH_BOX.height / 2 -
          v * SKETCH_SCALE
        ).toFixed(1)}`,
    )
    .join("")}${closed ? "Z" : ""}`;

/**
 * A frame as SVG paths in SKETCH_BOX: its `frame`, and the bold `brow` of a
 * browline (else an empty string).
 */
export function glassesSketch(name) {
  const { lenses, bars, brows } = layoutOf(name);
  return {
    frame: [
      ...lenses.map((lens) => sketchPath(lens, true)),
      ...bars.map((bar) => sketchPath(bar, false)),
    ].join(""),
    brow: brows.map((brow) => sketchPath(brow, false)).join(""),
  };
}

// ————— Colours —————

// A frame's three tones: its highlight, its own colour and its shadow.
const FRAME_TONES = Object.freeze({
  gold: ["#fff3bf", "#e9b949", "#8a5a12"],
  silver: ["#ffffff", "#c3c9d4", "#5d6470"],
  rose: ["#ffe6dc", "#e6a08c", "#8c4a3c"],
  copper: ["#ffd9b8", "#cf7a45", "#6e3414"],
  gunmetal: ["#aab2c0", "#535b69", "#1b1f27"],
  black: ["#6b7280", "#1a1c22", "#000000"],
  white: ["#ffffff", "#f1f3f7", "#aeb4c0"],
  // Clear crystal: pale, and drawn see-through.
  glass: ["#ffffff", "#dcecff", "#9fb9dd"],
});
const GLASS_FRAME_ALPHA = 0.5;

/**
 * The frame's tones for one of GLASSES_FRAMES (the look's own by default):
 * light, base and dark, the dark edge that parts it from the fruit's glow,
 * and how solid it is drawn.
 */
export function frameTones(look, choice = look.glassesFrame) {
  let tones = FRAME_TONES[choice];
  if (choice === "palette") {
    const [start, center] = look.colors;
    tones = [
      mixColor(start, "#ffffff", 0.55),
      start,
      mixColor(center, "#000000", 0.35),
    ];
  } else if (choice === "custom" || !tones) {
    const own = look.glassesFrameOwn;
    tones = [
      mixColor(own, "#ffffff", 0.6),
      own,
      mixColor(own, "#000000", 0.55),
    ];
  }
  const [light, base, dark] = tones;
  return {
    light,
    base,
    dark,
    edge: mixColor(dark, "#000000", 0.5),
    alpha: choice === "glass" ? GLASS_FRAME_ALPHA : 1,
  };
}

// A lens's colours from its top to its bottom, how much of the tint slider it
// takes (`cover`), and how bright its glare is.
const LENS_TINTS = Object.freeze({
  clear: { stops: ["#f4fbff", "#cfe4ff"], cover: 0.3, glare: 0.3 },
  smoke: { stops: ["#07080d", "#3b4150"], cover: 1, glare: 0.22 },
  amber: { stops: ["#3a1c05", "#c9812d"], cover: 1, glare: 0.24 },
  blue: { stops: ["#08215c", "#4fa9ff"], cover: 1, glare: 0.24 },
  green: { stops: ["#0a3324", "#58c992"], cover: 1, glare: 0.24 },
  rose: { stops: ["#6d1840", "#ff9fc6"], cover: 1, glare: 0.24 },
  mirror: {
    stops: ["#f7fbff", "#8b9ab3", "#dfe7f2", "#5d6a80"],
    cover: 1,
    glare: 0.4,
  },
  goldmirror: {
    stops: ["#fff4bd", "#c98f24", "#ffe08a", "#8a5a12"],
    cover: 1,
    glare: 0.4,
  },
});

/**
 * The lens's tint for one of GLASSES_LENSES (the look's own by default), or
 * null for no lens.
 */
export function lensTint(look, choice = look.glassesLens) {
  if (choice === "none") return null;
  if (choice === "palette") {
    return { stops: [...look.colors], cover: 1, glare: 0.3 };
  }
  if (choice === "custom" || !LENS_TINTS[choice]) {
    const own = look.glassesLensOwn;
    return {
      stops: [
        mixColor(own, "#000000", 0.45),
        own,
        mixColor(own, "#ffffff", 0.4),
      ],
      cover: 1,
      glare: 0.24,
    };
  }
  return LENS_TINTS[choice];
}

/** A tint's one colour, for a flat lens. */
const flatTint = ({ stops }) =>
  mixColor(stops[0], stops[stops.length - 1], 0.5);

// ————— Putting a flat pair on the fruit —————

/**
 * Worn: bent round the fruit's front. `project` takes a point in the body's
 * units to the canvas, with its depth (auroraScene's toCanvas).
 */
function wornPlacer(project) {
  const bend = (u) => {
    const angle = u / WRAP;
    return [WRAP * sin(angle), FRONT - WRAP * (1 - cos(angle))];
  };
  return {
    place(u, v) {
      const [x, z] = bend(u);
      return project(x, v, z);
    },
    /** An arm from the hinge at (u, v) back round the body, hooked down. */
    arm(u, v) {
      const side = sign(u);
      const [x, z] = bend(abs(u));
      const from = atan2(x, z);
      const reach = hypot(x, z);
      return Array.from({ length: ARM_STEPS + 1 }, (_, k) => {
        const along = k / ARM_STEPS;
        const angle = from + (ARM_END - from) * along;
        const ease = min(1, along * 2.2);
        const radius =
          reach + (ARM_RADIUS - reach) * ease * ease * (3 - 2 * ease);
        const hook = max(0, (along - 0.78) / 0.22);
        return project(
          side * radius * sin(angle),
          v - 0.03 * along - 0.13 * hook * hook,
          radius * cos(angle),
        );
      });
    },
  };
}

/**
 * Flat on the picture, facing the curator whichever way the fruit turns: it
 * follows the body's place and its lean to the side, nothing else.
 */
function flatPlacer({ cx, cy, matrix }) {
  const lean = atan2(matrix[4], matrix[5]);
  const across = cos(lean);
  const down = sin(lean);
  return {
    place: (u, v) => [
      cx + u * across + v * down,
      cy + u * down - v * across,
      1,
    ],
    arm: null,
  };
}

function boxOf(outlines) {
  const box = {
    left: Infinity,
    right: -Infinity,
    top: Infinity,
    bottom: -Infinity,
  };
  for (const outline of outlines) {
    for (const [x, y] of outline) {
      box.left = min(box.left, x);
      box.right = max(box.right, x);
      box.top = min(box.top, y);
      box.bottom = max(box.bottom, y);
    }
  }
  return box;
}

/** This frame's glasses on the canvas: every part as points with depth. */
function glassesOnFruit(look, scene) {
  const layout = layoutOf(look.glassesShape);
  const scale = look.glassesSize / 100;
  const eye = EYE_HEIGHT + look.glassesHeight / 100;
  const flat = look.glassesFit === "face";
  const placer = flat ? flatPlacer(scene) : wornPlacer(scene.project);
  const put = (points) =>
    points.map(([u, v]) => placer.place(u * scale, eye + v * scale));
  const lenses = layout.lenses.map(put);
  const arms =
    placer.arm && look.glassesArms
      ? layout.hinges.map(([u, v]) => placer.arm(u * scale, eye + v * scale))
      : [];
  return {
    shape: layout.shape,
    flat,
    lenses,
    bars: look.glassesBridge ? layout.bars.map(put) : [],
    brows: layout.brows.map(put),
    arms,
    box: boxOf(lenses),
    width: FRAME_WIDTH * (look.glassesThickness / 100) * scale,
  };
}

// ————— In front of the fruit's middle, or behind it —————

/** Where the line from `from` to `to` crosses the fruit's middle. */
function crossing(from, to) {
  const share = from[2] / (from[2] - to[2]);
  return [
    from[0] + (to[0] - from[0]) * share,
    from[1] + (to[1] - from[1]) * share,
    0,
  ];
}

const isFront = (point) => point[2] >= 0;

/** The part of a closed outline in front of the fruit's middle, or behind. */
function outlineHalf(points, front) {
  const kept = [];
  for (let i = 0; i < points.length; i++) {
    const from = points[i];
    const to = points[(i + 1) % points.length];
    if (isFront(from) === front) kept.push(from);
    if (isFront(from) !== isFront(to)) kept.push(crossing(from, to));
  }
  return kept;
}

/** The stretches of a line in front of the fruit's middle, or behind. */
function lineRuns(points, front, closed = false) {
  const path = closed ? [...points, points[0]] : points;
  const runs = [];
  let run = [];
  for (let i = 0; i < path.length; i++) {
    const point = path[i];
    const kept = isFront(point) === front;
    if (i > 0 && kept !== (isFront(path[i - 1]) === front)) {
      const cross = crossing(path[i - 1], point);
      if (kept) {
        run = [cross];
      } else {
        run.push(cross);
        runs.push(run);
        run = [];
      }
    }
    if (kept) run.push(point);
  }
  runs.push(run);
  return runs.filter((stretch) => stretch.length > 1);
}

// ————— The painter —————

// A neon line's glow: wider, fainter copies under it.
const NEON_GLOW = Object.freeze([
  [7, 0.06],
  [4, 0.13],
  [2.2, 0.3],
  [1, 1],
]);

/**
 * How this look draws a frame line: returns (points, width), for GLASSES_STYLES'
 * flat colour, neon light, or shiny metal lit from above.
 */
function linePainter(g, helpers, look, tones, box, alpha) {
  const { colorline, grad } = helpers;
  const solid = alpha * tones.alpha;
  if (look.glassesStyle === "flat") {
    return (points, width) => colorline(points, tones.base, width, solid);
  }
  if (look.glassesStyle === "neon") {
    const glow = mixColor(tones.base, tones.light, 0.35);
    return (points, width) => {
      g.globalCompositeOperation = "lighter";
      for (const [spread, share] of NEON_GLOW) {
        colorline(points, glow, width * 0.6 * spread, alpha * share);
      }
      colorline(points, "#ffffff", width * 0.22, alpha * 0.85);
      g.globalCompositeOperation = "source-over";
    };
  }
  const middle = (box.left + box.right) / 2;
  const top = [middle, box.top - 0.03];
  const bottom = [middle, max(box.bottom, box.top + 0.02) + 0.03];
  const metal = grad(top, bottom, [
    tones.light,
    tones.base,
    tones.dark,
    tones.base,
    tones.light,
  ]);
  const glint = grad(top, bottom, [
    "#ffffffe6",
    "#ffffff00",
    "#ffffff00",
    "#ffffff66",
  ]);
  return (points, width) => {
    colorline(points, tones.edge, width * 1.4, solid * 0.5);
    colorline(points, metal, width, solid);
    colorline(points, glint, width * 0.32, alpha * 0.9);
  };
}

/** Two slanted bands of light across a lens, inside its outline. */
function paintGlare(g, helpers, outline, box, alpha) {
  const { trace, fill } = helpers;
  const wide = box.right - box.left;
  const band = (from, to, slant, share) => {
    trace(
      [
        [box.left + wide * from, box.top],
        [box.left + wide * to, box.top],
        [box.left + wide * (to - slant), box.bottom],
        [box.left + wide * (from - slant), box.bottom],
      ],
      true,
    );
    g.globalAlpha = clamp(alpha * share, 0, 1);
    fill("#ffffff");
  };
  g.save();
  trace(outline, true);
  g.clip();
  band(0.3, 0.52, 0.3, 1);
  band(0.64, 0.72, 0.3, 0.6);
  g.restore();
}

/** One lens, or the half of it on this side of the fruit. */
function paintLens(g, helpers, look, outline, tint, alpha) {
  if (!tint || outline.length < 3) return;
  const { trace, fill, grad } = helpers;
  const shiny = look.glassesStyle === "shiny";
  const cover = (look.glassesTint / 100) * tint.cover;
  const box = boxOf([outline]);
  trace(outline, true);
  // A neon frame's lens is fainter, so its light stays the brightest thing.
  g.globalAlpha = clamp(
    alpha * cover * (look.glassesStyle === "neon" ? 0.5 : 1),
    0,
    1,
  );
  if (!shiny) {
    fill(flatTint(tint));
    return;
  }
  const middle = (box.left + box.right) / 2;
  fill(
    grad(
      [middle, box.top],
      [middle, max(box.bottom, box.top + 0.01)],
      tint.stops,
    ),
  );
  paintGlare(g, helpers, outline, box, alpha * tint.glare);
}

/**
 * Paints the look's glasses on `g` (already in the fruit's units): the part
 * `behind` the fruit's middle, or the part in front of it. Glasses that face
 * the curator are all in front.
 *
 * @param {CanvasRenderingContext2D} g
 * @param {object} helpers - canvasHelpers' trace, fill, grad and colorline.
 * @param {object} scene - paintScene's scene: look, colors, cx, cy, matrix,
 *   strength, and project(x, y, z), a point in the body's units on the canvas.
 * @param {"behind" | "front"} layer
 */
export function paintGlasses(g, helpers, scene, layer) {
  const { look, strength } = scene;
  if (!look.glasses) return;
  const front = layer === "front";
  if (look.glassesFit === "face" && !front) return;
  // Laid out once a frame, for both layers.
  scene.glasses ??= glassesOnFruit(look, scene);
  const { shape, lenses, bars, brows, arms, box, width } = scene.glasses;
  const tint = lensTint(look);
  g.save();
  g.globalCompositeOperation = "source-over";
  g.lineCap = "round";
  g.lineJoin = "round";
  const line = linePainter(
    g,
    helpers,
    look,
    frameTones(look),
    box,
    clamp(strength, 0, 1),
  );
  const draw = (points, share, closed) => {
    for (const run of lineRuns(points, front, closed)) {
      line(run, width * share);
    }
  };
  for (const arm of arms) draw(arm, 0.8);
  for (const lens of lenses) {
    paintLens(g, helpers, look, outlineHalf(lens, front), tint, strength);
  }
  for (const lens of lenses) draw(lens, shape.brow ? 0.45 : 1, true);
  for (const bar of bars) draw(bar, 0.85);
  for (const brow of brows) draw(brow, 1.9);
  g.restore();
}
