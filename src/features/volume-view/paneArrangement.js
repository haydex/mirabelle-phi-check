/**
 * How a volume exam's viewports are arranged: a tree of splits with a pane at
 * each leaf.
 *
 *   { pane: "axial2d" }
 *   { split: "row", children: [...], sizes: [0.5, 0.5] }
 *
 * A "row" lays its children side by side and a "column" one above the other.
 * `sizes` are each child's share of the split and add up to 1. A split never
 * holds a split of its own kind, so each line between panes belongs to
 * exactly one split.
 *
 * Nothing here changes a tree it is given: the tree lives in the Redux store.
 * No pane ids either, so viewportPanes.js can build on this.
 */

// The smallest share of its split a pane keeps when a line is dragged.
const MIN_SHARE = 0.1;
// The viewer's width over its height, when nobody measured it.
const USUAL_ASPECT = 1.6;
// Grid tracks are counted in these steps, so edges that meet share a line.
const LINE_STEPS = 10000;
const CLOSE = 1 / LINE_STEPS;

const WHOLE = Object.freeze({ left: 0, right: 1, top: 0, bottom: 1 });
const EDGES = Object.freeze(["left", "right", "top", "bottom"]);

// Where a pane docked on each side goes: in which kind of split, and whether
// it comes first there.
const DOCK_SIDES = Object.freeze({
  left: { split: "row", first: true },
  right: { split: "row", first: false },
  top: { split: "column", first: true },
  bottom: { split: "column", first: false },
});

// Which edges matter on each side: the one that touches a neighbour, the
// neighbour's edge it touches, and the two that bound the shared stretch.
const SIDE_EDGES = Object.freeze({
  left: ["left", "right", "top", "bottom"],
  right: ["right", "left", "top", "bottom"],
  top: ["top", "bottom", "left", "right"],
  bottom: ["bottom", "top", "left", "right"],
});

const isLeaf = (node) => typeof node.pane === "string";
const leaf = (pane) => ({ pane });
const evenSizes = (count) => Array.from({ length: count }, () => 1 / count);

/**
 * A split of `children`, with any child split of the same kind folded into
 * it. One child alone needs no split.
 */
function makeSplit(direction, children, sizes) {
  if (children.length === 1) return children[0];
  const total = sizes.reduce((sum, size) => sum + size, 0);
  const flatChildren = [];
  const flatSizes = [];
  children.forEach((child, index) => {
    const share = sizes[index] / total;
    if (child.split !== direction) {
      flatChildren.push(child);
      flatSizes.push(share);
      return;
    }
    child.children.forEach((grandchild, grandIndex) => {
      flatChildren.push(grandchild);
      flatSizes.push(share * child.sizes[grandIndex]);
    });
  });
  return { split: direction, children: flatChildren, sizes: flatSizes };
}

const evenSplit = (direction, children) =>
  makeSplit(direction, children, evenSizes(children.length));

/**
 * The arrangement `panes` get by themselves, in the order given: one fills
 * the viewer, two sit side by side, the first of three runs down the left
 * with the others stacked beside it, and four make a two-by-two grid.
 */
export function arrangementFromPanes(panes) {
  const [first, second, third, fourth] = panes.map(leaf);
  if (panes.length <= 1) return first ?? null;
  if (panes.length === 2) return evenSplit("row", [first, second]);
  if (panes.length === 3) {
    return evenSplit("row", [first, evenSplit("column", [second, third])]);
  }
  return evenSplit("column", [
    evenSplit("row", [first, second]),
    evenSplit("row", [third, fourth]),
  ]);
}

/** The panes in an arrangement, in reading order. */
export function panesIn(node) {
  return isLeaf(node) ? [node.pane] : node.children.flatMap(panesIn);
}

/** `node` with `pane` taken out, or null when nothing is left. */
export function withoutPane(node, pane) {
  if (isLeaf(node)) return node.pane === pane ? null : node;
  const children = [];
  const sizes = [];
  node.children.forEach((child, index) => {
    const kept = withoutPane(child, pane);
    if (!kept) return;
    children.push(kept);
    sizes.push(node.sizes[index]);
  });
  return children.length > 0 ? makeSplit(node.split, children, sizes) : null;
}

/** The part of `box` each child of a split takes. */
function childBoxes(node, box) {
  const [start, end] =
    node.split === "row" ? ["left", "right"] : ["top", "bottom"];
  const extent = box[end] - box[start];
  let from = box[start];
  return node.sizes.map((size, index) => {
    const isLast = index === node.sizes.length - 1;
    const to = isLast ? box[end] : from + size * extent;
    const childBox = { ...box, [start]: from, [end]: to };
    from = to;
    return childBox;
  });
}

/**
 * Where each pane sits in the viewer: its edges as fractions of the viewer's
 * width and height, by pane id, in reading order.
 */
