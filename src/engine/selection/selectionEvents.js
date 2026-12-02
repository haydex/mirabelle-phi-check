/**
 * What is announced about a mask selection, whichever engine draws it. The
 * mask pages listen for these through the engine's front (eventTarget).
 */
import { ToolsEnums } from "../enums";

/**
 * A selection's box has changed. Cornerstone's own name for "a
 * segmentation's data was modified", which is how its selections say so.
 * The detail holds `segmentationId`.
 */
export const SELECTION_CHANGED_EVENT =
  ToolsEnums.Events.SEGMENTATION_DATA_MODIFIED;

/**
 * Fired on every step of a rectangle being drawn, with the voxel box of the
 * rectangle so far (`segmentationId`, `bounds`). The selection itself only
 * changes when the drawing ends, so without this the other panes would not
 * follow it. Listeners merge it with the box already selected.
 */
export const MASK_LIVE_DRAW_EVENT = "mirabelle_maskLiveDraw";

/**
 * Fired once as a rectangle is begun, before any step has given it a size
 * (`segmentationId`). The Mask page shows a hidden selection again at this
 * moment, so nothing is drawn unseen.
 */
export const MASK_DRAW_START_EVENT = "mirabelle_maskDrawStart";

/**
 * A rectangle was given up before it was finished: a tap, a second finger,
 * a gesture the browser took over (`segmentationId`). Listeners put their
 * preview back to the box already selected.
 */
export const MASK_DRAW_CANCEL_EVENT = "mirabelle_maskDrawCancel";
