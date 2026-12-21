/**
 * The Aurora assistant's look: the electric fields, colour sets, moves and
 * switches of the curator's Aurora Studio, and the look Mirabelle starts with.
 *
 * Ported from the curator's own "Mirabelle · Aurora Studio" page. The numbers
 * are that page's, so the fruit looks the same here.
 */

export const FIELDS = Object.freeze([
  "Aurora",
  "Helix",
  "Vortex",
  "Plasma",
  "Bloom",
  "Echo",
]);

export const PALETTES = Object.freeze(
  [
    ["Borealis", "#21edff", "#404aff", "#c049ff"],
    ["Sunflare", "#ffdc72", "#ff6133", "#ff3388"],
    ["Lagoon", "#8effdc", "#00bcce", "#5871ff"],
    ["Orchid", "#ff9bc1", "#cd57ff", "#9280ff"],
    ["Ember", "#ffc788", "#e8304b", "#ff8275"],
    ["Glacier", "#edffff", "#7db9ff", "#92f2ff"],
    ["Prism", "#59e9ff", "#a05cff", "#ffaf43"],
    ["Moonlight", "#f9f6de", "#92a1c4", "#e7eaff"],
    ["Solstice", "#ffe3a3", "#ce881e", "#fff1bd"],
  ].map(([name, ...colors]) => Object.freeze({ name, colors })),
);

// Each move's symbol, on a 24 x 24 grid, shown beside the fruit when
// "Reaction symbols" is on and in the Studio's list of moves.
export const MOTIONS = Object.freeze(
  [
    [
      "Wait",
      "M5 2H19M5 22H19M6 2V5Q6 9 12 12Q18 15 18 19V22M18 2V5Q18 9 12 12Q6 15 6 19V22M9 7H15L12 9ZM9 19L12 17L15 19Z",
    ],
    ["Success", "M3 13L9 19L22 4"],
    [
      "Alert",
      "M2 19L10.4 4Q12 1 13.6 4L22 19Q23 21 21 21H3Q1 21 2 19ZM12 9V13M12 17V17.2",
    ],
    ["Error", "M22 12A10 10 0 1 1 2 12A10 10 0 1 1 22 12M8 8L16 16M16 8L8 16"],
    [
      "Offline",
      "M2 8Q9 2 16 5M6 11Q9 9 12 9M18 10L19 11M14 14Q15 14 16 15M12 19H12.3M3 21L21 3",
    ],
    ["Retry", "M4 10A8.5 8.5 0 1 1 6 18M3 4L3 11L10 10"],
    [
      "Mute",
      "M9 11V5A3 3 0 0 1 15 5V6M15 12Q15 15 12 15M5 10Q5 13 6 14M9 17Q19 20 19 10M12 18V22M8 22H16M2 22L22 2",
    ],
    [
      "Private",
      "M5 10H19Q21 10 21 12V20Q21 22 19 22H5Q3 22 3 20V12Q3 10 5 10ZM7 10V7A5 5 0 0 1 17 7V10M12 15V18M13 15A1 1 0 1 1 11 15A1 1 0 1 1 13 15",
    ],
    [
      "Goodbye",
      "M22 6H11Q2 6 2 15M22 6L17 1M22 6L17 11M22 14H15Q10 14 8 19M22 19H18",
    ],
    ["Listen", "M2 10V14M7 6V18M12 3V21M17 7V17M22 10V14"],
    ["Think", "M5 11A7 7 0 1 1 19 11L15 16H9ZM9 20H15"],
    ["Speak", "M3 4H21V17H10L4 21V17H3ZM8 10H8.1M12 10H12.1M16 10H16.1"],
    ["Pulse", "M1 12H6L9 3L14 21L18 12H23"],
    ["Float", "M2 9Q7 4 12 9T22 9M2 15Q7 10 12 15T22 15"],
    ["Twirl", "M12 12C12 9 17 9 17 13S7 20 6 12S21 0 21 12S3 25 2 12"],
    ["Up and down", "M12 3V21M7 8L12 3L17 8M7 16L12 21L17 16"],
    [
      "Look around",
      "M2 12Q12 4 22 12Q12 20 2 12ZM14.5 12A2.5 2.5 0 1 1 9.5 12A2.5 2.5 0 1 1 14.5 12",
    ],
    ["Nod", "M12 4V18M6 12L12 18L18 12M5 21H19"],
    ["Shake", "M2 12H22M6 8L2 12L6 16M18 8L22 12L18 16"],
    ["Peek", "M4 3V21M9 12Q14 6 21 12Q14 18 9 12Z"],
    [
      "Bounce",
      "M3 21H21M12 17A4 4 0 1 1 12 9A4 4 0 1 1 12 17M12 5V2M7 6L5 4M17 6L19 4",
    ],
    [
      "Wobble",
      "M5 5Q2 12 5 19M19 5Q22 12 19 19M16 12A4 4 0 1 1 8 12A4 4 0 1 1 16 12",
    ],
    ["Curious", "M8 8A4 4 0 1 1 13.5 11.5Q12 12.5 12 15M12 19V19.2"],
    ["Sleep", "M4 5H12L4 14H12M14 12H21L14 20H21"],
    [
      "Dance",
      "M9 18V5L20 3V16M9 18A3 3 0 1 1 3 18A3 3 0 1 1 9 18M20 16A3 3 0 1 1 14 16A3 3 0 1 1 20 16",
    ],
    ["Wave", "M4 20Q4 6 20 4Q20 18 6 20ZM4 20L14 10"],
  ].map(([name, symbol]) => Object.freeze({ name, symbol })),
);

