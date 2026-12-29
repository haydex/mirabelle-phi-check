/**
 * The electric fields inside the Aurora fruit: their curves, the Studio's
 * small pictures of them, and how they are painted on a frame.
 *
 * Ported from the curator's Aurora Studio page; the numbers are that page's.
 */

import { mixColor } from "./auroraLook";

const { PI, sin, cos, max, min, pow, exp } = Math;
const TAU = PI * 2;

/** How many strands each field (FIELDS) is made of. */
export const FIELD_STRANDS = Object.freeze([2, 2, 3, 9, 6, 3]);

// How fast the field runs, and how tall it stands, under each move (MOTIONS).
const MOTION_FIELD_SPEED = [
  1, 1.37, 1.53, 1.92, 0.6, 1.45, 0.43, 0.68, 1.11, 0.78, 1.15, 1.5, 0.88, 0.65,
  1.21, 1.2, 0.9, 1.1, 1.5, 0.85, 1.4, 1.05, 0.8, 0.35, 1.45, 1.1,
];
const MOTION_FIELD_HEIGHT = [
  1, 1.04, 1, 0.92, 0.76, 0.97, 0.45, 0.8, 0.97, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
  1, 1, 1, 1, 0.6, 1, 1,
];

/** How fast the field runs under `motion`, for a scene that adds it up. */
export const fieldSpeed = (motion) => MOTION_FIELD_SPEED[motion];

/** How tall the field stands under `motion`, for a scene that eases it. */
export const fieldHeight = (motion) => MOTION_FIELD_HEIGHT[motion];
const STRAND_LIGHT = [1, 0.88, 0.74, 0.69, 0.8, 0.64];

/**
 * How finely a field is drawn: `usual` in the full drawing and `light` in the
 * light one, both for a picture as large as the Studio's stage. A smaller
 * picture gets fewer of each (fieldDetailFor), down to `least`.
 *
 * density: lines across all its strands, at 100% of the look's density.
 * steps, spiralSteps: points along a line (the Spiral field winds more).
 * glowLayers: wider, fainter copies under a bright line.
 * sparks: the share of its sparks drawn.
 * boltSteps, forkSteps: points along a lightning bolt and each of its forks.
 */
const FIELD_DETAILS = Object.freeze({
  light: Object.freeze({
    density: 40,
    steps: 36,
    spiralSteps: 52,
    glowLayers: 1,
    sparks: 0.4,
    boltSteps: 40,
    forkSteps: 10,
  }),
  usual: Object.freeze({
    density: 66,
    steps: 72,
    spiralSteps: 100,
    glowLayers: 3,
    sparks: 1,
    boltSteps: 80,
    forkSteps: 21,
  }),
  // The fewest of each that still give a field its shape, however small:
  // points along a line, then lines and sparks across the field.
  least: Object.freeze({
    along: Object.freeze({
      steps: 16,
      spiralSteps: 24,
      boltSteps: 20,
      forkSteps: 6,
    }),
    across: Object.freeze({ density: 24, sparks: 0.25 }),
  }),
});

const sizedDetails = new Map();

/**
 * The detail a field is drawn with: FIELD_DETAILS' `name` ("usual" or
 * "light") with the shares `along` and `across` of the usual counts that the
 * picture's size needs (auroraScene's detailFor; 1 and 1 on the Studio's
 * stage). Each is made once.
 */
export function fieldDetailFor(name, along, across) {
  const most = FIELD_DETAILS[name];
  if (along === 1 && across === 1) return most;
  const key = `${name} ${along} ${across}`;
  if (!sizedDetails.has(key)) {
    const detail = { ...most };
    const size = (leasts, share) => {
      for (const [count, least] of Object.entries(leasts)) {
        const sized = max(least, FIELD_DETAILS.usual[count] * share);
        // Every count is a whole number but the share of sparks.
        detail[count] = min(
          most[count],
          count === "sparks" ? sized : Math.round(sized),
        );
      }
    };
    size(FIELD_DETAILS.least.along, along);
    size(FIELD_DETAILS.least.across, across);
    sizedDetails.set(key, Object.freeze(detail));
  }
  return sizedDetails.get(key);
}

const THINK = 10;
const SPEAK = 11;
const PULSE = 12;
const SUCCESS = 1;
const ALERT = 2;
const ERROR = 3;

/**
 * A point on one strand of a field, in the fruit's own units.
 *
 * @param {number} field - Which field (FIELDS).
 * @param {number} along - 0 to 1 along the strand.
 * @param {number} across - -1 to 1 across the strand's ribbon.
 * @param {number} phase - The field's running time.
 * @param {number} strand - Which strand (FIELD_STRANDS).
 * @returns {[number, number, number]}
 */
