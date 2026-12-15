import React, { useEffect, useRef } from "react";

import PreviewBar from "./PreviewBar";

import "./DockedPreview.css";

/**
 * The chosen exam's preview as a part of the page: a column of its own at
 * the page's right. The images beside it move over to make room, so it
 * covers none of them. On a narrow screen it is a row of the page instead.
 *
 * @param {object} props
 * @param {string | number} props.examId the exam shown: choosing another
 *   brings the preview into view if the page was scrolled away from it
 * @param {boolean} props.wide whether it has the wider column
 * @param {() => void} props.onToggleWide
 * @param {() => void} props.onClose
 * @param {React.ReactNode} props.children the preview and the exam's facts
 */
export default function DockedPreview({
  examId,
  wide,
  onToggleWide,
  onClose,
  children,
}) {
  const columnRef = useRef(null);
  // Does nothing while the whole column is in view already.
  useEffect(() => {
    columnRef.current.scrollIntoView({ block: "nearest" });
  }, [examId]);

  return (
    <aside
      ref={columnRef}
      className={`explorer-dock${wide ? " is-wide" : ""}`}
      aria-label="Preview"
    >
      <PreviewBar wide={wide} onToggleWide={onToggleWide} onClose={onClose} />
      <div className="explorer-side explorer-preview-body">{children}</div>
    </aside>
  );
}