// The Success symbol carries a small sparkle drawn filled.
export const SUCCESS_SPARKLE = "M-1 1L0 4L3 5L0 6L-1 9L-2 5Z";

/** A move's symbol colour and glow: pink for Error, lilac for warnings. */
export function symbolStyle(motion) {
  const color =
    motion === 3
      ? "#ffb6e0"
      : motion === 2 || motion === 4
        ? "#e4cdff"
        : "#cbfaff";
  const glow = motion === 3 ? "#f343ba" : "#32cfff";
  return {
    color,
    filter: `drop-shadow(0 0 4px ${glow}) drop-shadow(0 0 10px #576eff)`,
  };
}

/** The Studio page's own first look, before anything was changed. */
export const ORIGINAL_LOOK = Object.freeze({
  // Which field (FIELDS) fills the fruit, and a second one laid over it.
  mode: 0,
  overlay: -1,
  opacity: 38,
  // The colour set (PALETTES), -1 once a colour is picked by hand.
  scheme: 0,
  colors: Object.freeze(PALETTES[0].colors),
  // Percentages: field size, brightness, density, speed and spin speed.
  size: 100,
  gain: 100,
  complexity: 100,
  rate: 100,
  rotation: 100,
  // Layers inside the fruit.
  core: true,
  arcs: true,
  sparks: true,
  glow: true,
  // Layers outside it.
  shell: true,
  leaf: true,
  veil: true,
  wings: false,
  trim: true,
  // The scene around it.
  stars: true,
  symbols: false,
  // Moves by themselves.
  beat: false,
  cycle: false,
  cycleField: false,
  // Colours.
  black: false,
  match: true,
  body: "#4480ff",
  petal: "#cf8aff",
  // The move (MOTIONS) and whether the fruit turns by itself.
  motion: 0,
  spin: false,
  // How long the floating fruit keeps moving (LOOP_CHOICES): for ever, as
  // the curator asked on 2026-12-14.
  loop: "forever",
  // Changes without a jump: the field carries on where it was when the move
  // changes, cycled fields fade into each other, and the pulse loop's ring
  // waits for its turn. Off, it changes at once, as on the Studio page.
  smooth: true,
  // Pointed at, the floating fruit shows its moves one after another, then
  // goes back to its own (the curator asked on 2026-12-21).
  hoverMoves: true,
  // Left alone, the floating fruit makes a small move by itself (looks
  // around, nods, peeks) every idleEvery seconds, then goes back to its own
  // (the curator asked on 2026-12-21).
  idleMoves: true,
  idleEvery: 12,
  // Light around the fruit (SWITCH_GROUPS.effects), and how bright it is.
  halo: false,
  rays: false,
  ripples: false,
  fireflies: false,
  twinkles: false,
  comet: false,
  effects: 100,
  // The words by the floating fruit (MESSAGE_SHOW, MESSAGE_STYLES,
  // MESSAGE_FONTS), with a font of the curator's own when it is "custom".
  messageShow: "hover",
  // With "On hover", it also shows by itself for this many seconds when the
  // assistant first appears (0: never).
  messageFirst: 5,
  // Left alone, it also speaks by itself every this many seconds: a saying
  // or a tip in its bubble (0: never).
  messageIdle: 45,
  messageText: "Hi, I'm Mira! Need a hand? Just ask.",
  // The words above, or a different help tip each time it shows
  // (MESSAGE_WORDS, MIRA_TIPS).
  messageWords: "mine",
  messageStyle: "aurora",
  messageFont: "mirabelle",
  messageFontCustom: "",
  messageSize: 100,
  messageBold: false,
  messageItalic: false,
  messageType: true,
  // How the words sit (MESSAGE_LINES, MESSAGE_ALIGN), where by the fruit
  // (MESSAGE_PLACES, messageGap), and the bubble round them (MESSAGE_SHAPES,
  // MESSAGE_TAILS, MESSAGE_BORDERS). "style" keeps what the style draws.
  messageLines: "wrap",
  messageWidth: 300,
  messageAlign: "center",
  messagePlace: "below",
  messageGap: 18,
  // Behind the fruit, so its glow lies over the words, or in front of it
  // (MESSAGE_LAYERS): behind, as the curator asked on 2026-12-14.
  messageLayer: "behind",
  // Whether the message stays up while the assistant is dragged, turned or
  // resized (MESSAGE_DRAG): it stays, as the curator asked on 2026-12-14.
  messageDrag: "show",
  messageShape: "style",
  messageTail: "none",
  messageBorder: "style",
  // The words' and the bubble's colours (MESSAGE_INKS, MESSAGE_FILLS), with
  // a colour of the curator's own for "custom".
  messageInk: "style",
  messageInkColor: "#ffffff",
  messageFill: "style",
  messageFillColor: "#141a33",
  messageFillAlpha: 85,
  // What sits behind the floating fruit, to part it from a busy picture
  // (BACKDROP_SHAPES, BACKDROP_SHOW, BACKDROP_COLORS, BACKDROP_RIMS): its
  // strength, size (of the fruit's body) and soft edge, and what it does to
  // the picture behind it: blur, darken and take the colour out.
  backdrop: "none",
  backdropShow: "always",
  backdropColor: "black",
  backdropColorOwn: "#0b0f1d",
  backdropAlpha: 70,
  backdropSize: 170,
  backdropSoftness: 35,
  backdropBlur: 0,
  backdropDim: 0,
  backdropMute: 0,
  backdropRim: "none",
  // The glass: the whole fruit's opacity, how far one sees through its body,
  // its reflections, and how its body bends what is behind it (LENS_SHAPES),
  // with a colour fringe and frost.
  fruitOpacity: 100,
  clarity: 0,
  shine: 100,
  refraction: 0,
  lens: "convex",
  fringe: 0,
  frost: 0,
  // Glasses on the fruit (auroraGlasses.js): the frame (GLASSES_SHAPES), how
  // it is drawn and worn (GLASSES_STYLES, GLASSES_FITS), the frame's and the
  // lenses' colours (GLASSES_FRAMES, GLASSES_LENSES) with a colour of the
  // curator's own for "custom", and its size, height and thickness.
  glasses: false,
  glassesShape: "round",
  glassesStyle: "shiny",
  glassesFit: "wear",
  glassesArms: true,
  // The bar between the lenses; off, each lens hangs by its arm alone.
  glassesBridge: true,
  // Which way the fruit faces while it wears them (GLASSES_FACINGS), how far
  // its moves may still turn it (glassesSway), and how many seconds after it
  // is turned by hand it comes back to the front (glassesReturn).
  glassesFacing: "idle",
  glassesSway: 50,
  glassesReturn: 2,
  glassesFrame: "gold",
  glassesFrameOwn: "#e9b949",
  glassesLens: "smoke",
  glassesLensOwn: "#3a7bff",
  glassesTint: 60,
  glassesSize: 100,
  glassesHeight: 0,
  glassesThickness: 100,
});

