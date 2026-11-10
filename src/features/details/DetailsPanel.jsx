import React from "react";
import quinceLogo from "@/assets/quince-small-logo.svg";
import MaterialIcon from "@/components/MaterialIcon";
import { DECISION, PhiValue, usePhiSnapshot } from "@/features/phi";

import { describeError } from "@/lib/describeError";
import { notify } from "@/lib/notify";
import { messages } from "@/lib/messages";
import "./DetailsPanel.css";

function downloadFile(details) {
  fetch(details["download_path"])
    .then((response) => {
      if (!response.ok) {
        throw new Error(`Download failed: ${response.status}`);
      }
      return response.blob();
    })
    .then((blob) => {
      const element = document.createElement("a");
      const url = URL.createObjectURL(blob);
      element.href = url;
      element.target = "_blank";
      element.download = details["download_name"];
      document.body.appendChild(element);
      element.click();
      document.body.removeChild(element);
      URL.revokeObjectURL(url);
    })
    .catch((error) => {
      console.error("Error downloading file:", describeError(error));
      notify.error(error, messages.errors.downloadFailed);
    });
}

function download(details) {
  const link = document.createElement("a");
  link.href = details["download_path"];
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

// Rows a safe screenshot can show in full: counts, statuses and settings, none of
// them free text. Anything else, or a row added later, stays hidden.
const SHAREABLE_ROWS = new Set([
  "IEC",
  "File ID",
  "Images in IEC",
  "Review Status",
  "Masking Status",
  "Masking Function",
  "Masking Filters",
  "Mask Center",
  "Mask Size",
  "Other Parameters",
  "Modality",
  "Body Part Examined",
]);

// What the PHI check flagged on this row, unless the curator has ruled it out. A
// safe screenshot counts it anyway.
function rowFlag({ findings, blackingOut }, key) {
  const finding = findings.find(({ fieldKey }) => fieldKey === key);
  if (!finding) return null;
  return blackingOut || finding.decision !== DECISION.NOT_PHI ? finding : null;
}

export default function DetailsPanel({ details, onReload }) {
  const phiSnapshot = usePhiSnapshot();
  const ignoredKeys = ["download_path", "download_name"];
  const handleDownload = "File ID" in details ? downloadFile : download;
  const entries = Object.entries(details).filter(
    ([key]) => !ignoredKeys.includes(key),
  );
  const examKeys = ["IEC", "File ID", "Images in IEC", "Review Status"];
  const isMaskKey = (key) => /^(mask|other parameters)/i.test(key);
  const groups = [
    {
      title: "Exam overview",
      entries: entries.filter(([key]) => examKeys.includes(key)),
    },
    {
      title: "Mask information",
      entries: entries.filter(([key]) => isMaskKey(key)),
    },
    {
      title: "Image metadata",
      entries: entries.filter(
        ([key]) => !examKeys.includes(key) && !isMaskKey(key),
      ),
    },
  ];

  function handleOpenInQuince(iec) {
    window.open(`/viewer/iec/${iec}`, "_blank");
  }

  return (
    <div
      id="details-panel"
      className="side-panel"
      data-curator-target="details"
    >
      <h2 id="title">
        <MaterialIcon icon="info" />
        <span>Details</span>
      </h2>
      <div className="wrapper">
        {groups
          .filter((group) => group.entries.length > 0)
          .map((group) => (
            <section className="details-section" key={group.title}>
              <h3>{group.title}</h3>
              <dl>
                {group.entries.map(([key, value]) => {
                  const isIEC = key.toLowerCase() === "iec";
                  const isStatus = /status$/i.test(key);
                  const isEmpty =
                    value === null || value === undefined || value === "";
                  const isCompact = [
                    ...examKeys,
                    "Modality",
                    "Body Part Examined",
                    "Masking Status",
                  ].includes(key);
                  const flag = rowFlag(phiSnapshot, key);
                  return (
                    <div
                      key={key}
                      className={`detail-item${isCompact ? " detail-item--compact" : ""}${flag ? ` has-phi is-${flag.severity}` : ""}`}
                      data-shareable={SHAREABLE_ROWS.has(key) || undefined}
                      title={
                        flag
                          ? messages.phi.details.flagged(flag.detail)
                          : undefined
                      }
                    >
                      <dt>
                        {flag && <MaterialIcon icon="gpp_maybe" />}
                        {key}
                      </dt>
                      <dd className={isIEC ? "detail-value-with-action" : ""}>
                        <span
                          className={
                            isEmpty
                              ? "detail-empty"
                              : isStatus
                                ? `detail-status${String(value).toLowerCase() === "good" ? " detail-status--good" : ""}`
                                : isIEC
                                  ? "detail-iec-value"
                                  : undefined
                          }
                        >
                          {isEmpty ? (
                            "—"
                          ) : flag ? (
                            <PhiValue
                              value={String(value)}
                              matches={flag.matches}
                            />
                          ) : (
                            value
                          )}
                        </span>
                        {isIEC && !isEmpty && (
                          <button
                            type="button"
                            className="quince-button"
                            title="Open in Quince"
                            aria-label={`Open IEC ${value} in Quince`}
                            onClick={() => handleOpenInQuince(value)}
                          >
                            <img src={quinceLogo} alt="" />
                          </button>
                        )}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            </section>
          ))}
      </div>
      <div className="details-actions">
        {onReload && (
          <button
            id="reload"
            type="button"
            className="reload-button"
            title="Drop the cached exam and load it again, retrying any slices that failed to download"
            onClick={onReload}
          >
            <span aria-hidden="true">
              <MaterialIcon icon="refresh" />
            </span>
            Reload image
          </button>
        )}
        <button
          id="download"
          type="button"
          title="Download File"
          onClick={() => handleDownload(details)}
        >
          <span aria-hidden="true">
            <MaterialIcon icon="download" />
          </span>
          Download
        </button>
      </div>
    </div>
  );
}