export function fieldPoint(field, along, across, phase, strand) {
  const arch = sin(PI * along);
  const centred = 2 * along - 1;
  const turn = TAU * along;
  if (field === 0) {
    const side = strand ? -0.97 : 1;
    const drift = phase * (strand ? 0.79 : 1);
    const wave = 5.8 * along - drift + across * (strand ? 1.05 : 1.44);
    const height =
      0.127 * centred +
      side *
        pow(max(0, arch), 0.84) *
        (0.596 * sin(wave) +
          0.117 * sin(2.2 * wave + 1.2 * drift) +
          0.213 * across +
          0.056 * sin(8 * along + across));
    return [centred * 1.14, height, arch * (0.39 * cos(wave) + across * 0.122)];
  }
  if (field === 1) {
    const angle = turn * 1.38 + phase + strand * PI + 0.53 * across;
    return [
      1.14 * centred,
      0.612 * sin(angle) * (0.81 + 0.19 * arch),
      0.51 * cos(angle),
    ];
  }
  if (field === 2) {
    const angle =
      turn * 1.37 - phase + (strand * TAU) / 3 + across * (0.78 - 0.38 * along);
    const radius = 0.033 + 0.986 * along + 0.078 * across * arch;
    return [
      radius * cos(angle),
      radius * sin(angle),
      0.38 * cos(turn * 0.7 + across + phase * 0.43) * arch,
    ];
  }
  if (field === 3) {
    const angle =
      (TAU * strand) / 9 +
      phase * 0.147 +
      arch *
        (0.5 * sin(5 * along + phase + strand * 28) +
          0.14 * sin(13 * along - phase * 2 + strand) +
          across * 0.32);
    const radius = 0.048 + 0.957 * along;
    return [
      radius * cos(angle),
      radius * sin(angle),
      arch * 0.55 * sin(phase + 0.67 * strand + across),
    ];
  }
  if (field === 4) {
    const angle =
      phase * 0.28 +
      (strand * TAU) / 6 +
      0.41 * sin(TAU * along) +
      0.22 * across;
    const radius =
      0.12 +
      (0.78 + 0.105 * sin(phase * 1.2 + strand * 1.047) + across * 0.074) *
        arch;
    return [
      radius * cos(angle),
      radius * sin(angle),
      arch * 0.4 * cos(along * PI + phase * 0.4 + across),
    ];
  }
  const angle = turn * 1.85 + phase + (strand * TAU) / 3;
  return [
    centred * 1.085,
    arch *
      (0.57 * sin(angle) + 0.16 * cos(angle * 2.1 + across * 3)) *
      (1 + 0.31 * across),
    0.47 * arch * cos(angle + across),
  ];
}

const THUMBNAIL_WIDTH = 240;
const THUMBNAIL_HEIGHT = 124;
const THUMBNAIL_REACH = [92, 90, 59, 54, 58, 95];

/** The Studio's small picture of `field` in the palette's three colours. */
export function drawFieldThumbnail(canvas, field, colors) {
  const g = canvas.getContext("2d");
  canvas.width = THUMBNAIL_WIDTH;
  canvas.height = THUMBNAIL_HEIGHT;
  const reach = THUMBNAIL_REACH[field];
  // Aurora, Helix and Echo lie flat; the round fields keep their shape.
  const flat = field === 0 || field === 5 || field === 1;
  g.translate(THUMBNAIL_WIDTH / 2, THUMBNAIL_HEIGHT / 2);
  g.globalCompositeOperation = "lighter";
  const gradient = g.createLinearGradient(-reach, 0, reach, 0);
  colors.forEach((color, i) => gradient.addColorStop(i / 2, color));
  g.strokeStyle = gradient;
  for (let strand = 0; strand < FIELD_STRANDS[field]; strand++) {
    for (let line = -6; line <= 6; line++) {
      g.beginPath();
      for (let step = 0; step <= 100; step++) {
        const phase = field === 0 ? 1.3 : 0.4;
        const [x, y, z] = fieldPoint(
          field,
          step / 100,
          line / 6,
          phase,
          strand,
        );
        g.lineTo(reach * x, -(flat ? 65 : reach) * y + z * 9);
      }
      g.lineWidth = line === 0 ? 3 : 1.6;
      g.globalAlpha = line === 0 ? 0.95 : 0.24;
      if (field === 3 && line === 0) {
        g.shadowBlur = 8;
        g.shadowColor = colors[strand % 3];
      }
      g.stroke();
      g.shadowBlur = 0;
    }
  }
}