/**
 * The curator's look, saved in their Aurora Studio on 2026-12-14: Bloom in
 * Solstice gold, a little smaller and brighter, no silk ribbon, turning.
 */
export const MIRABELLE_LOOK = Object.freeze({
  ...ORIGINAL_LOOK,
  mode: 4,
  scheme: 8,
  colors: Object.freeze(PALETTES[8].colors),
  size: 95,
  gain: 115,
  veil: false,
  spin: true,
});

/** The Studio's sliders: which look key each sets, and its range. */
export const SLIDERS = Object.freeze({
  size: { label: "Field size", min: 30, max: 165, step: 5, unit: "%" },
  gain: { label: "Brightness", min: 10, max: 180, step: 5, unit: "%" },
  complexity: { label: "Density", min: 35, max: 170, step: 5, unit: "%" },
  opacity: { label: "Overlay light", min: 5, max: 90, step: 5, unit: "%" },
  rate: { label: "Speed", min: 20, max: 240, step: 5, unit: "×" },
  rotation: { label: "Spin speed", min: 10, max: 300, step: 10, unit: "×" },
  effects: { label: "Effect light", min: 10, max: 180, step: 5, unit: "%" },
  messageSize: { label: "Text size", min: 70, max: 180, step: 5, unit: "%" },
  messageFirst: {
    label: "Show at first",
    min: 0,
    max: 30,
    step: 1,
    unit: " s",
  },
  messageIdle: {
    label: "Speaks by herself every",
    min: 0,
    max: 300,
    step: 5,
    unit: " s",
  },
  idleEvery: { label: "Every", min: 4, max: 120, step: 1, unit: " s" },
  messageWidth: { label: "Width", min: 140, max: 520, step: 10, unit: " px" },
  messageGap: { label: "Distance", min: 0, max: 60, step: 2, unit: " px" },
  messageFillAlpha: {
    label: "Background strength",
    min: 10,
    max: 100,
    step: 5,
    unit: "%",
  },
  backdropAlpha: { label: "Darkness", min: 0, max: 100, step: 5, unit: "%" },
  backdropSize: { label: "Size", min: 100, max: 300, step: 5, unit: "%" },
  backdropSoftness: {
    label: "Soft edge",
    min: 0,
    max: 100,
    step: 5,
    unit: "%",
  },
  backdropBlur: { label: "Blur behind", min: 0, max: 40, step: 1, unit: " px" },
  backdropDim: { label: "Darken behind", min: 0, max: 90, step: 5, unit: "%" },
  backdropMute: {
    label: "Colour out behind",
    min: 0,
    max: 100,
    step: 5,
    unit: "%",
  },
  fruitOpacity: { label: "Opacity", min: 10, max: 100, step: 5, unit: "%" },
  clarity: { label: "See-through", min: 0, max: 100, step: 5, unit: "%" },
  shine: { label: "Reflections", min: 0, max: 200, step: 5, unit: "%" },
  refraction: { label: "Refraction", min: 0, max: 100, step: 5, unit: "%" },
  fringe: { label: "Colour fringe", min: 0, max: 100, step: 5, unit: "%" },
  frost: { label: "Frost", min: 0, max: 20, step: 1, unit: " px" },
  glassesTint: { label: "Tint", min: 0, max: 100, step: 5, unit: "%" },
  glassesSize: { label: "Size", min: 60, max: 150, step: 5, unit: "%" },
  // Hundredths of the fruit's half-height, up from where glasses usually sit.
  glassesHeight: { label: "Height", min: -30, max: 30, step: 2, unit: "" },
  glassesThickness: {
    label: "Frame thickness",
    min: 10,
    max: 600,
    step: 10,
    unit: "%",
  },
  glassesSway: { label: "Sway in moves", min: 0, max: 100, step: 5, unit: "%" },
  glassesReturn: {
    label: "Back to front after",
    min: 0,
    max: 15,
    step: 1,
    unit: " s",
  },
});

