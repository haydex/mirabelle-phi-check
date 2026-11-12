/**
 * Stitched or embossed lettering, found by its strokes instead of its letters.
 *
 * The text detector looks for separate printed characters, so joined-up script,
 * as on an embroidered logo, gets past it whole: there's no character to find.
 * What script does have is a look. Thin raised strokes of one width, turning
 * every way, packed into a patch the size of a word, on ground that's calm
 * round it. Seams are thin and raised too, but straight. Buttons and wires are
 * hard. Wrinkles and woven covers go on in every direction without an end.
 *
 * This works on the relief picture of the thread surface (reliefPicture in
 * volumeProjections.js), in millimetres throughout. It can't read what it
 * finds, so what it finds is for a person to look at.
 */

// A stroke is anything raised that's narrower than this. The ground is what's
// left of the surface once everything that narrow is taken off it.
const MAX_STROKE_WIDTH_MM = 4;
// Thread stands at least this far proud. Less is the surface's own grain.
const MIN_PROUD_MM = 0.25;
// A smaller piece is a speck.
const MIN_PIECE_MM2 = 1.2;
// A piece this long counts towards lettering...
const MIN_STROKE_MM = 6;
// ...unless it's a seam or a hem: long, thin, and no longer than it reaches,
// where a word's strokes run several times the word's own length.
const MIN_SEAM_MM = 15;
const MAX_SEAM_THINNESS = 0.22;
const MAX_SEAM_WANDER = 1.3;
// Strokes this near each other are one patch. Wider, and a label is taken up
// into whatever is raised beside it.
const JOIN_MM = 2;
// The least stroke that can be a word: four or five small letters. A
// buttonhole's ring of stitches is about 30 mm.
const MIN_INK_MM = 40;
// How many times its own reach a stroke runs: a straight one runs once, the
// strokes of joined-up letters about twice. A patch's strokes run this far on
// average, or they're folds and cords.
const MIN_WANDER = 1.5;
// With less stroke than this a patch is a short word or a small logo, and has
// to look the part more closely: compact, with thin strokes. A cord, a tube or
// a deep fold comes to as much stroke, but runs wide.
const SHORT_WORD_INK_MM = 75;
const SHORT_WORD_MAX_LONG_SIDE_MM = 45;
const SHORT_WORD_MAX_SHORT_SIDE_MM = 20;
const SHORT_WORD_MIN_COVER = 0.15;
const SHORT_WORD_MAX_STROKE_WIDTH_MM = 2.2;
// A word, a logo or a few lines of print are about this size.
const MIN_LONG_SIDE_MM = 15;
const MAX_LONG_SIDE_MM = 220;
const MIN_SHORT_SIDE_MM = 5;
const MAX_SHORT_SIDE_MM = 80;
// Lettering fills this much of its box: a lone curl of wire fills less, a
// solid lump more.
const MIN_COVER = 0.12;
const MAX_COVER = 0.6;
// Its outlines face every way: no more than these shares face one way of four,
// or two. Folds and rows of stitches face one or two.
const MAX_FACING_ONE_WAY = 0.5;
const MAX_FACING_TWO_WAYS = 0.85;
// Its strokes are of one width, to within this share of it.
const MAX_WIDTH_SPREAD = 0.25;
// The ground this far round it is calm: no more than this share of it is
// raised and thin as well. A weave or a crumpled sheet is busy all over.
const MARGIN_MM = 5;
const MAX_BUSY_AROUND = 0.06;
// Thread is never this dense. A piece with more than this share that is, is a
// button's rim, a clip or a lead, and no stroke: lettering beside a button
// mustn't be turned down for it.
const HARD_MIN_HU = 0;
const MAX_HARD_SHARE = 0.2;
// What's asked of a patch depends on the surface it's on. One taken at a
// density this high or higher holds only print: cloth and thread are thinner.
// Print differs from stitching. Its letters stand apart, in lines one under
// another, so strokes further apart are one patch, and the lines beside a line
// aren't a busy ground. And what else is that dense and thin on a patient (a
// cord, a lock of wet hair, a fold of skin) comes to far less stroke than lines
// of words do, so far more is asked.
const PRINT_LEVEL_MIN_HU = -300;
const STITCHING_LIMITS = {
  minInkMm: MIN_INK_MM,
  joinMm: JOIN_MM,
  maxBusyAround: MAX_BUSY_AROUND,
};
const PRINT_LIMITS = { minInkMm: 120, joinMm: 4, maxBusyAround: 0.15 };
const limitsAt = (levelHu) =>
  levelHu >= PRINT_LEVEL_MIN_HU ? PRINT_LIMITS : STITCHING_LIMITS;