/** Where a strand runs, turned with the fruit and leaning as it turns. */
function strandPlacer(frame, look, phase) {
  const { point, body, time, motion, age, kick } = frame;
  const swell =
    motion === THINK
      ? sin(2 * phase) * 0.14
      : motion === SPEAK
        ? 0.26 * sin(6 * phase) * cos(2.2 * phase)
        : 0;
  const scale =
    look.size * 0.01 * (1 + 0.1 * kick + swell + 0.023 * sin(phase * 2));
  // The scene's eased height when it keeps one (a smooth look), so a new
  // move doesn't make the field jump taller or shorter.
  const height = frame.height ?? MOTION_FIELD_HEIGHT[motion];
  const m = body.matrixWorld.elements;
  const lean = 0.63 * sin(Math.atan2(m[8], m[10])) ** 3;
  const leanCos = cos(lean);
  const leanSin = sin(lean);
  const place = (x, y, z) => {
    let up = y;
    if (motion === ERROR) up += 0.048 * sin(41 * x + time * 9);
    if (motion === ALERT) up += 0.038 * cos(20 * x + phase * 3);
    const hop = 1 + 0.08 * sin(age * 3) * (motion === SUCCESS ? 1 : 0);
    return point(
      body,
      (x * leanCos - z * leanSin) * scale,
      up * scale * height * hop + 0.017,
      (x * leanSin + z * leanCos) * scale,
    );
  };
  return { place, scale };
}

function drawStrands(frame, look, colors, field, phase, light, at, glowAt) {
  const {
    g,
    x: cx,
    y: cy,
    detail,
    strip,
    grad,
    colorline,
    dot,
    flame,
    kick,
  } = frame;
  const { start, center, end } = colors;
  const strands = FIELD_STRANDS[field];
  const density = (detail.density * look.complexity) / 100;
  const lines = max(4, Math.round(density / (strands * 4)) * 4);
  const steps = field === 2 ? detail.spiralSteps : detail.steps;
  const ribbon = [
    `${start}22`,
    start,
    mixColor(start, center, 0.39),
    mixColor(center, "#ffffff", 0.33),
    mixColor(center, end, 0.6),
    end,
    `${end}33`,
  ];
  const bloomPaint = grad(
    [cx - 0.92, cy + 0.47],
    [cx + 0.92, cy - 0.47],
    [start, center, end],
  );
  for (let strand = 0; strand < strands; strand++) {
    const strandLight =
      (field === 0 && strand === 1 ? 0.72 : 1) * STRAND_LIGHT[field];
    const strandColor =
      field >= 2 ? [start, end, center][strand % 3] : strand ? end : start;
    let previous = null;
    for (let line = 0; line <= lines; line++) {
      const across = (2 * line) / lines - 1;
      const curve = new Array(steps + 1);
      for (let step = 0; step <= steps; step++) {
        curve[step] = at(step / steps, across, strand);
      }
      const first = curve[0].slice(0, 2);
      const last = curve[steps].slice(0, 2);
      const paint =
        field <= 1 || field === 5
          ? grad(first, last, ribbon)
          : field === 4
            ? bloomPaint
            : grad([cx, cy], last, [
                "#effaff",
                strandColor,
                center,
                `${strandColor}50`,
              ]);
      if (previous) {
        strip(curve, previous);
        g.globalAlpha = min(
          0.66,
          light *
            strandLight *
            (0.065 + 0.17 * exp(-across * across * 55) + 0.105 * across ** 4),
        );
        g.fillStyle = paint;
        g.fill();
      }
      previous = curve;
      const lineLight =
        light *
        strandLight *
        (0.13 + 0.11 * cos(9 * across + strand + phase)) *
        (1 + 0.35 * across * across);
      colorline(curve, paint, 0.122 / lines, lineLight);
      if (line === lines / 2 || line === 0 || line === lines) {
        const middle = line === lines / 2;
        const edgeLight = strandLight * light * (middle ? 0.98 : 0.57);
        if (look.glow && detail.glowLayers === 1) {
          // One copy for the three: as wide as the middle one, as bright
          // as the three together where they overlap.
          colorline(curve, paint, 0.05, 0.3 * edgeLight);
        } else if (look.glow) {
          colorline(curve, paint, 0.105, 0.067 * edgeLight);
          colorline(curve, paint, 0.053, 0.105 * edgeLight);
          colorline(curve, paint, 0.022, 0.28 * edgeLight);
        }
        colorline(curve, paint, middle ? 0.009 : 0.0047, edgeLight);
        if (middle) colorline(curve, "#eeffff", 0.0029, 0.85 * edgeLight);
      }
    }
    const head = at(0.5 + 0.43 * sin(phase * 0.89 + strand * 5.12), 0, strand);
    if (look.glow) glowAt(head, 0.22, strandColor, field === 3 ? 0.31 : 0.49);
    if (look.sparks) {
      flame(head, 0.019 + 0.014 * kick, min(0.95, light * 0.8));
      const sparks = Math.ceil(
        (((114 / strands) * look.complexity) / 100) * detail.sparks,
      );
      for (let i = 0; i < sparks; i++) {
        const along = (i * 0.618 + strand * 0.83 + phase * 0.084) % 1;
        const spark = at(along, sin(i * 17), strand);
        g.globalAlpha = min(1, light * (0.6 + 0.36 * sin(i + phase * 2)));
        dot(
          spark[0],
          spark[1] + 0.049 * sin(i * 33 + phase),
          0.0018 + (0.003 * (i % 4)) / 3,
          i % 2 ? strandColor : "#ffffff",
        );
      }
    }
  }
  if (field === 1) {
    for (let i = 0; i < 40; i++) {
      const along = (i / 40 + phase * 0.022) % 1;
      colorline(
        [at(along, 0, 0), at(along, 0, 1)],
        bloomPaint,
        0.005,
        light * 0.43,
      );
    }
  }
  if (field === 2 || field === 3 || field === 4) {
    glowAt([cx, cy], 0.21, center, 0.8);
    flame([cx, cy], 0.048, min(0.9, light));
  }
}