/** The Studio's switches, by the group they are listed in. */
export const SWITCH_GROUPS = Object.freeze({
  tones: {
    match: "Match shell and leaf to palette",
    black: "Black background",
  },
  interior: {
    core: "Electric field",
    arcs: "Branching lightning",
    sparks: "Moving sparks",
    glow: "Light bloom",
  },
  exterior: {
    shell: "Plum shell",
    leaf: "Stem and leaf",
    veil: "Silk ribbon",
    wings: "Orbit rings",
    trim: "Surface shimmer",
  },
  surround: { stars: "Starfield", symbols: "Reaction symbols" },
  effects: {
    halo: "Halo",
    rays: "Light rays",
    ripples: "Ripples",
    fireflies: "Fireflies",
    twinkles: "Twinkles",
    comet: "Comet",
  },
  auto: {
    beat: "Pulse loop",
    cycle: "Cycle motions",
    cycleField: "Cycle fields",
  },
});

/** How long the floating fruit moves before it rests. */
export const LOOP_CHOICES = Object.freeze([
  { value: "once", label: "Once" },
  { value: "while", label: "A while" },
  { value: "forever", label: "Forever" },
]);

/** When the words by the floating fruit show. */
export const MESSAGE_SHOW = Object.freeze([
  { value: "off", label: "Off" },
  { value: "hover", label: "On hover" },
  { value: "always", label: "Always" },
]);

/** Whose words the message shows: the curator's, or a random tip. */
export const MESSAGE_WORDS = Object.freeze([
  { value: "mine", label: "My words" },
  { value: "tips", label: "Random tips" },
]);