// The picture's edge cuts the surface off, and leaves strokes of its own. On
// public scans those lie within 3.5 mm of it. A scan often ends just under a
// chest logo, so no more than that is given up.
const EDGE_MM = 4;

// Along one line, the lowest value within `reach` either side of each place,
// in one pass: the queue holds the places that can still be the lowest.
function lowestAlongLine(line, length, reach, queue, out) {
  let head = 0;
  let tail = 0;
  let next = 0;
  for (let at = 0; at < length; at += 1) {
    const until = Math.min(at + reach, length - 1);
    for (; next <= until; next += 1) {
      while (tail > head && line[queue[tail - 1]] >= line[next]) tail -= 1;
      queue[tail] = next;
      tail += 1;
    }
    while (queue[head] < at - reach) head += 1;
    out[at] = line[queue[head]];
  }
}

// The lowest value in a square about each place, rows first and then columns.
function lowestNearby(values, width, height, reach) {
  const longest = Math.max(width, height);
  const line = new Float32Array(longest);
  const lowest = new Float32Array(longest);
  const queue = new Int32Array(longest);
  const result = new Float32Array(values.length);
  for (let y = 0; y < height; y += 1) {
    const row = values.subarray(y * width, (y + 1) * width);
    lowestAlongLine(row, width, reach, queue, lowest);
    result.set(lowest.subarray(0, width), y * width);
  }
  for (let x = 0; x < width; x += 1) {
    for (let y = 0; y < height; y += 1) line[y] = result[y * width + x];
    lowestAlongLine(line, height, reach, queue, lowest);
    for (let y = 0; y < height; y += 1) result[y * width + x] = lowest[y];
  }
  return result;
}

function negated(values) {
  const result = new Float32Array(values.length);
  for (let at = 0; at < values.length; at += 1) result[at] = -values[at];
  return result;
}

// The surface with everything narrower than a stroke taken off: lowering it to
// its lowest nearby removes what's narrow, and raising that back restores the
// rest.
function groundUnderStrokes(pixels, width, height, pitchMm) {
  const reach = Math.max(1, Math.round(MAX_STROKE_WIDTH_MM / 2 / pitchMm));
  const lowered = lowestNearby(pixels, width, height, reach);
  return negated(lowestNearby(negated(lowered), width, height, reach));
}

/**
 * Where a relief picture is raised and thin: the places strokes are made of.
 *
 * @param {{pixels: Float32Array, width: number, height: number}} relief
 *   millimetres proud of the surface
 * @param {number} pitchMm the size of one of its pixels
 * @returns {Uint8Array} 1 where it is, a value a pixel
 */
export function thinRaisedMask({ pixels, width, height }, pitchMm) {
  const ground = groundUnderStrokes(pixels, width, height, pitchMm);
  const mask = new Uint8Array(pixels.length);
  for (let at = 0; at < mask.length; at += 1) {
    if (pixels[at] - ground[at] >= MIN_PROUD_MM) mask[at] = 1;
  }
  return mask;
}

const isOn = (grid, x, y) =>
  x >= 0 &&
  y >= 0 &&
  x < grid.width &&
  y < grid.height &&
  grid.mask[y * grid.width + x] === 1;

// Which of four ways the outline faces at a place: across, down, or either
// diagonal, from how the mask lies about it.
function outlineWayAt(grid, x, y) {
  const on = (dx, dy) => (isOn(grid, x + dx, y + dy) ? 1 : 0);
  const across =
    on(1, -1) + on(1, 0) + on(1, 1) - on(-1, -1) - on(-1, 0) - on(-1, 1);
  const down =
    on(-1, 1) + on(0, 1) + on(1, 1) - on(-1, -1) - on(0, -1) - on(1, -1);
  const steepness = [Math.abs(across), Math.abs(down)];
  if (steepness[1] <= 0.414 * steepness[0]) return 0;
  if (steepness[0] <= 0.414 * steepness[1]) return 2;
  return across * down > 0 ? 1 : 3;
}