function drawArcs(frame, look, colors, field, phase, light, at, place) {
  const { grad, colorline, kick } = frame;
  const { start, end } = colors;
  const { boltSteps, forkSteps, glowLayers } = frame.detail;
  const count = field === 3 ? 9 : (look.arcs ? 4 : 0) + (kick > 0.01 ? 6 : 0);
  for (let arc = 0; arc < count; arc++) {
    const surgeArc = arc >= 4 && field !== 3;
    const arcLight =
      light *
      (surgeArc
        ? kick
        : 0.22 + 0.55 * pow(0.5 + 0.5 * cos(phase * 3.2 + arc * 13.8), 3));
    const color = arc % 2 ? end : start;
    const arcPoint = (along, across) => {
      let base;
      if (field === 3) base = at(along, across, arc);
      else {
        const angle =
          arc * 2.39996 +
          phase * 0.28 +
          0.35 * sin(arc * 5 + phase * 0.6 + along * 3.3);
        const reach = 0.13 + 0.87 * along;
        base = place(
          reach * cos(angle),
          reach * sin(angle),
          0.23 * sin(5 * arc + phase) * reach,
        );
      }
      const jag =
        0.033 * sin(29 * along + arc + phase * 6.4) +
        0.013 * cos(64 * along + phase * 14 + arc * 7) +
        0.008 * sin(171 * along + phase * 20);
      return [base[0] + jag * sin(4 + arc * 6.5), base[1] + jag * cos(arc * 5)];
    };
    const bolt = Array.from({ length: boltSteps + 1 }, (_, i) =>
      arcPoint(i / boltSteps, 0),
    );
    const paint = grad(bolt[0], bolt[boltSteps], [
      `${color}02`,
      color,
      color,
      `${color}14`,
    ]);
    if (look.glow && glowLayers === 1) {
      colorline(bolt, paint, 0.026, 0.27 * arcLight);
    } else if (look.glow) {
      colorline(bolt, paint, 0.04, 0.104 * arcLight);
      colorline(bolt, paint, 0.018, 0.23 * arcLight);
    }
    colorline(bolt, paint, 0.0048, arcLight);
    colorline(bolt, "#ffffff", 0.002, 0.65 * arcLight);
    for (let fork = 0; fork < 3; fork++) {
      const from = 0.23 + fork * 0.19;
      const branch = [];
      for (let i = 0; i <= forkSteps; i++) {
        const share = i / forkSteps;
        const p = arcPoint(from + 0.19 * share, 0);
        branch.push([
          p[0] + 0.117 * share * sin(arc * 22 + fork * 5),
          p[1] + 0.093 * share * cos(arc * 12 + fork * 4),
        ]);
      }
      colorline(
        branch,
        grad(branch[0], branch[forkSteps], [color, `${color}00`]),
        0.0036,
        arcLight,
      );
    }
  }
}