/**
 * Help tips Mira shows with "Random tips", one each time the message shows.
 * Keys here must match shortcuts.js.
 */
export const MIRA_TIPS = Object.freeze([
  "Hi there! Click me any time you have a question.",
  "Lost a tool? Press ⌘K or Ctrl+K to search exams, tools and settings.",
  "Press ? to see every keyboard shortcut.",
  "Shift+← and Shift+→ jump to the first and last exam.",
  "Shift+P plays or pauses the slideshow through the exams.",
  "G for Good, B for Bad: review an exam without the mouse.",
  "Side panels move: drag one to another column, or reorder them.",
  "The camera button takes a screenshot with the images hidden or blurred.",
  "Settings › Saved setups keeps your theme and layout under a name.",
  "Made a mask by mistake? ⌘Z or Ctrl+Z undoes it.",
  "Drag me anywhere, and scroll over me to make me bigger or smaller.",
  "In the way? The eye button under me hides me, and brings me back.",
]);

/** A tip from MIRA_TIPS, never the same as `previous` when there's a choice. */
export function randomTip(previous) {
  const others = MIRA_TIPS.filter((tip) => tip !== previous);
  return others[Math.floor(Math.random() * others.length)];
}

/** Things Mira says by herself when left alone, besides the tips. */
export const MIRA_SAYINGS = Object.freeze([
  "Still here if you need me.",
  "Psst… click me if you get stuck.",
  "Just looking around. Carry on!",
  "Need a hand with anything?",
  "I'm right here. Ask me anything.",
  "Take your time. I'll keep watch.",
  "Hmm, what are we looking at?",
  "You're doing great.",
]);

/**
 * What Mira says by herself: one of her sayings or a tip, never the same as
 * `previous`.
 */
export function randomSaying(previous) {
  const others = [...MIRA_SAYINGS, ...MIRA_TIPS].filter(
    (saying) => saying !== previous,
  );
  return others[Math.floor(Math.random() * others.length)];
}

/** How the words look (AuroraMessage.css). */
export const MESSAGE_STYLES = Object.freeze([
  { value: "aurora", label: "Aurora" },
  { value: "neon", label: "Neon" },
  { value: "fill", label: "Fill" },
  { value: "glass", label: "Glass" },
  { value: "plain", label: "Plain" },
]);

const choices = (pairs) =>
  Object.freeze(pairs.map(([value, label]) => Object.freeze({ value, label })));

/** One line, or wrapped at the message's width and at the curator's breaks. */
export const MESSAGE_LINES = choices([
  ["one", "One line"],
  ["wrap", "Wrap"],
]);

export const MESSAGE_ALIGN = choices([
  ["left", "Left"],
  ["center", "Center"],
  ["right", "Right"],
]);

/** Which side of the fruit; the other side when the window has no room. */
export const MESSAGE_PLACES = choices([
  ["below", "Below"],
  ["above", "Above"],
  ["left", "Left"],
  ["right", "Right"],
]);

/** Whether the words sit behind the fruit's light or over it. */
export const MESSAGE_LAYERS = choices([
  ["behind", "Behind"],
  ["front", "In front"],
]);

/** Whether the message stays up while the assistant is moved. */
export const MESSAGE_DRAG = choices([
  ["show", "Show"],
  ["hide", "Hide"],
]);

export const MESSAGE_SHAPES = choices([
  ["style", "Style's own"],
  ["pill", "Pill"],
  ["round", "Rounded"],
  ["square", "Square"],
]);

/** A speech bubble's point, or a thought bubble's dots, towards the fruit. */
export const MESSAGE_TAILS = choices([
  ["none", "None"],
  ["point", "Speech"],
  ["dots", "Thought"],
]);

export const MESSAGE_BORDERS = choices([
  ["style", "Style's own"],
  ["none", "Hide"],
  ["thin", "Thin"],
  ["bold", "Bold"],
]);

// The words' colours and the bubble's: the style's own, fixed ones, the
// palette's three and its blend, or the curator's own ("custom").
export const MESSAGE_INKS = choices([
  ["style", "Style's own"],
  ["white", "White"],
  ["dark", "Dark"],
  ["a", "Palette start"],
  ["b", "Palette center"],
  ["c", "Palette end"],
  ["gradient", "Palette blend"],
  ["custom", "My colour"],
]);

