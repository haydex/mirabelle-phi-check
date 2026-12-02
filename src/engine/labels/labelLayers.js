/**
 * Label layers: what a DICOM SEG marks in a volume, for the exams Mirabelle's
 * own engine shows.
 *
 * A layer holds one number for each voxel of its volume: 0 for nothing, or
 * the number of the segment the voxel belongs to. A SEG whose segments
 * overlap needs more than one layer. With Cornerstone this is a labelmap
 * segmentation, and each viewport keeps its own copy of how it is drawn.
 * Here a layer has one look (which segments show, their colours, how strong
 * the fill is, whether they are outlined) and every pane that shows its
 * volume draws it that way.
 *
 * The slices are kept in the volume's own slice order, and a slice with no
 * label in it is null.
 */

// id → the layer.
const layers = new Map();
const listeners = new Set();

const DEFAULT_LOOK = Object.freeze({ fillOpacity: 0.5, outline: true });

// The highest segment number in a set of slices.
function highestSegmentIn(slices) {
  let highest = 0;
  for (const slice of slices) {
    if (!slice) continue;
    for (let index = 0; index < slice.length; index += 1) {
      if (slice[index] > highest) highest = slice[index];
    }
  }
  return highest;
}

function tellListeners(layer) {
  layer.version += 1;
  listeners.forEach((listener) => listener(layer));
}

/**
 * @param {string} id The layer's id (a "segmentation id", in Cornerstone's
 *   words).
 * @param {object} layer
 * @param {string} layer.volumeId The volume it marks.
 * @param {number[]} layer.dimensions That volume's voxels along each axis.
 * @param {Array<Uint8Array | Uint16Array | null>} layer.slices Each slice's
 *   labels, row by row, or null where it has none.
 */
export function addLabelLayer(id, { volumeId, dimensions, slices }) {
  const layer = {
    id,
    volumeId,
    dimensions: [...dimensions],
    slices,
    highestSegment: highestSegmentIn(slices),
    // Segment number → [red, green, blue], each 0 to 255.
    colours: new Map(),
    // The segments not shown.
    hidden: new Set(),
    ...DEFAULT_LOOK,
    // Goes up with every change, for what draws the layer to know by.
    version: 0,
  };
  layers.set(id, layer);
  tellListeners(layer);
}

export function removeLabelLayer(id) {
  const layer = layers.get(id);
  if (!layer) return;
  layers.delete(id);
  tellListeners(layer);
}

export function removeAllLabelLayers() {
  [...layers.keys()].forEach(removeLabelLayer);
}

export const getLabelLayer = (id) => layers.get(id);

/** The layers that mark a volume, in the order they were added. */
export const labelLayersOf = (volumeId) =>
  [...layers.values()].filter((layer) => layer.volumeId === volumeId);

function change(id, apply) {
  const layer = layers.get(id);
  if (!layer) return false;
  apply(layer);
  tellListeners(layer);
  return true;
}

/** Show or hide one segment of a layer. */
export const setSegmentShown = (id, segment, shown) =>
  change(id, (layer) => {
    if (shown) layer.hidden.delete(segment);
    else layer.hidden.add(segment);
  });

/** @param {number[]} colour [red, green, blue], each 0 to 255. */
export const setSegmentColour = (id, segment, colour) =>
  change(id, (layer) => layer.colours.set(segment, colour.slice(0, 3)));

/**
 * How a layer is drawn.
 * @param {{ fillOpacity?: number, outline?: boolean }} look
 */
export const setLabelLayerLook = (id, look) =>
  change(id, (layer) => {
    if (look.fillOpacity !== undefined) layer.fillOpacity = look.fillOpacity;
    if (look.outline !== undefined) layer.outline = look.outline;
  });

/**
 * Run `listener(layer)` whenever a layer is added, changed or removed.
 * @returns {() => void} Stops.
 */
export function watchLabelLayers(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