const isOnOutline = (grid, x, y) =>
  !(
    isOn(grid, x - 1, y) &&
    isOn(grid, x + 1, y) &&
    isOn(grid, x, y - 1) &&
    isOn(grid, x, y + 1)
  );

function emptyPiece(id) {
  return {
    id,
    area: 0,
    outline: 0,
    x0: Infinity,
    y0: Infinity,
    x1: -Infinity,
    y1: -Infinity,
    facing: [0, 0, 0, 0],
    sums: { x: 0, y: 0, xx: 0, yy: 0, xy: 0 },
  };
}

function addPlaceToPiece(piece, grid, x, y) {
  piece.area += 1;
  piece.x0 = Math.min(piece.x0, x);
  piece.x1 = Math.max(piece.x1, x);
  piece.y0 = Math.min(piece.y0, y);
  piece.y1 = Math.max(piece.y1, y);
  const { sums } = piece;
  sums.x += x;
  sums.y += y;
  sums.xx += x * x;
  sums.yy += y * y;
  sums.xy += x * y;
  if (!isOnOutline(grid, x, y)) return;
  piece.outline += 1;
  piece.facing[outlineWayAt(grid, x, y)] += 1;
}

// One piece of the mask, grown from a place on it through touching places,
// corners included. `grid.pieceAt` is marked with its id as it goes.
function growPiece(grid, start, id, stack) {
  const { width, pieceAt } = grid;
  const piece = emptyPiece(id);
  let top = 0;
  stack[top] = start;
  pieceAt[start] = id;
  while (top >= 0) {
    const at = stack[top];
    top -= 1;
    const x = at % width;
    const y = (at - x) / width;
    addPlaceToPiece(piece, grid, x, y);
    for (let down = -1; down <= 1; down += 1) {
      for (let across = -1; across <= 1; across += 1) {
        const to = (y + down) * width + x + across;
        if (!isOn(grid, x + across, y + down) || pieceAt[to] !== 0) continue;
        pieceAt[to] = id;
        top += 1;
        stack[top] = to;
      }
    }
  }
  return piece;
}

// Every piece of the mask. Ids start at 1, so 0 in `pieceAt` is no piece.
function piecesOfMask(mask, width, height) {
  const grid = { mask, width, height, pieceAt: new Int32Array(mask.length) };
  const stack = new Int32Array(mask.length);
  const pieces = [];
  for (let at = 0; at < mask.length; at += 1) {
    if (mask[at] !== 1 || grid.pieceAt[at] !== 0) continue;
    pieces.push(growPiece(grid, at, pieces.length + 1, stack));
  }
  return { pieces, pieceAt: grid.pieceAt };
}

// How long and how thin a piece is, from how its places spread: the spread
// along its length, and across it as a share of that.
function spreadOf({ area, sums }) {
  const meanX = sums.x / area;
  const meanY = sums.y / area;
  const alongX = sums.xx / area - meanX * meanX;
  const alongY = sums.yy / area - meanY * meanY;
  const together = sums.xy / area - meanX * meanY;
  const middle = (alongX + alongY) / 2;
  const apart = Math.hypot((alongX - alongY) / 2, together);
  const major = Math.sqrt(Math.max(middle + apart, 1e-6));
  const minor = Math.sqrt(Math.max(middle - apart, 0));
  return { major, thinness: minor / major };
}

// How many places of each piece are too dense for thread, by the piece's id.
function hardPlacesByPiece(pieceCount, { pieceAt, width, height, densestAt }) {
  const counts = new Int32Array(pieceCount + 1);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const id = pieceAt[y * width + x];
      if (id !== 0 && densestAt(x, y) >= HARD_MIN_HU) counts[id] += 1;
    }
  }
  return counts;
}

// A piece in millimetres. Its outline is two sides of a stroke, so half of it
// is the stroke's length, and the area over that its width.
function measuredPiece(piece, pitchMm, hardPlaces) {
  const { major, thinness } = spreadOf(piece);
  const lengthMm = (piece.outline / 2) * pitchMm;
  // What a straight stroke of that spread would measure end to end.
  const reachMm = major * Math.sqrt(12) * pitchMm;
  return {
    ...piece,
    hardShare: hardPlaces / piece.area,
    lengthMm,
    widthMm: ((2 * piece.area) / Math.max(piece.outline, 1)) * pitchMm,
    areaMm2: piece.area * pitchMm * pitchMm,
    thinness,
    reachMm,
    wander: lengthMm / reachMm,
  };
}