export const MESSAGE_FILLS = choices([
  ["style", "Style's own"],
  ["none", "Clear"],
  ["dark", "Dark"],
  ["light", "Light"],
  ["a", "Palette start"],
  ["b", "Palette center"],
  ["c", "Palette end"],
  ["gradient", "Palette blend"],
  ["custom", "My colour"],
]);

/** What sits behind the floating fruit. */
export const BACKDROP_SHAPES = choices([
  ["none", "None"],
  ["shadow", "Soft shadow"],
  ["circle", "Circle"],
  ["rounded", "Rounded"],
  ["square", "Square"],
]);

export const BACKDROP_SHOW = choices([
  ["always", "Always"],
  ["hover", "On hover"],
]);

export const BACKDROP_COLORS = choices([
  ["black", "Black"],
  ["night", "Night blue"],
  ["charcoal", "Charcoal"],
  ["deep", "Palette, deep"],
  ["glow", "Palette glow"],
  ["light", "Light"],
  ["custom", "My colour"],
]);

export const BACKDROP_RIMS = choices([
  ["none", "None"],
  ["thin", "Thin"],
  ["glow", "Glow"],
]);

/** How the fruit's body bends what is behind it (FruitLens.jsx). */
export const LENS_SHAPES = choices([
  ["convex", "Magnify"],
  ["concave", "Shrink"],
  ["edge", "Liquid edge"],
  ["ripple", "Ripple"],
]);

/** The frames the fruit can wear, each drawn by auroraGlasses.js' SHAPES. */
export const GLASSES_SHAPES = choices([
  ["round", "Round"],
  ["oval", "Oval"],
  ["square", "Square"],
  ["rectangle", "Rectangle"],
  ["classic", "Classic"],
  ["aviator", "Aviator"],
  ["cateye", "Cat-eye"],
  ["flattop", "Flat top"],
  ["browline", "Browline"],
  ["hexagon", "Hexagon"],
  ["heart", "Heart"],
  ["star", "Star"],
  ["visor", "Visor"],
]);

/** Metal lit from above with glare on the lenses, flat colour, or light. */
export const GLASSES_STYLES = choices([
  ["shiny", "Shiny"],
  ["flat", "Flat"],
  ["neon", "Neon"],
]);

/** Worn round the fruit and turning with it, or flat and facing the curator. */
export const GLASSES_FITS = choices([
  ["wear", "Turns with it"],
  ["face", "Faces you"],
]);

/**
 * Which way the fruit faces while it wears glasses: as without them (spin
 * and every move's turn); to the front whenever it is left alone; or to the
 * front always, where it can't be turned at all.
 */
export const GLASSES_FACINGS = choices([
  ["free", "Any way"],
  ["idle", "Front when idle"],
  ["always", "Always front"],
]);

/** How the look keeps a fruit in glasses facing front, or null: it doesn't. */
export const frontFacing = (look) =>
  look.glasses && look.glassesFacing !== "free" ? look.glassesFacing : null;

export const GLASSES_FRAMES = choices([
  ["gold", "Gold"],
  ["silver", "Silver"],
  ["rose", "Rose gold"],
  ["copper", "Copper"],
  ["gunmetal", "Gunmetal"],
  ["black", "Black"],
  ["white", "White"],
  ["glass", "Clear glass"],
  ["palette", "Palette"],
  ["custom", "My colour"],
]);

export const GLASSES_LENSES = choices([
  ["none", "No lenses"],
  ["clear", "Clear"],
  ["smoke", "Smoke"],
  ["amber", "Amber"],
  ["blue", "Blue"],
  ["green", "Green"],
  ["rose", "Rose"],
  ["mirror", "Silver mirror"],
  ["goldmirror", "Gold mirror"],
  ["palette", "Palette"],
  ["custom", "My colour"],
]);

const FIXED_BACKDROP_COLORS = Object.freeze({
  black: "#000000",
  night: "#070a18",
  charcoal: "#1c1e24",
  light: "#f3f5fb",
});

/**
 * The backdrop's colour as CSS at `alpha` (0 to 1): a plain colour, or for
 * "glow" the palette's deep middle colour fading to black at the edge.
 */
export function backdropPaint(look, alpha) {
  const { backdropColor: choice } = look;
  if (choice === "glow") {
    const inner = withAlpha(mixColor(look.colors[1], "#000000", 0.62), alpha);
    const outer = withAlpha("#02030a", alpha);
    return `radial-gradient(closest-side, ${inner}, ${outer})`;
  }
  return withAlpha(backdropColor(look), alpha);
}

