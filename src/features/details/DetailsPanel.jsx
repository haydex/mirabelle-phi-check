import React, { useEffect, useMemo, useState } from "react";
import quinceLogo from "@/assets/quince-small-logo.svg";
import MaterialIcon from "@/components/MaterialIcon";
import { getReviewCreated } from "@/features/explorer/reviewDirectory";
import { DECISION, PhiValue, usePhiSnapshot } from "@/features/phi";
import { useSearchSource } from "@/features/search";

import { describeError } from "@/lib/describeError";
import { notify } from "@/lib/notify";
import { messages } from "@/lib/messages";
import { formatDayAndTime, parsePosdaTime } from "@/lib/whoWhen";
import DicomDumpButton from "./DicomDumpButton";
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

// Download plumbing, not exam details.
const IGNORED_KEYS = ["download_path", "download_name"];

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

/** Who scheduled the review and when, once Posda says; null until then. */
function useReviewCreated(vr) {
  const [created, setCreated] = useState(null);
  useEffect(() => {
    if (!vr) return undefined;
    let current = true;
    setCreated(null);
    getReviewCreated(vr).then(
      (found) => {
        if (current) setCreated(found);
      },
      (error) => console.warn("[DetailsPanel] review's creator:", error),
    );
    return () => {
      current = false;
    };
  }, [vr]);
  return created;
}

function whoAndWhen(who, when) {
  const day = formatDayAndTime(parsePosdaTime(when));
  return [who, day].filter(Boolean).join(" · ") || null;
}

/**
 * Who last rated the exam and who scheduled its review, with when. Kept apart
 * from the exam's own rows: the PHI check doesn't read staff names, and a safe
 * screenshot hides these like any row not on its list.
 *
 * @param {{ reviewedBy?: string, reviewedAt?: string, vr?: string }} props
 */
function WhoWhenSection({ reviewedBy, reviewedAt, vr }) {
  const created = useReviewCreated(vr);
  const rows = [
    ["Last reviewed", whoAndWhen(reviewedBy, reviewedAt)],
    ["VR created", created && whoAndWhen(created.who, created.when)],
  ].filter(([, value]) => value);
  if (rows.length === 0) return null;
  return (
    <section className="details-section">
      <h3>Who and when</h3>
      <dl>
        {rows.map(([key, value]) => (
          <div key={key} className="detail-item" data-detail-key={key}>
            <dt>{key}</dt>
            <dd>
              <span>{value}</span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

// The last details a card showed. Kept above the card, because going from
// Mask to Review (or another exam page) makes a new card.
let lastShown = null;

/**
 * The exam's details. `details` is null while they are on their way: the card
 * then keeps the last exam's rows, with every value hidden, so moving between
 * exams or pages changes what it says and not its size or place. Nothing of
 * the last exam can be read, searched or clicked meanwhile.
 */
export default function DetailsPanel({ details, onReload, whoWhen }) {
  useEffect(() => {
    if (details) lastShown = { details, whoWhen };
  });
  const isPending = !details;
  const shown = isPending ? lastShown : { details, whoWhen };

  return (
    <div
      id="details-panel"
      className={`side-panel${isPending ? " is-pending" : ""}`}
      data-curator-target="details"
      aria-busy={isPending}
    >
      <h2 id="title">
        <MaterialIcon icon="info" />
        <span>Details</span>
      </h2>
      {shown ? (
        <DetailsContents {...shown} isPending={isPending} onReload={onReload} />
      ) : (
        <div className="wrapper" />
      )}
    </div>
  );
}

function DetailsContents({ details, whoWhen, isPending, onReload }) {
  const phiSnapshot = usePhiSnapshot();
  const handleDownload = "File ID" in details ? downloadFile : download;
  const entries = useMemo(
    () =>
      Object.entries(details).filter(([key]) => !IGNORED_KEYS.includes(key)),
    [details],
  );
  // The title-bar search finds a row by its words and points at it here.
  useSearchSource("details", isPending ? null : entries);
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
    <>
      <div className="wrapper" inert={isPending}>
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
                  // The check is on the next exam by now, not on these rows.
                  const flag = isPending ? null : rowFlag(phiSnapshot, key);
                  return (
                    <div
                      key={key}
                      className={`detail-item${isCompact ? " detail-item--compact" : ""}${flag ? ` has-phi is-${flag.severity}` : ""}`}
                      data-shareable={SHAREABLE_ROWS.has(key) || undefined}
                      data-detail-key={key}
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
        {whoWhen && <WhoWhenSection {...whoWhen} />}
      </div>
      <div className="details-actions" inert={isPending}>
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
        <DicomDumpButton iec={details.IEC} />
      </div>
    </>
  );
}
