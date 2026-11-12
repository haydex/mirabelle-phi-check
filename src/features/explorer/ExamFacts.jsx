import React, { useSyncExternalStore } from "react";

import { formatSize } from "@/components/IecExplorer";
import MaterialIcon from "@/components/MaterialIcon";
import ModalityChip from "@/components/ModalityChip";
import { getExamSummary, usePhiSnapshot } from "@/features/phi/phiStore";
import { shortcutProps } from "@/features/shortcuts";
import {
  getCachedSizeEstimate,
  getSizeEstimatesVersion,
  statusKind,
  subscribeSizeEstimates,
} from "@/lib/iecExplorerData";
import {
  getThumbnailText,
  getThumbnailTextVersion,
  subscribeThumbnailText,
} from "@/lib/thumbnailText";
import {
  getTileFindingsVersion,
  phiExamKey,
  subscribeTileFindings,
  tilePhiFlag,
} from "@/lib/tilePhi";

import { STATUS_LOOKS } from "./explorerTones";

// The PHI marks' tones (phi-tone-*).
import "@/features/phi/phiMarks.css";

const STATUS_WORDS = {
  pending: "Waiting",
  done: "Done",
  skipped: "Skipped",
};

/**
 * The exam's PHI flag as its tile shows it: what the viewer's check found
 * once it has been opened, and before that its details, its header and the
 * text on its thumbnail (lib/tilePhi). Re-read as any of those change.
 */
function useTileFlag(kind, id, bodyPart) {
  usePhiSnapshot();
  useSyncExternalStore(
    subscribeTileFindings,
    getTileFindingsVersion,
    getTileFindingsVersion,
  );
  useSyncExternalStore(
    subscribeThumbnailText,
    getThumbnailTextVersion,
    getThumbnailTextVersion,
  );
  if (!id) return null;
  return tilePhiFlag({
    kind,
    id,
    summary: getExamSummary(phiExamKey(kind, id)),
    bodyPart,
    text: getThumbnailText(kind, id),
  });
}

function useSizeWords(id) {
  useSyncExternalStore(
    subscribeSizeEstimates,
    getSizeEstimatesVersion,
    getSizeEstimatesVersion,
  );
  const size = id ? formatSize(getCachedSizeEstimate(id)) : null;
  return size ? `~${size}` : null;
}

function StatusChip({ kind, status }) {
  const bucket = statusKind(kind, status);
  if (!bucket) return null;
  return (
    <span className={`explorer-status is-${bucket}`}>
      <MaterialIcon icon={STATUS_LOOKS[bucket].icon} />
      {status || STATUS_WORDS[bucket]}
    </span>
  );
}

/**
 * What the chosen exam's tile knows, under its preview: its number and
 * status, its modality and series, how many images, and any PHI signs seen
 * before it is opened. Then the button that opens it in the viewer.
 *
 * None of it is a heading or a button's words, so a safe screenshot hides
 * all of it.
 *
 * @param {object} props
 * @param {string} props.kind the list's name in lib/iecExplorerData
 * @param {string} props.id the chosen exam
 * @param {object | null} props.info its row (lib/iecExplorerData.getRowInfo)
 * @param {string} props.idLabel "IEC" or "File"
 * @param {(id: string) => void} props.onOpen
 */
export default function ExamFacts({ kind, id, info, idLabel, onOpen }) {
  const flag = useTileFlag(kind, id, info?.bodyPart);
  const size = useSizeWords(id);
  const isNifti = kind === "nifti";
  const series = isNifti
    ? info?.secondary
    : info?.modality
      ? info.description
      : info?.secondary;
  // Each with the icon that says what the number or word is.
  const amounts = [
    info?.volumetric != null && {
      icon: info.volumetric ? "deployed_code" : "layers",
      tone: "violet",
      words: info.volumetric ? "Volume" : "Stack",
    },
    info?.count != null && {
      icon: "photo_library",
      tone: "blue",
      words: `${info.count.toLocaleString()} ${
        info.count === 1 ? "image" : "images"
      }`,
    },
    info?.bodyPart && {
      icon: "accessibility_new",
      tone: "teal",
      words: info.bodyPart,
    },
    size && { icon: "memory", tone: "amber", words: size },
  ].filter(Boolean);

  return (
    <div className="explorer-facts">
      <p className="explorer-facts__line">
        <span className="explorer-facts__id">
          {idLabel}
          <span className="explorer-id">{id}</span>
        </span>
        {info && <StatusChip kind={kind} status={info.status} />}
      </p>
      {series && (
        <p className="explorer-facts__series">
          <ModalityChip modality={info?.modality} />
          <span>{series}</span>
        </p>
      )}
      {amounts.length > 0 && (
        <p className="explorer-facts__amounts">
          {amounts.map(({ icon, tone, words }) => (
            <span key={icon} className={`explorer-tone is-${tone}`}>
              <MaterialIcon icon={icon} />
              {words}
            </span>
          ))}
        </p>
      )}
      {flag && (
        <p className={`explorer-facts__phi phi-tone-${flag.severity}`}>
          <MaterialIcon icon="gpp_maybe" />
          <span>{flag.title}</span>
        </p>
      )}
      <button
        type="button"
        className="explorer-open"
        title={`Open this ${idLabel} in the viewer`}
        onClick={() => onOpen(id)}
        {...shortcutProps("explorer.open")}
      >
        <MaterialIcon icon="open_in_new" />
        Open in the viewer
      </button>
    </div>
  );
}