/** The backdrop's one colour (for "glow", its middle). */
export function backdropColor(look) {
  const { backdropColor: choice } = look;
  if (choice === "custom") return look.backdropColorOwn;
  if (choice === "deep") return mixColor(look.colors[1], "#000000", 0.8);
  if (choice === "glow") return mixColor(look.colors[1], "#000000", 0.62);
  return FIXED_BACKDROP_COLORS[choice] ?? "#000000";
}

const FIXED_MESSAGE_COLORS = Object.freeze({
  white: "#ffffff",
  dark: "#0d1020",
  light: "#f3f5fb",
});

/**
 * A plain colour for one of MESSAGE_INKS' or MESSAGE_FILLS' choices, or null
 * for "style", "none" and "gradient", which aren't one colour.
 */
export function messageColor(look, choice, own) {
  if (choice === "custom") return own;
  if (choice in FIXED_MESSAGE_COLORS) return FIXED_MESSAGE_COLORS[choice];
  const index = ["a", "b", "c"].indexOf(choice);
  return index >= 0 ? look.colors[index] : null;
}

/** `hex` at `alpha` (0 to 1), as CSS. */
export function withAlpha(hex, alpha) {
  const [red, green, blue] = hexToRgb(hex);
  return `rgb(${red} ${green} ${blue} / ${Math.round(alpha * 100)}%)`;
}

// Fonts already on the curator's computer: nothing is downloaded. Each lists
// the Mac's font first, then look-alikes on Windows and elsewhere.
export const MESSAGE_FONTS = Object.freeze(
  [
    ["mirabelle", "Mirabelle", "inherit"],
    [
      "rounded",
      "Rounded",
      // Chrome can't reach the Mac's SF Rounded, and Arial Rounded MT Bold
      // has only a bold face, so Bold would change nothing: Hiragino Maru
      // Gothic (on every Mac) comes first, a regular face Bold can thicken.
      'ui-rounded, "SF Pro Rounded", "Hiragino Maru Gothic ProN", "Arial Rounded MT Bold", system-ui, sans-serif',
    ],
    [
      "serif",
      "Serif",
      'ui-serif, "New York", Georgia, "Times New Roman", serif',
    ],
    ["elegant", "Elegant", 'Didot, "Bodoni 72", "Bodoni MT", Georgia, serif'],
    [
      "script",
      "Script",
      '"Snell Roundhand", "Apple Chancery", "Segoe Script", "Brush Script MT", cursive',
    ],
    [
      "hand",
      "Handwritten",
      '"Bradley Hand", "Chalkboard SE", "Segoe Print", "Comic Sans MS", cursive',
    ],
    [
      "geometric",
      "Geometric",
      'Futura, "Avenir Next", "Century Gothic", "Trebuchet MS", sans-serif',
    ],
    ["marker", "Marker", '"Marker Felt", Chalkduster, "Segoe Print", fantasy'],
    ["mono", "Mono", 'ui-monospace, "SF Mono", Menlo, Consolas, monospace'],
    ["custom", "My font", "inherit"],
  ].map(([value, label, stack]) => Object.freeze({ value, label, stack })),
);

export const MESSAGE_TEXT_LIMIT = 160;
export const FONT_NAME_LIMIT = 48;
// A font's name: letters, digits, spaces, hyphens and dots, nothing that
// could end the CSS value it goes in.
const FONT_NAME = /^[\p{L}\p{N} .-]*$/u;

/** The CSS font-family for the look's message. */
export function messageFontStack(look) {
  if (look.messageFont === "custom") {
    const name = look.messageFontCustom.trim();
    return name ? `"${name}", system-ui, sans-serif` : "inherit";
  }
  return (
    MESSAGE_FONTS.find(({ value }) => value === look.messageFont)?.stack ??
    "inherit"
  );
}

// ————— Colours —————

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

export const isHexColor = (value) =>
  typeof value === "string" && HEX_COLOR.test(value);

/** "#rrggbb" to [r, g, b], each 0-255. */
export function hexToRgb(hex) {
  return [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));
}

/** [r, g, b] to "#rrggbb", each channel rounded and kept within 0-255. */
export function rgbToHex(channels) {
  const toHex = (channel) =>
    Math.round(Math.min(255, Math.max(0, channel)))
      .toString(16)
      .padStart(2, "0");
  return `#${channels.map(toHex).join("")}`;
}

/** The colour `share` of the way from `from` to `to`. */
export function mixColor(from, to, share) {
  const start = hexToRgb(from);
  const end = hexToRgb(to);
  return rgbToHex(
    start.map((channel, i) => channel + (end[i] - channel) * share),
  );
}

