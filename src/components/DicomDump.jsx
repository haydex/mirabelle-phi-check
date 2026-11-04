import React, { useLayoutEffect, useMemo, useRef, useState } from "react";
import { getDicomDump } from "@/utilities";
import { markPhiInDump } from "@/features/phi";
import { messages } from "@/lib/messages";

import "./DicomDump.css";

const LOADING = "Loading...";

export default function DicomDump({ file_id }) {
  const [data, setData] = useState(LOADING);
  const [markCount, setMarkCount] = useState(null);
  const contentRef = useRef(null);
  // React writes the HTML again whenever this object changes, which would wipe
  // the marks added to it below.
  const html = useMemo(() => ({ __html: data }), [data]);

  useLayoutEffect(() => {
    async function fetchData() {
      const dump = await getDicomDump(file_id);
      setData(dump || "No data available");
    }
    fetchData();
  }, [file_id]);

  // Once the dump is on the page: mark what looks like PHI where it sits.
  useLayoutEffect(() => {
    if (data === LOADING) return;
    setMarkCount(markPhiInDump(contentRef.current));
  }, [data]);

  return (
    <div id="dicom-dump">
      <h2>DicomDump component</h2>
      <p>File: {file_id}</p>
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