const isSeam = (piece) =>
  piece.lengthMm >= MIN_SEAM_MM &&
  piece.thinness <= MAX_SEAM_THINNESS &&
  piece.lengthMm <= MAX_SEAM_WANDER * piece.reachMm;

const isStroke = (piece) =>
  piece.areaMm2 >= MIN_PIECE_MM2 &&
  piece.lengthMm >= MIN_STROKE_MM &&
  piece.hardShare <= MAX_HARD_SHARE &&
  !isSeam(piece);

// Sets of things, joined as they turn out to belong together.
function createSets(count) {
  const parent = Array.from({ length: count }, (_, index) => index);
  const rootOf = (index) => {
    let root = index;
    while (parent[root] !== root) root = parent[root];
    parent[index] = root;
    return root;
  };
  return {
    rootOf,
    join(a, b) {
      const [rootA, rootB] = [rootOf(a), rootOf(b)];
      if (rootA !== rootB) parent[rootA] = rootB;
    },
  };
}

// Which stroke lies in each cell of a coarse grid, joining strokes that share
// a cell on the way. A cell is as far across as strokes of one patch lie apart.
function strokesByCell(strokeOfPiece, { pieceAt, width, height }, cell, sets) {
  const columns = Math.ceil(width / cell);
  const rows = Math.ceil(height / cell);
  const strokeIn = new Int32Array(columns * rows).fill(-1);
  for (let y = 0; y < height; y += 1) {
    const cellRow = Math.floor(y / cell) * columns;
    for (let x = 0; x < width; x += 1) {
      const stroke = strokeOfPiece[pieceAt[y * width + x]];
      if (stroke === -1) continue;
      const at = cellRow + Math.floor(x / cell);
      if (strokeIn[at] === -1) strokeIn[at] = stroke;
      else sets.join(stroke, strokeIn[at]);
    }
  }
  return { strokeIn, columns, rows };
}

// Strokes in neighbouring cells belong together too.
function joinNeighbouringCells({ strokeIn, columns, rows }, sets) {
  const later = [
    [1, 0],
    [0, 1],
    [1, 1],
    [-1, 1],
  ];
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const here = strokeIn[row * columns + column];
      if (here === -1) continue;
      for (const [across, down] of later) {
        const toColumn = column + across;
        if (toColumn < 0 || toColumn >= columns || row + down >= rows) continue;
        const there = strokeIn[(row + down) * columns + toColumn];
        if (there !== -1) sets.join(here, there);
      }
    }
  }
}

// Each piece's place among the strokes, by its id, or -1 for a piece that
// isn't one. Id 0 is no piece at all.
function strokeIndexByPiece(strokes, pieceCount) {
  const table = new Int32Array(pieceCount + 1).fill(-1);
  strokes.forEach((stroke, index) => {
    table[stroke.id] = index;
  });
  return table;
}

// The strokes in patches: each stroke with those that lie near it.
function patchesOfStrokes(strokes, pieceCount, grid) {
  const sets = createSets(strokes.length);
  const cell = Math.max(1, Math.round(grid.limits.joinMm / grid.pitchMm));
  const strokeOfPiece = strokeIndexByPiece(strokes, pieceCount);
  joinNeighbouringCells(strokesByCell(strokeOfPiece, grid, cell, sets), sets);
  const members = new Map();
  strokes.forEach((stroke, index) => {
    const root = sets.rootOf(index);
    if (!members.has(root)) members.set(root, []);
    members.get(root).push(stroke);
  });
  return [...members.values()];
}