export function paneBoxes(node, box = WHOLE) {
  if (isLeaf(node)) return { [node.pane]: box };
  const boxes = childBoxes(node, box);
  return Object.assign(
    {},
    ...node.children.map((child, index) => paneBoxes(child, boxes[index])),
  );
}

/** Whether two arrangements put the same panes in the same places. */
export function sameArrangement(a, b) {
  const boxesA = paneBoxes(a);
  const boxesB = paneBoxes(b);
  const panes = Object.keys(boxesA);
  return (
    panes.length === Object.keys(boxesB).length &&
    panes.every(
      (pane) =>
        boxesB[pane] &&
        EDGES.every(
          (edge) => Math.abs(boxesA[pane][edge] - boxesB[pane][edge]) < CLOSE,
        ),
    )
  );
}

/** `node` with panes `a` and `b` in each other's places. */
export function swappedPanes(node, a, b) {
  if (isLeaf(node)) {
    if (node.pane === a) return leaf(b);
    return node.pane === b ? leaf(a) : node;
  }
  return {
    ...node,
    children: node.children.map((child) => swappedPanes(child, a, b)),
  };
}

/** `node` and `pane` as a pair, `pane` on `side` with `share` of the two. */
function pairedWith(node, pane, side, share = 0.5) {
  const { split, first } = DOCK_SIDES[side];
  return first
    ? makeSplit(split, [leaf(pane), node], [share, 1 - share])
    : makeSplit(split, [node, leaf(pane)], [1 - share, share]);
}

/** `pane` put on `side` of the pane `target`, sharing its place half and half. */
function dockedBeside(node, pane, target, side) {
  if (isLeaf(node)) {
    return node.pane === target ? pairedWith(node, pane, side) : node;
  }
  return makeSplit(
    node.split,
    node.children.map((child) => dockedBeside(child, pane, target, side)),
    node.sizes,
  );
}

/** `pane` put along the whole of `side`, as wide as the panes it joins. */
function dockedAlong(node, pane, side) {
  const joins = node.split === DOCK_SIDES[side].split;
  const neighbours = joins ? node.children.length : 1;
  return pairedWith(node, pane, side, 1 / (neighbours + 1));
}

/**
 * `arrangement` with `pane` moved to `side` of the pane `target`, or of the
 * whole viewer when `target` is null. The same tree back if that can't be.
 */
export function dockedPane(arrangement, pane, target, side) {
  const rest = withoutPane(arrangement, pane);
  if (!rest) return arrangement;
  if (target === null) return dockedAlong(rest, pane, side);
  if (!panesIn(rest).includes(target)) return arrangement;
  return dockedBeside(rest, pane, target, side);
}

/**
 * `arrangement` with `pane` added: the largest pane gives up half of its
 * place, split across its longer side. `aspect` is the viewer's width over its
 * height.
 */
export function withPane(arrangement, pane, aspect = USUAL_ASPECT) {
  const width = (box) => (box.right - box.left) * aspect;
  const height = (box) => box.bottom - box.top;
  const area = (box) => width(box) * height(box);
  // Of equals, the last in reading order, so the new pane lands at the end.
  const [largest, box] = Object.entries(paneBoxes(arrangement)).reduce(
    (best, entry) => (area(entry[1]) >= area(best[1]) - CLOSE ? entry : best),
  );
  const side = width(box) >= height(box) ? "right" : "bottom";
  return dockedBeside(arrangement, pane, largest, side);
}

/** The pane that shares the most of `pane`'s edge on `side`, or null. */
export function neighbourOf(arrangement, pane, side) {
  const boxes = paneBoxes(arrangement);
  const own = boxes[pane];
  if (!own) return null;
  const [edge, facing, from, to] = SIDE_EDGES[side];
  let nearest = null;
  for (const [other, box] of Object.entries(boxes)) {
    if (other === pane || Math.abs(box[facing] - own[edge]) > CLOSE) continue;
    const shared = Math.min(box[to], own[to]) - Math.max(box[from], own[from]);
    if (shared > CLOSE && shared > (nearest?.shared ?? 0)) {
      nearest = { pane: other, shared };
    }
  }
  return nearest?.pane ?? null;
}

/** `node` with the split at `path` (child indexes from the top) changed. */
function withSplitAt(node, path, change) {
  if (isLeaf(node)) return node;
  if (path.length === 0) return change(node);
  const [step, ...rest] = path;
  return {
    ...node,
    children: node.children.map((child, index) =>
      index === step ? withSplitAt(child, rest, change) : child,
    ),
  };
}

/** How many panes lie side by side across `node`, measured along `direction`. */
function panesAcross(node, direction) {
  if (isLeaf(node)) return 1;
  const counts = node.children.map((child) => panesAcross(child, direction));
  return node.split === direction
    ? counts.reduce((sum, count) => sum + count, 0)
    : Math.max(...counts);
}

