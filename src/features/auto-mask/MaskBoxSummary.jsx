import React from "react";
import { useSelector } from "react-redux";

import MaterialIcon from "@/components/MaterialIcon";
import { selectFinding } from "@/features/phi/phiStore";
import { isCheckRunning } from "@/features/phi/phiStatus";
import { messages } from "@/lib/messages";

import { BOX_KIND } from "./autoMaskBoxes";
import { removeMaskBox } from "./autoMaskStore";

import "./autoMask.css";

function AddedBoxRow({ box }) {
  const { autoMask } = messages;
  const slices = autoMask.addedDetail(box.coords.k.min, box.coords.k.max);
  return (
    <li className="auto-mask-added-row">
      <button
        type="button"
        className="auto-mask-added-go"
        onClick={() => selectFinding(box.id)}
      >
        <span
          className="auto-mask-added-color"
          style={{ background: box.color }}
          aria-hidden="true"
        />
        {`${autoMask.labels.added} · ${slices}`}
      </button>
      <button
        type="button"
        className="auto-mask-added-remove"
        title={autoMask.removeBox}
        aria-label={autoMask.removeBox}
        onClick={() => removeMaskBox(box)}
      >
        {autoMask.removeBoxShort}
      </button>
    </li>
  );
}

// What the curator can do with the boxes. Only the Mask page draws and saves them;
// elsewhere they're a preview.
function boxesHint(snapshot, savesMasks) {
  const { autoMask } = messages;
  if (isCheckRunning(snapshot)) return autoMask.scanning;
  return savesMasks ? autoMask.hint : autoMask.previewHint;
}

/**
 * The mode's standing in the PHI panel: how many boxes there are, and the ones the
 * curator drew. Detected boxes are checked on the flags' own cards below it, which
 * show what was found.
 */
export default function MaskBoxSummary({ snapshot }) {
  // The page with Accept Selection is the one that saves a mask.
  const savesMasks = useSelector(
    (state) => state.presentation.buttonConfig.masker.visibility.accept,
  );
  const { maskBoxes } = snapshot;
  if (!maskBoxes) return null;
  const { autoMask } = messages;
  const kept = maskBoxes.filter((box) => !box.removed);
  const added = kept.filter((box) => box.kind === BOX_KIND.ADDED);
  const removedCount = maskBoxes.length - kept.length;
  return (
    <section className="auto-mask-summary" aria-label={autoMask.summaryLabel}>
      <p className="auto-mask-count">{autoMask.count(kept.length)}</p>
      <p className="auto-mask-note">{boxesHint(snapshot, savesMasks)}</p>
      {removedCount > 0 && (
        <p className="auto-mask-note">{autoMask.removed(removedCount)}</p>
      )}
      {savesMasks && kept.length > 1 && (
        <p className="phi-warning">
          <MaterialIcon icon="save" />
          <span>{autoMask.oneBoxOnly(kept.length)}</span>
        </p>
      )}
      {added.length > 0 && (
        <ul className="auto-mask-added">
          {added.map((box) => (
            <AddedBoxRow key={box.id} box={box} />
          ))}
        </ul>
      )}
    </section>
  );
}