function boxAround(members) {
  const x0 = Math.min(...members.map((piece) => piece.x0));
  const y0 = Math.min(...members.map((piece) => piece.y0));
  const x1 = Math.max(...members.map((piece) => piece.x1));
  const y1 = Math.max(...members.map((piece) => piece.y1));
  return { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}

// The share of a patch's outline that faces its commonest way, and its two
// commonest.
function facingShares(members) {
  const facing = [0, 0, 0, 0];
  for (const piece of members) {
    piece.facing.forEach((count, way) => {
      facing[way] += count;
    });
  }
  const total = facing.reduce((sum, count) => sum + count, 0);
  if (total === 0) return { oneWay: 1, twoWays: 1 };
  const [most, next] = [...facing].sort((a, b) => b - a);
  return { oneWay: most / total, twoWays: (most + next) / total };
}

// A measure of a patch's strokes on average, each stroke counting by its
// length.
const meanOverStrokes = (members, inkMm, measure) =>
  members.reduce((sum, piece) => sum + piece[measure] * piece.lengthMm, 0) /
  inkMm;

// How far the strokes' widths lie from their mean, as a share of it.
function widthSpreadOf(members, inkMm, mean) {
  const variance =
    members.reduce(
      (sum, piece) => sum + (piece.widthMm - mean) ** 2 * piece.lengthMm,
      0,
    ) / inkMm;
  return Math.sqrt(variance) / mean;
}

// What a patch's box and the margin round it hold: how much of the box its own
// strokes fill, and how much of the margin is raised and thin as well.
function surroundingsOf(box, ownIds, grid) {
  const { mask, pieceAt, width, height } = grid;
  const reach = Math.round(MARGIN_MM / grid.pitchMm);
  const fromX = Math.max(box.x - reach, 0);
  const fromY = Math.max(box.y - reach, 0);
  const toX = Math.min(box.x + box.width + reach, width);
  const toY = Math.min(box.y + box.height + reach, height);
  const counts = { own: 0, othersAround: 0, around: 0 };
  for (let y = fromY; y < toY; y += 1) {
    const isInRows = y >= box.y && y < box.y + box.height;
    for (let x = fromX; x < toX; x += 1) {
      const isInBox = isInRows && x >= box.x && x < box.x + box.width;
      if (!isInBox) counts.around += 1;
      const at = y * width + x;
      if (mask[at] !== 1) continue;
      if (ownIds.has(pieceAt[at])) counts.own += 1;
      else if (!isInBox) counts.othersAround += 1;
    }
  }
  return {
    cover: counts.own / (box.width * box.height),
    busyAround: counts.around > 0 ? counts.othersAround / counts.around : 0,
  };
}

function isCutByEdge(box, { width, height, pitchMm }) {
  const edge = Math.round(EDGE_MM / pitchMm);
  return (
    box.x < edge ||
    box.y < edge ||
    box.x + box.width > width - edge ||
    box.y + box.height > height - edge
  );
}

// Why a patch with little stroke isn't a short word, or null.
function reasonAgainstShortWord(patch) {
  const isCompact =
    patch.longMm <= SHORT_WORD_MAX_LONG_SIDE_MM &&
    patch.shortMm <= SHORT_WORD_MAX_SHORT_SIDE_MM;
  if (!isCompact) return "too little stroke";
  if (patch.cover < SHORT_WORD_MIN_COVER) return "cover";
  if (patch.strokeWidthMm > SHORT_WORD_MAX_STROKE_WIDTH_MM) {
    return "thick strokes";
  }
  return null;
}

// Why a patch isn't lettering, or null when nothing says it isn't. The names
// are for the numbers readout (phiNumbers.js), which says which rule it was.
function reasonAgainst(patch, limits) {
  const { longMm, shortMm } = patch;
  const isWordLong = longMm >= MIN_LONG_SIDE_MM && longMm <= MAX_LONG_SIDE_MM;
  const isWordTall =
    shortMm >= MIN_SHORT_SIDE_MM && shortMm <= MAX_SHORT_SIDE_MM;
  if (patch.inkMm < limits.minInkMm) return "too little stroke";
  if (patch.isCutByEdge) return "at the picture's edge";
  if (!isWordLong) return "length";
  if (!isWordTall) return "height";
  if (patch.cover < MIN_COVER || patch.cover > MAX_COVER) return "cover";
  if (patch.oneWay > MAX_FACING_ONE_WAY) return "faces one way";
  if (patch.twoWays > MAX_FACING_TWO_WAYS) return "faces two ways";
  if (patch.widthSpread > MAX_WIDTH_SPREAD) return "uneven strokes";
  if (patch.busyAround > limits.maxBusyAround) return "busy ground";
  if (patch.wander < MIN_WANDER) return "straight strokes";
  if (patch.inkMm < SHORT_WORD_INK_MM) return reasonAgainstShortWord(patch);
  return null;
}

function patchOf(members, grid) {
  const box = boxAround(members);
  const inkMm = members.reduce((sum, piece) => sum + piece.lengthMm, 0);
  const sides = [box.width * grid.pitchMm, box.height * grid.pitchMm];
  const ownIds = new Set(members.map((piece) => piece.id));
  const strokeWidthMm = meanOverStrokes(members, inkMm, "widthMm");
  const patch = {
    ...box,
    inkMm,
    strokeCount: members.length,
    longMm: Math.max(...sides),
    shortMm: Math.min(...sides),
    ...facingShares(members),
    strokeWidthMm,
    widthSpread: widthSpreadOf(members, inkMm, strokeWidthMm),
    wander: meanOverStrokes(members, inkMm, "wander"),
    isCutByEdge: isCutByEdge(box, grid),
    ...surroundingsOf(box, ownIds, grid),
  };
  return { ...patch, turnedDownBy: reasonAgainst(patch, grid.limits) };
}

/**
 * A patch as the numbers readout (phiNumbers.js) tells of it: sizes and shares,
 * the rule that turned it down, and where its middle is as a share of the
 * picture. No pixels.
 *
 * @param {object} patch from strokePatchesIn
 * @param {{width: number, height: number}} picture the relief picture it's on
 * @returns {object}
 */
export function patchNumbers(patch, picture) {
  const rounded = (value) => Math.round(value * 100) / 100;
  return {
    turnedDownBy: patch.turnedDownBy,
    inkMm: Math.round(patch.inkMm),
    longMm: Math.round(patch.longMm),
    shortMm: Math.round(patch.shortMm),
    strokeCount: patch.strokeCount,
    strokeWidthMm: rounded(patch.strokeWidthMm),
    wander: rounded(patch.wander),
    cover: rounded(patch.cover),
    facingOneWay: rounded(patch.oneWay),
    facingTwoWays: rounded(patch.twoWays),
    widthSpread: rounded(patch.widthSpread),
    busyAround: rounded(patch.busyAround),
    middle: [
      rounded((patch.x + patch.width / 2) / picture.width),
      rounded((patch.y + patch.height / 2) / picture.height),
    ],
  };
}

/**
 * Every patch of strokes on a relief picture, with what was measured of it and
 * the rule that turned it down, if one did. For the numbers readout; the check
 * itself takes stitchedLetteringIn.
 *
 * @param {{pixels: Float32Array, width: number, height: number}} relief
 *   millimetres proud of the thread surface, from reliefPicture
 * @param {number} pitchMm the size of one of its pixels
 * @param {(x: number, y: number) => number} densestAt the densest thing before
 *   the body at a place on the picture, in HU
 * @param {number} [levelHu] the density the relief's surface was taken at
 *   (LETTERING_LEVELS_HU in volumeProjections.js): print is asked for on one
 *   that only print reaches, stitching on any other
 * @returns {object[]} each with its box on the picture (`x`, `y`, `width`,
 *   `height`), `inkMm`, and `turnedDownBy` (null for lettering)
 */
export function strokePatchesIn(
  relief,
  pitchMm,
  densestAt,
  levelHu = -Infinity,
) {
  const { width, height } = relief;
  const mask = thinRaisedMask(relief, pitchMm);
  const { pieces, pieceAt } = piecesOfMask(mask, width, height);
  const limits = limitsAt(levelHu);
  const grid = { mask, pieceAt, width, height, pitchMm, densestAt, limits };
  const hardPlaces = hardPlacesByPiece(pieces.length, grid);
  const strokes = pieces
    .map((piece) => measuredPiece(piece, pitchMm, hardPlaces[piece.id]))
    .filter(isStroke);
  return patchesOfStrokes(strokes, pieces.length, grid).map((members) =>
    patchOf(members, grid),
  );
}

/**
 * The patches of a relief picture that look like stitched or embossed
 * lettering.
 *
 * @param {{pixels: Float32Array, width: number, height: number}} relief
 *   millimetres proud of the thread surface, from reliefPicture
 * @param {number} pitchMm the size of one of its pixels
 * @param {(x: number, y: number) => number} densestAt the densest thing before
 *   the body at a place on the picture, in HU
 * @param {number} [levelHu] the density the relief's surface was taken at
 * @returns {{x: number, y: number, width: number, height: number}[]} boxes on
 *   the picture
 */
export function stitchedLetteringIn(relief, pitchMm, densestAt, levelHu) {
  return strokePatchesIn(relief, pitchMm, densestAt, levelHu).filter(
    (patch) => patch.turnedDownBy === null,
  );
}
