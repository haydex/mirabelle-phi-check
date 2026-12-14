/**
 * Light outside the Aurora fruit: a halo, light rays, ripples, fireflies,
 * twinkles and a comet (SWITCH_GROUPS.effects), as bright as the look's
 * "effects" percentage.
 *
 * Painted in two layers round the fruit (paintScene in auroraScene.js): what
 * is behind it before its shell, what passes in front of it after its leaf.
 * Everything fades out before REACH of the fruit's units from its centre, so
 * the floating fruit's canvas (1.8 units each way) never cuts any of it off.
 */

const { PI, sin, cos, min, max, floor, hypot } = Math;
const TAU = PI * 2;
const REACH = 1.55;
const FIREFLIES = 9;
const TWINKLES = 7;
const COMET_TAIL = 30;

const clamp = (value, low, high) => min(high, max(low, value));

/** `alpha` (0-1) as the two hex digits that end a "#rrggbbaa" colour. */
const alphaHex = (alpha) =>
  Math.round(clamp(alpha, 0, 1) * 255)
    .toString(16)
    .padStart(2, "0");

/** A steady pseudo-random number in 0-1 for `seed`. */
const hash = (seed) => {
  const value = sin(seed * 127.1 + 311.7) * 43758.5453;
  return value - floor(value);
};

/** Fades a point out as it nears REACH from the fruit's centre. */
const edgeFade = (dx, dy) => clamp((REACH - hypot(dx, dy)) / 0.22, 0, 1);

export const hasEffects = (look) =>
  look.halo ||
  look.rays ||
  look.ripples ||
  look.fireflies ||
  look.twinkles ||
  look.comet;

/** A soft ring of light that breathes, with a thin turning rainbow edge. */
function paintHalo(g, helpers, place, light) {
  const { cx, cy, time, colors } = place;
  const breathe = 0.5 + 0.5 * sin(time * 1.7);
  const radius = 1.15 + 0.035 * breathe;
  const inner = 0.94;
  const soft = g.createRadialGradient(cx, cy, inner, cx, cy, REACH);
  const peak = (radius - inner) / (REACH - inner);
  soft.addColorStop(0, `${colors.center}00`);
  soft.addColorStop(peak, `${colors.center}${alphaHex(0.3 * light)}`);
  soft.addColorStop(1, `${colors.center}00`);
  helpers.dot(cx, cy, REACH, soft);
  const edge = g.createConicGradient
    ? g.createConicGradient(time * 0.45, cx, cy)
    : g.createLinearGradient(cx - radius, cy, cx + radius, cy);
  [colors.start, colors.center, colors.end, colors.start].forEach((color, i) =>
    edge.addColorStop(i / 3, color),
  );
  for (const [width, alpha] of [
    [0.07, 0.12],
    [0.028, 0.3],
    [0.009, 0.85],
  ]) {
    g.beginPath();
    g.arc(cx, cy, radius, 0, TAU);
    g.globalAlpha = clamp(alpha * light * (0.75 + 0.25 * breathe), 0, 1);
    helpers.stroke(edge, width);
  }
}

/** Slowly turning beams of light fanning out behind the fruit. */
function paintRays(g, helpers, place, light) {
  const { cx, cy, time, colors } = place;
  const count = 14;
  [colors.start, colors.end].forEach((color, pass) => {
    const beam = g.createRadialGradient(cx, cy, 0.6, cx, cy, REACH);
    beam.addColorStop(0, `${color}${alphaHex(0.42 * light)}`);
    beam.addColorStop(0.55, `${color}${alphaHex(0.16 * light)}`);
    beam.addColorStop(1, `${color}00`);
    g.beginPath();
    for (let i = pass; i < count; i += 2) {
      const angle = (TAU * i) / count + time * 0.11 * (pass ? -1 : 1);
      const width = 0.045 + 0.035 * (0.5 + 0.5 * sin(time * 0.9 + i * 1.9));
      const length = REACH * (0.84 + 0.16 * sin(time * 0.7 + i * 2.3));
      g.moveTo(cx + cos(angle) * 0.6, cy + sin(angle) * 0.6);
      g.lineTo(
        cx + cos(angle - width) * length,
        cy + sin(angle - width) * length,
      );
      g.lineTo(
        cx + cos(angle + width) * length,
        cy + sin(angle + width) * length,
      );
      g.closePath();
    }
    g.globalAlpha = 1;
    helpers.fill(beam);
  });
}

/** Rings of light spreading out from the shell, and one more on a pulse. */
function paintRipples(g, helpers, place, light) {
  const { cx, cy, time, colors, since } = place;
  const ring = (progress, strength, color) => {
    const radius = 1.02 + (REACH - 1.08) * progress;
    const alpha = strength * (1 - progress) * min(1, progress * 6);
    g.beginPath();
    g.arc(cx, cy, radius, 0, TAU);
    g.globalAlpha = clamp(alpha * 0.25 * light, 0, 1);
    helpers.stroke(color, 0.05 * (1 - progress) + 0.012);
    g.globalAlpha = clamp(alpha * light, 0, 1);
    helpers.stroke(color, 0.009);
  };
  for (let k = 0; k < 3; k++) {
    ring(
      (((time / 2.7 + k / 3) % 1) + 1) % 1,
      0.7,
      k % 2 ? colors.end : colors.start,
    );
  }
  if (since >= 0 && since < 1.5) ring(since / 1.5, 1.2, "#ffffff");
}