/**
 * `arrangement` with the line after child `index` of the split at `path` moved
 * by `delta`, a share of that split. Every pane on either side keeps at least
 * `minShare` of the split.
 */
export function resizedSplit(
  arrangement,
  { path, index },
  delta,
  minShare = MIN_SHARE,
) {
  return withSplitAt(arrangement, path, (node) => {
    const pair = node.sizes[index] + node.sizes[index + 1];
    const least = (child) => minShare * panesAcross(child, node.split);
    const lowest = least(node.children[index]);
    const highest = pair - least(node.children[index + 1]);
    if (lowest > highest) return node;
    const moved = Math.min(
      highest,
      Math.max(lowest, node.sizes[index] + delta),
    );
    const sizes = [...node.sizes];
    sizes[index] = moved;
    sizes[index + 1] = pair - moved;
    return { ...node, sizes };
  });
}

/** `arrangement` with the split at `path` sharing its room out evenly. */
export function evenedSplit(arrangement, { path }) {
  return withSplitAt(arrangement, path, (node) => ({
    ...node,
    sizes: evenSizes(node.children.length),
  }));
}

/** The lines between panes: one after each child of a split but the last. */
function splitLines(node, box = WHOLE, path = []) {
  if (isLeaf(node)) return [];
  const boxes = childBoxes(node, box);
  const start = node.split === "row" ? "left" : "top";
  const own = boxes.slice(1).map((childBox, index) => ({
    path,
    index,
    split: node.split,
    box,
    at: childBox[start],
  }));
  const inner = node.children.flatMap((child, index) =>
    splitLines(child, boxes[index], [...path, index]),
  );
  return [...own, ...inner];
}

const lineStep = (fraction) => Math.round(fraction * LINE_STEPS);

/** The grid lines a set of edges needs, in order, as steps across the viewer. */
function gridLines(fractions) {
  return [...new Set(fractions.map(lineStep))].sort((a, b) => a - b);
}

const trackSizes = (lines) =>
  lines
    .slice(1)
    .map((line, index) => `minmax(0, ${line - lines[index]}fr)`)
    .join(" ");

/**
 * An arrangement as a CSS grid: the tracks, each pane's `grid-area`, and each
 * line between panes with the `grid-area` of the track it starts.
 */
export function gridPlacement(arrangement) {
  const boxes = paneBoxes(arrangement);
  const edges = Object.values(boxes);
  const columnLines = gridLines(edges.flatMap((box) => [box.left, box.right]));
  const rowLines = gridLines(edges.flatMap((box) => [box.top, box.bottom]));
  const column = (fraction) => columnLines.indexOf(lineStep(fraction)) + 1;
  const row = (fraction) => rowLines.indexOf(lineStep(fraction)) + 1;
  const areaOf = ({ top, left, bottom, right }) =>
    [row(top), column(left), row(bottom), column(right)].join(" / ");

  const areas = Object.fromEntries(
    Object.entries(boxes).map(([pane, box]) => [pane, areaOf(box)]),
  );
  const dividers = splitLines(arrangement).map(
    ({ path, index, split, box, at }) => {
      const isRow = split === "row";
      const area = isRow
        ? [row(box.top), column(at), row(box.bottom), column(at) + 1]
        : [row(at), column(box.left), row(at) + 1, column(box.right)];
      return {
        key: `${path.join(".")}:${index}`,
        path,
        index,
        split,
        // The split's share of the viewer along the way the line moves.
        extent: isRow ? box.right - box.left : box.bottom - box.top,
        area: area.join(" / "),
      };
    },
  );
  return {
    columns: trackSizes(columnLines),
    rows: trackSizes(rowLines),
    areas,
    dividers,
  };
}

function readableNode(value) {
  if (typeof value?.pane === "string") return leaf(value.pane);
  const { split, children, sizes } = value ?? {};
  const isSplit =
    (split === "row" || split === "column") &&
    Array.isArray(children) &&
    Array.isArray(sizes) &&
    children.length > 1 &&
    children.length === sizes.length &&
    sizes.every((size) => Number.isFinite(size) && size > 0);
  if (!isSplit) return null;
  const nodes = children.map(readableNode);
  return nodes.every(Boolean) ? makeSplit(split, nodes, sizes) : null;
}

/**
 * A saved arrangement made safe to use: a tree of `knownPanes`, each at most
 * once. Null for anything else.
 */
export function readableArrangement(value, knownPanes) {
  const arrangement = readableNode(value);
  if (!arrangement) return null;
  const panes = panesIn(arrangement);
  const isKnown =
    new Set(panes).size === panes.length &&
    panes.every((pane) => knownPanes.includes(pane));
  return isKnown ? arrangement : null;
}
