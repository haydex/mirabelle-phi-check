import React, { useRef, useState } from "react";
import { useSelector } from "react-redux";

import MaterialIcon from "@/components/MaterialIcon";
import { selectFinding } from "@/features/phi/phiStore";
import { isCheckRunning } from "@/features/phi/phiStatus";
import { MASK_MODE } from "@/lib/maskViewPrefs";
import { messages } from "@/lib/messages";

import { BOX_KIND } from "./autoMaskBoxes";
import {
  BOX_NAME_MAX_LENGTH,
  moveAddedBox,
  removeAddedBoxes,
  removeMaskBox,
  renameAddedBox,
  setAddedBoxHidden,
} from "./autoMaskStore";

import "./autoMask.css";

// The box's name, typed over in place. It's kept on Enter or on leaving the field,
// and Escape puts back what was there.
function BoxNameField({ box }) {
  const [typed, setTyped] = useState(null);
  const cancelled = useRef(false);
  const finish = () => {
    if (typed !== null && !cancelled.current) renameAddedBox(box, typed);
    cancelled.current = false;
    setTyped(null);
  };
  const onKeyDown = (event) => {
    if (event.key === "Escape") cancelled.current = true;
    if (event.key === "Enter" || event.key === "Escape") {
      event.currentTarget.blur();
    }
  };
  return (
    <input
      type="text"
      className="auto-mask-added-name"
      value={typed ?? box.name}
      maxLength={BOX_NAME_MAX_LENGTH}
      spellCheck={false}
      title={messages.autoMask.renameBox}
      aria-label={messages.autoMask.renameBox}
      onChange={(event) => setTyped(event.target.value)}
      onBlur={finish}
      onKeyDown={onKeyDown}
    />
  );
}

function BoxIconButton({ icon, label, onClick, pressed }) {
  return (
    <button
      type="button"
      className="auto-mask-added-icon"
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      onClick={onClick}
    >
      <MaterialIcon icon={icon} />
    </button>
  );
}

// Whether the mouse is over the lower half of the row it's dragging across.
function isOverLowerHalf(event) {
  const { top, height } = event.currentTarget.getBoundingClientRect();
  return event.clientY > top + height / 2;
}

function rowClassName(hidden, dragged, dropSide) {
  const names = ["auto-mask-added-row"];
  if (hidden) names.push("is-hidden");
  if (dragged) names.push("is-dragged");
  if (dropSide) names.push(`is-drop-${dropSide}`);
  return names.join(" ");
}

// The grip a row is dragged by. Only the grip starts a drag, so dragging in
// the name field still selects its text.
function RowGrip({ onDragStart, onDragEnd }) {
  const startDrag = (event) => {
    const row = event.currentTarget.closest("li");
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", "");
    if (row) event.dataTransfer.setDragImage(row, 8, row.offsetHeight / 2);
    onDragStart();
  };
  return (
    <span
      className="auto-mask-added-grip"
      title={messages.autoMask.reorderBox}
      draggable
      onDragStart={startDrag}
      onDragEnd={onDragEnd}
    >
      <MaterialIcon icon="drag_indicator" />
    </span>
  );
}

function AddedBoxRow({ box, reorder }) {
  const { autoMask } = messages;
  const hidden = Boolean(box.hiddenByCurator);
  const dragged = reorder.draggedId === box.id;
  const dropSide = reorder.drop?.id === box.id ? reorder.drop.side : null;
  const onDragOver = (event) => {
    if (!reorder.draggedId) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    reorder.setDropOn(box.id, isOverLowerHalf(event) ? "after" : "before");
  };
  return (
    <li
      className={rowClassName(hidden, dragged, dragged ? null : dropSide)}
      onDragOver={onDragOver}
      onDrop={(event) => {
        event.preventDefault();
        reorder.finish();
      }}
    >
      <RowGrip
        onDragStart={() => reorder.start(box.id)}
        onDragEnd={reorder.cancel}
      />
      <span
        className="auto-mask-added-color"
        style={{ background: box.color }}
        aria-hidden="true"
      />
      <BoxNameField box={box} />
      <button
        type="button"
        className="auto-mask-added-go"
        title={autoMask.goToBox}
        onClick={() => selectFinding(box.id)}
      >
        {autoMask.addedDetail(box.coords.k.min, box.coords.k.max)}
      </button>
      <BoxIconButton
        icon={hidden ? "visibility_off" : "visibility"}
        label={hidden ? autoMask.showBox : autoMask.hideBox}
        pressed={hidden}
        onClick={() => setAddedBoxHidden(box, !hidden)}
      />
      <BoxIconButton
        icon="delete"
        label={autoMask.removeBox}
        onClick={() => removeMaskBox(box)}
      />
    </li>
  );
}