/**
 * The rings that spread out after a pulse, or keep pulsing. A smooth look's
 * loop starts again from the middle once a pulse's ring has spread out; the
 * Studio page's picks the loop up wherever the clock has it.
 */
function drawPulseRings(frame, look, colors) {
  const { g, x: cx, y: cy, ray, time, since } = frame;
  const loopTime = look.smooth ? since - 1.7 : time;
  const progress = since < 1.7 ? since / 1.7 : (loopTime * 0.61) % 1;
  g.save();
  g.globalCompositeOperation = "lighter";
  for (let ring = 0; ring < 2; ring++) {
    const radius = progress * 1.58 - ring * 0.19;
    if (radius <= 0) continue;
    g.globalAlpha = (1 - progress) ** 1.6;
    g.beginPath();
    g.arc(cx, cy, radius, 0, TAU);
    g.strokeStyle = ring ? colors.end : colors.start;
    g.lineWidth = 0.007;
    g.stroke();
    if (ring === 0) ray([cx, cy], radius, `${colors.start}6b`);
  }
  g.restore();
}

function drawOrbitRings(frame, look, colors, glowAt) {
  const { g, x: cx, y: cy, grad, colorline, dot, time, strength } = frame;
  const paint = grad(
    [cx - 0.92, cy + 0.47],
    [cx + 0.92, cy - 0.47],
    [colors.start, colors.center, colors.end],
  );
  g.save();
  g.globalCompositeOperation = "lighter";
  for (let ring = 0; ring < 3; ring++) {
    const tilt = time * 0.24 + (ring * PI) / 3;
    const orbit = [];
    for (let i = 0; i <= 160; i++) {
      const angle = (TAU * i) / 160 + time * 0.46;
      const along = 1.28 * cos(angle);
      const up = 0.49 * sin(angle);
      orbit.push([
        cx + along * cos(tilt) - up * sin(tilt),
        cy + along * sin(tilt) + up * cos(tilt),
      ]);
    }
    colorline(orbit, paint, 0.005, 0.55 * strength);
    const lead = orbit[0];
    if (look.glow)
      glowAt(lead, 0.097, ring === 1 ? colors.start : colors.end, 0.94);
    dot(lead[0], lead[1], 0.014, "#ffffff");
  }
  g.restore();
}

/**
 * Paints `look`'s field, lightning, pulse rings and orbit rings on `frame`.
 *
 * `frame` carries the canvas (`g`, already in the fruit's units), the fruit's
 * centre (`x`, `y`) and outline (`samples`), its body, the clock, the move,
 * and the drawing helpers (scenePainter in auroraScene.js).
 */
export function drawField(frame, look, colors) {
  const {
    g,
    x: cx,
    y: cy,
    samples,
    time,
    motion,
    trace,
    ray,
    strength,
    kick,
  } = frame;
  const field = look.mode;
  // The scene's own running phase when it keeps one (a smooth look), which
  // carries on through a change of move; else worked out from the clock, as
  // on the Studio page, where a new move's speed jumps it.
  const phase = frame.phase ?? time * MOTION_FIELD_SPEED[motion];
  const { place, scale } = strandPlacer(frame, look, phase);
  const at = (along, across, strand) =>
    place(...fieldPoint(field, along, across, phase, strand));
  const light = strength * look.gain * 0.01 * (1 + kick * 0.37);
  const glowAt = (center, radius, color, alpha) => {
    g.globalAlpha = min(1, alpha * light);
    ray(center, radius, color);
  };

  g.save();
  if (look.shell) {
    trace(samples, true);
    g.clip();
  }
  g.globalCompositeOperation = "lighter";
  if (look.core) {
    if (look.glow) {
      glowAt([cx - 0.35, cy + 0.14], 0.72 * scale, `${colors.start}8a`, 0.48);
      glowAt([cx + 0.33, cy - 0.07], 0.79 * scale, `${colors.end}88`, 0.42);
      glowAt([cx, cy], 0.8 * scale, `${colors.center}a3`, 0.5);
    }
    drawStrands(frame, look, colors, field, phase, light, at, glowAt);
  }
  if (look.arcs || kick > 0.01) {
    drawArcs(frame, look, colors, field, phase, light, at, place);
  }
  g.restore();

  if (!look.second && (frame.since < 1.7 || look.beat || motion === PULSE)) {
    drawPulseRings(frame, look, colors);
  }
  if (look.wings) drawOrbitRings(frame, look, colors, glowAt);
}
