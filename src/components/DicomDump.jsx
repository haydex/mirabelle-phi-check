import React, { useLayoutEffect, useMemo, useRef, useState } from "react";
import { getDicomDump } from "@/utilities";
import { markPhiInDump } from "@/features/phi";
import { messages } from "@/lib/messages";
import { notify } from "@/lib/notify";

import "./DicomDump.css";

const LOADING = "Loading...";
const NO_DATA = "No data available";

/**
 * @param {object} props
 * @param {number|string} props.file_id
 * @param {boolean} [props.embedded] inside something that names the file
 *   itself (the dump dialog), so the heading and file line are left out
 */
export default function DicomDump({ file_id, embedded = false }) {
  const [data, setData] = useState(LOADING);
  const [markCount, setMarkCount] = useState(null);
  const contentRef = useRef(null);
  // React writes the HTML again whenever this object changes, which would wipe
  // the marks added to it below.
  const html = useMemo(() => ({ __html: data }), [data]);

  useLayoutEffect(() => {
    // Stepping through files asks for several dumps in a row; only the last
    // one asked for may be shown.
    let superseded = false;
    setData(LOADING);
    setMarkCount(null);
    async function fetchData() {
      try {
        const dump = await getDicomDump(file_id);
        if (!superseded) setData(dump || NO_DATA);
      } catch (error) {
        if (superseded) return;
        notify.error(error, messages.errors.loadDump);
        setData(messages.errors.loadDump);
      }
    }
    fetchData();
    return () => {
      superseded = true;
    };
  }, [file_id]);

  // Once the dump is on the page: mark what looks like PHI where it sits. With no
  // dump there's nothing to say about PHI either way.
  useLayoutEffect(() => {
    const hasDump = ![LOADING, NO_DATA, messages.errors.loadDump].includes(
      data,
    );
    if (hasDump) setMarkCount(markPhiInDump(contentRef.current));
  }, [data]);

  return (
    <div id="dicom-dump">
      {!embedded && (
        <>
          <h2>{messages.dump.title}</h2>
          <p>{messages.dump.fileId(file_id)}</p>
        </>
      )}
      {markCount !== null && (
        <p className={`phi-dump-summary${markCount > 0 ? " has-marks" : ""}`}>
          {markCount > 0
            ? messages.phi.dump.summary(markCount)
            : messages.phi.dump.none}
        </p>
      )}
      <div ref={contentRef} dangerouslySetInnerHTML={html} />
    </div>
  );
}
