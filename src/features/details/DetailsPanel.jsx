import React, { useEffect, useState, useContext } from "react";
import { useSelector } from "react-redux";
import quinceLogo from "@/assets/quince-small-logo.svg";
import MaterialIcon from "@/components/MaterialIcon";
import { DECISION, PhiValue, usePhiSnapshot } from "@/features/phi";

import { notify } from "@/lib/notify";
import { messages } from "@/lib/messages";
import "./DetailsPanel.css";

function downloadFile(details) {
  // Fetch the file from the path specified in details["path"]
  fetch(details["download_path"])
    .then((response) => {
      if (!response.ok) {
        throw new Error(`Download failed: ${response.status}`);
      }
      return response.blob(); // Convert the response to a blob
    })
    .then((blob) => {
      const element = document.createElement("a");
      const url = URL.createObjectURL(blob);
      element.href = url;
      element.target = "_blank";
      element.download = details["download_name"];
      document.body.appendChild(element); // Required for this to work in FireFox
      element.click();
      document.body.removeChild(element); // Clean up after download
      URL.revokeObjectURL(url); // Free up memory
    })
    .catch((error) => {
      console.error("Error downloading file:", error);
      notify.error(error, messages.errors.downloadFailed);
    });
}

function download(details) {
  // Fetch the file from the path specified in details["path"]
  let download_path = details["download_path"];
  const link = document.createElement("a");
  link.href = download_path;
  //link.target = "_blank";
  /*  link.download = details["download_name"];*/
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

// What the PHI check flagged on this row, unless the curator has ruled it out.
function rowFlag(findings, key) {
  const finding = findings.find(({ fieldKey }) => fieldKey === key);
  return finding && finding.decision !== DECISION.NOT_PHI ? finding : null;
}

export default function DetailsPanel({ details, onReload }) {
  const title = useSelector((state) => state.options.title);
  const { findings } = usePhiSnapshot();

  const ignoredKeys = ["download_path", "download_name"];

  const handleDownload = "File ID" in details ? downloadFile : download;

  function handleOpenInQuince(iec) {
    const url = `/viewer/iec/${iec}`;
    window.open(url, "_blank");
  }

  return (
    <div id="details-panel" className="side-panel">
      <h2 id="title">Details</h2>
      <div className="wrapper">
        {Object.entries(details)
          .filter(([key]) => !ignoredKeys.includes(key))
          .map(([key, value]) => {
            const isIEC = String(key).toLowerCase() === "iec";
            const flag = rowFlag(findings, key);
            return (
              <div
                key={key}
                className={`detail-item${flag ? ` has-phi is-${flag.severity}` : ""}`}
                title={
                  flag ? messages.phi.details.flagged(flag.detail) : undefined
                }
              >
                <p id="key">
                  {flag && <MaterialIcon icon="gpp_maybe" />}
                  {key}:
                </p>
                {isIEC ? (
                  <p id="value" className="detail-value-with-action">
                    <span className="detail-iec-value">{value}</span>
                    <button
                      type="button"
                      className="quince-button"
                      title="Open in Quince"
                      onClick={() => handleOpenInQuince(value)}
                    >
                      <img src={quinceLogo} alt="Quince Logo" />
                    </button>
                  </p>
                ) : (
                  <p id="value">
                    {flag ? (
                      <PhiValue value={String(value)} matches={flag.matches} />
                    ) : (
                      value
                    )}
                  </p>
                )}
              </div>
            );
          })}
      </div>
      {onReload && (
        <button
          id="reload"
          className="reload-button"
          title="Drop the cached exam and load it again, retrying any slices that failed to download"
          onClick={onReload}
        >
          Reload Image
        </button>
      )}
      <button
        id="download"
        title="Download File"
        onClick={() => handleDownload(details)}
      >
        Download
      </button>
    </div>
  );
}