// The boxes the curator drew. Ten show at a time and the rest scroll, so a long
// list doesn't push the flags' cards out of the panel.
// Dragging a row by its grip to another place in the list.
function useRowReorder() {
  const [draggedId, setDraggedId] = useState(null);
  const [drop, setDrop] = useState(null);
  const cancel = () => {
    setDraggedId(null);
    setDrop(null);
  };
  return {
    draggedId,
    drop,
    start: setDraggedId,
    cancel,
    setDropOn: (id, side) => {
      if (drop?.id !== id || drop.side !== side) setDrop({ id, side });
    },
    finish: () => {
      if (draggedId && drop) {
        moveAddedBox(draggedId, drop.id, drop.side === "after");
      }
      cancel();
    },
  };
}

function AddedBoxList({ added }) {
  const { autoMask } = messages;
  const reorder = useRowReorder();
  return (
    <div className="auto-mask-added" aria-label={autoMask.addedListLabel}>
      <div className="auto-mask-added-head">
        <span>{autoMask.addedCount(added.length)}</span>
        <button
          type="button"
          className="auto-mask-added-clear"
          title={autoMask.removeAllTitle}
          onClick={removeAddedBoxes}
        >
          <MaterialIcon icon="delete_sweep" />
          {autoMask.removeAll}
        </button>
      </div>
      {/* Its own scroll area inside the panel, so it carries its own round
          up/down arrows (RouteLayout.css, .scroll-arrows). */}
      <div className="scroll-arrows">
        <ul className="auto-mask-added-rows">
          {added.map((box) => (
            <AddedBoxRow key={box.id} box={box} reorder={reorder} />
          ))}
        </ul>
      </div>
    </div>
  );
}

// What the curator can do with the boxes. Only the Mask page draws and saves them;
// elsewhere they're a preview. Without Auto PHI masks there are no flags' boxes
// to speak of, and a scan still running adds none.
function boxesHint(snapshot, savesMasks, detects) {
  const { autoMask } = messages;
  if (detects && isCheckRunning(snapshot)) return autoMask.scanning;
  if (!savesMasks) return autoMask.previewHint;
  return detects ? autoMask.hint : autoMask.hintDrawn;
}

/**
 * The boxes' standing in the Masks panel (MaskBoxPanel), in the Multi mode: how
 * many there are, and the ones the curator drew. Detected boxes (Auto PHI masks)
 * are checked on the flags' own cards in the PHI panel, which show what was found.
 */
export default function MaskBoxSummary({ snapshot }) {
  // The page with Accept Selection is the one that saves a mask.
  const savesMasks = useSelector(
    (state) => state.presentation.buttonConfig.masker.visibility.accept,
  );
  const detects = useSelector((state) => state.options.autoMask);
  const multi = useSelector(
    (state) => state.options.maskMode === MASK_MODE.MULTI,
  );
  const { maskBoxes } = snapshot;
  // Single on the Mask page has an empty list only to keep the flags' outlines
  // off the image (useAutoMask), so there's nothing to sum up.
  if (!maskBoxes || !(detects || multi)) return null;
  const { autoMask } = messages;
  const kept = maskBoxes.filter((box) => !box.removed);
  const added = kept.filter((box) => box.kind === BOX_KIND.ADDED);
  const removedCount = maskBoxes.length - kept.length;
  return (
    <section className="auto-mask-summary" aria-label={autoMask.summaryLabel}>
      <p className="auto-mask-count">{autoMask.count(kept.length)}</p>
      <p className="auto-mask-note">
        {boxesHint(snapshot, savesMasks, detects)}
      </p>
      {removedCount > 0 && (
        <p className="auto-mask-note">{autoMask.removed(removedCount)}</p>
      )}
      {savesMasks && kept.length > 1 && (
        <p className="phi-warning">
          <MaterialIcon icon="save" />
          <span>{autoMask.oneBoxOnly(kept.length)}</span>
        </p>
      )}
      {added.length > 0 && <AddedBoxList added={added} />}
    </section>
  );
}
