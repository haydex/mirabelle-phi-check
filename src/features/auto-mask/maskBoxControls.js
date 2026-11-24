/**
 * What a mask box adds to its mark on a 2D pane: a remove button and, once its
 * label has chosen it, dragging to move and resize it under the selection tool.
 */

import { isSameSelection } from "@/lib/maskDrafts";
import {
  createMaskEffectLayer,
  styleMaskEffectLayer,
} from "@/lib/maskEffect2D";
import { messages } from "@/lib/messages";
import {
  attachBoxInteractions,
  cloneCoords,
  placeMaskEffectLayer,
} from "@/lib/viewportFrame";

import {
  cancelMaskBoxEdit,
  commitMaskBoxEdit,
  previewMaskBoxEdit,
  removeMaskBox,
} from "./autoMaskStore";

import "./autoMask.css";

// The selection box's fill at full opacity (see SELECTION_BOX_STYLE in MaskIEC).
export const FULL_FILL_ALPHA = 0.36;

function createRemoveButton(onRemove) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "auto-mask-remove";
  button.title = messages.autoMask.removeBox;
  button.setAttribute("aria-label", messages.autoMask.removeBox);
  button.textContent = "×";
  // Not a drag of the box underneath, and not a click on the image.
  button.addEventListener("pointerdown", (event) => event.stopPropagation());
  button.addEventListener("mousedown", (event) => event.stopPropagation());
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    onRemove();
  });
  return button;
}

// The Result preview of a box, in the marks' layer and under every mark in it,
// so the outlines, labels and handles stay on top.
function createEffectLayer(mark) {
  const layer = createMaskEffectLayer(mark.parentElement);
  layer.style.zIndex = "-1";
  return layer;
}

function createControls(entry, viewport) {
  const { mark, label } = entry;
  const effectLayer = createEffectLayer(mark);
  let box = null;
  let liveCoords = null;
  // Set from the press to the release: a drag owns its box's position until then.
  let dragStart = null;

  const removeButton = createRemoveButton(() => removeMaskBox(box));
  mark.appendChild(removeButton);

  const { handles, cancelDrag } = attachBoxInteractions(viewport, mark, {
    getCoords: () => liveCoords,
    setCoords: (next) => {
      liveCoords = next;
      previewMaskBoxEdit(box, next);
    },
    isInteractive: () => Boolean(box?.editable),
    begin: () => {
      dragStart = cloneCoords(liveCoords);
    },
    commit: () => {
      // A click on the box only chooses it, and isn't a step to undo.
      const moved = !isSameSelection(liveCoords, dragStart);
      dragStart = null;
      if (moved) commitMaskBoxEdit(box, liveCoords);
      else cancelMaskBoxEdit();
    },
    cancel: () => {
      liveCoords = dragStart;
      dragStart = null;
      cancelMaskBoxEdit();
    },
  });

  return {
    update(nextBox, coords, selected, gateBySlice) {
      box = nextBox;
      if (!dragStart) liveCoords = coords;
      // Only the chosen box takes the mouse. A face box covers most of a head,
      // and drawing over it has to start a new box, not drag that one away.
      const takesMouse = box.editable && selected;
      mark.style.pointerEvents = takesMouse ? "auto" : "none";
      mark.style.cursor = takesMouse ? "move" : "";
      label.title = box.editable ? messages.autoMask.chooseBox : "";
      // With the Result preview on, the preview is the fill: the box's own
      // tint over it would colour the black or grey being checked.
      const tint = box.effect ? 0 : box.fillOpacity * FULL_FILL_ALPHA;
      mark.style.setProperty("--mask-box-fill", `${tint * 100}%`);
      styleMaskEffectLayer(effectLayer, box.effect, box.fillOpacity);
      placeMaskEffectLayer(
        viewport,
        effectLayer,
        coords,
        box.effect,
        gateBySlice,
      );
      handles.forEach((handle) => {
        handle.style.display = takesMouse ? "block" : "none";
      });
    },
    dispose() {
      cancelDrag();
      // The mark outlives these controls if its flag stays on screen, and the
      // drag listeners can't come off it, so they have to stop responding.
      box = null;
      effectLayer.remove();
      removeButton.remove();
      handles.forEach((handle) => handle.remove());
      label.title = "";
      mark.style.pointerEvents = "";
      mark.style.cursor = "";
    },
  };
}

/**
 * Keep a mark's controls in step with its box, adding them the first time.
 *
 * @param {object} entry the pane's record of the mark
 * @param {object} box from the snapshot's maskBoxes
 * @param {{i: object, j: object, k: object}} coords where this pane draws it
 * @param {boolean} selected
 * @param {object} viewport
 * @param {boolean} gateBySlice whether the box shows only on the slices it covers
 */
export function syncMaskBoxControls(
  entry,
  box,
  coords,
  selected,
  viewport,
  gateBySlice,
) {
  entry.maskControls ??= createControls(entry, viewport);
  entry.maskControls.update(box, coords, selected, gateBySlice);
}

/** Take the controls off a mark that's gone, or back to being a flag's mark. */
export function disposeMaskBoxControls(entry) {
  entry.maskControls?.dispose();
  entry.maskControls = null;
}