/** Where firefly `i` is now: its x and y round the fruit, and its depth. */
function fireflyAt(i, time) {
  const radius = 1.1 + 0.3 * hash(i + 1);
  const speed = (0.22 + 0.22 * hash(i + 7)) * (i % 2 ? -1 : 1);
  const angle = time * speed + hash(i + 3) * TAU;
  return {
    x: radius * cos(angle),
    y: (hash(i + 11) - 0.5) * 1.5 + 0.12 * sin(time * 1.3 + i),
    depth: sin(angle),
  };
}

/** Small lights drifting round the fruit, blinking, in front and behind. */
function paintFireflies(helpers, place, light, front) {
  const { cx, cy, time, colors } = place;
  for (let i = 0; i < FIREFLIES; i++) {
    const { x, y, depth } = fireflyAt(i, time);
    if (depth > 0 !== front) continue;
    const blink =
      (0.5 + 0.5 * sin(time * (1.9 + (i % 3) * 0.7) + i * 1.7)) ** 2;
    const alpha = blink * edgeFade(x, y) * light * (front ? 1 : 0.6);
    if (alpha < 0.01) continue;
    const color = i % 2 ? colors.end : colors.start;
    helpers.ray([cx + x, cy + y], 0.085, `${color}${alphaHex(0.7 * alpha)}`);
    helpers.dot(cx + x, cy + y, 0.011, `#ffffff${alphaHex(alpha)}`);
  }
}

/** Four-pointed stars that flash up here and there round the fruit. */
function paintTwinkles(helpers, place, light) {
  const { cx, cy, time } = place;
  for (let i = 0; i < TWINKLES; i++) {
    const phase = time * 0.5 + i * 0.37;
    const round = floor(phase);
    const life = phase - round;
    const angle = hash(i * 13 + round) * TAU;
    const radius = 1.14 + 0.28 * hash(i * 29 + round * 3);
    const x = cos(angle) * radius;
    const y = sin(angle) * radius;
    const flash = sin(PI * life) ** 3 * edgeFade(x, y);
    if (flash < 0.02) continue;
    helpers.flame([cx + x, cy + y], 0.034 * flash, clamp(flash * light, 0, 1));
  }
}

/** The comet's point on its tilted orbit at `angle`, and its depth. */
function cometAt(place, angle) {
  const along = 1.3 * cos(angle);
  const across = 0.4 * sin(angle);
  const tilt = -0.32;
  return {
    x: place.cx + along * cos(tilt) - across * sin(tilt),
    y: place.cy + along * sin(tilt) + across * cos(tilt),
    depth: sin(angle),
  };
}

/** A bright head on a tilted orbit, trailing a fading tail. */
function paintComet(g, helpers, place, light, front) {
  const { time, colors } = place;
  const head = time * 0.95;
  for (let j = COMET_TAIL; j > 0; j--) {
    const from = cometAt(place, head - (j * 1.7) / COMET_TAIL);
    const to = cometAt(place, head - ((j - 1) * 1.7) / COMET_TAIL);
    if (to.depth > 0 !== front) continue;
    const share = 1 - j / COMET_TAIL;
    g.beginPath();
    g.moveTo(from.x, from.y);
    g.lineTo(to.x, to.y);
    g.globalAlpha = clamp(share * share * 0.85 * light, 0, 1);
    helpers.stroke(j % 2 ? colors.start : colors.end, 0.006 + 0.03 * share);
  }
  const tip = cometAt(place, head);
  if (tip.depth > 0 !== front) return;
  g.globalAlpha = 1;
  helpers.ray([tip.x, tip.y], 0.13, `${colors.start}${alphaHex(0.8 * light)}`);
  helpers.dot(tip.x, tip.y, 0.02, `#ffffff${alphaHex(light)}`);
}

/**
 * Paints the look's effects on `g` (already in the fruit's units): those
 * `behind` the fruit, or those passing in front of it.
 *
 * @param {CanvasRenderingContext2D} g
 * @param {object} helpers - canvasHelpers' dot, ray, fill, stroke and flame.
 * @param {object} place - look, colors, cx and cy (the fruit's centre), time,
 *   strength (dimmed by some moves), and since (seconds since the pulse).
 * @param {"behind" | "front"} layer
 */
export function paintEffects(g, helpers, place, layer) {
  const { look } = place;
  if (!hasEffects(look)) return;
  const light = (look.effects / 100) * place.strength;
  const front = layer === "front";
  // Each painter starts at full alpha, whatever the one before left.
  const painters = [
    !front && look.rays && (() => paintRays(g, helpers, place, light)),
    !front && look.halo && (() => paintHalo(g, helpers, place, light)),
    !front && look.ripples && (() => paintRipples(g, helpers, place, light)),
    look.fireflies && (() => paintFireflies(helpers, place, light, front)),
    look.comet && (() => paintComet(g, helpers, place, light, front)),
    front && look.twinkles && (() => paintTwinkles(helpers, place, light)),
  ];
  g.save();
  g.globalCompositeOperation = "lighter";
  g.lineCap = "round";
  for (const paint of painters) {
    if (!paint) continue;
    g.globalAlpha = 1;
    paint();
  }
  g.restore();
}