/**
 * The colours the painter uses: the palette's three, the shell's and the
 * leaf's (from the palette when `match` is on), and the glass's in linear light.
 */
export function lookColors(look) {
  const [start, center, end] = look.colors;
  const primary = look.match ? start : mixColor(look.body, "#ffffff", 0.39);
  const mid = look.match ? center : look.body;
  const accent = look.match ? end : look.body;
  return {
    start,
    center,
    end,
    primary,
    mid,
    accent,
    petal: look.match ? end : look.petal,
    glass: [primary, mid, accent].map((color) =>
      hexToRgb(color).map((channel) => (channel / 255) ** 2.14),
    ),
  };
}

/** The shell and leaf colours as the Studio's colour chips show them. */
export function shellColor(look) {
  return look.match ? look.colors[1] : look.body;
}

export function leafColor(look) {
  return look.match ? look.colors[2] : look.petal;
}

// ————— Checking a stored look —————

const isWholeBetween = (value, min, max) =>
  Number.isInteger(value) && value >= min && value <= max;

const NUMBER_RANGES = Object.freeze({
  mode: [0, FIELDS.length - 1],
  overlay: [-1, FIELDS.length - 1],
  scheme: [-1, PALETTES.length - 1],
  motion: [0, MOTIONS.length - 1],
  ...Object.fromEntries(
    Object.entries(SLIDERS).map(([key, { min, max }]) => [key, [min, max]]),
  ),
});

// Keys that hold one of a few words, and the words.
const CHOICES = Object.freeze({
  loop: LOOP_CHOICES,
  messageShow: MESSAGE_SHOW,
  messageStyle: MESSAGE_STYLES,
  messageFont: MESSAGE_FONTS,
  messageLines: MESSAGE_LINES,
  messageAlign: MESSAGE_ALIGN,
  messageWords: MESSAGE_WORDS,
  messagePlace: MESSAGE_PLACES,
  messageLayer: MESSAGE_LAYERS,
  messageDrag: MESSAGE_DRAG,
  messageShape: MESSAGE_SHAPES,
  messageTail: MESSAGE_TAILS,
  messageBorder: MESSAGE_BORDERS,
  messageInk: MESSAGE_INKS,
  messageFill: MESSAGE_FILLS,
  backdrop: BACKDROP_SHAPES,
  backdropShow: BACKDROP_SHOW,
  backdropColor: BACKDROP_COLORS,
  backdropRim: BACKDROP_RIMS,
  lens: LENS_SHAPES,
  glassesShape: GLASSES_SHAPES,
  glassesStyle: GLASSES_STYLES,
  glassesFit: GLASSES_FITS,
  glassesFacing: GLASSES_FACINGS,
  glassesFrame: GLASSES_FRAMES,
  glassesLens: GLASSES_LENSES,
});

// Keys that hold the curator's own words: the longest each may be, and
// whether it passes.
const TEXTS = Object.freeze({
  messageText: [MESSAGE_TEXT_LIMIT, () => true],
  messageFontCustom: [FONT_NAME_LIMIT, (text) => FONT_NAME.test(text)],
});

function cleanValue(key, value, fallback) {
  if (key === "colors") {
    const usable =
      Array.isArray(value) && value.length === 3 && value.every(isHexColor);
    return usable ? Object.freeze([...value]) : fallback;
  }
  if (key in NUMBER_RANGES) {
    const [min, max] = NUMBER_RANGES[key];
    return isWholeBetween(value, min, max) ? value : fallback;
  }
  if (key in CHOICES) {
    return CHOICES[key].some((choice) => choice.value === value)
      ? value
      : fallback;
  }
  if (key in TEXTS) {
    const [limit, passes] = TEXTS[key];
    return typeof value === "string" && value.length <= limit && passes(value)
      ? value
      : fallback;
  }
  if (typeof fallback === "boolean") {
    return typeof value === "boolean" ? value : fallback;
  }
  return isHexColor(value) ? value : fallback;
}

/**
 * A complete look from a stored or imported one: every key the look has, each
 * checked, and `fallback`'s value wherever one is missing or unusable. Keys it
 * doesn't know are dropped.
 */
export function cleanLook(value, fallback = MIRABELLE_LOOK) {
  const source = value && typeof value === "object" ? value : {};
  return Object.freeze(
    Object.fromEntries(
      Object.entries(fallback).map(([key, usual]) => [
        key,
        cleanValue(key, source[key], usual),
      ]),
    ),
  );
}

export const isLookObject = (value) =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);
