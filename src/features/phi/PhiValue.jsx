import React from "react";

// The value with its suspicious parts marked.
function valueParts(value, matches) {
  const parts = [];
  let at = 0;
  for (const { start, end } of matches) {
    if (start > at) parts.push({ text: value.slice(at, start), marked: false });
    parts.push({ text: value.slice(start, end), marked: true });
    at = end;
  }
  if (at < value.length) parts.push({ text: value.slice(at), marked: false });
  return parts;
}

/**
 * A value that may be PHI, with what looks suspicious marked.
 *
 * @param {object} props
 * @param {string} props.value
 * @param {{start: number, end: number}[]} [props.matches]
 */
export default function PhiValue({ value, matches = [] }) {
  return (
    <>
      {valueParts(value, matches).map(({ text, marked }, index) =>
        marked ? (
          <mark className="phi-value-mark" key={index}>
            {text}
          </mark>
        ) : (
          <span key={index}>{text}</span>
        ),
      )}
    </>
  );
}
