/**
 * Marks what looks like PHI in the DICOM dump, where it sits in the text.
 *
 * The dump is whatever HTML the server sends, so this works on its text nodes and
 * assumes no layout. Anything that looks like PHI is marked, along with the tag
 * codes of identifier tags such as (0010,0010).
 */

import { isIdentifierTag } from "./dicomHeaderRules";
import { findPhiInText } from "./textPatterns";

const TAG_CODE = /\(?\b([0-9a-fA-F]{4})[, ]([0-9a-fA-F]{4})\b\)?/g;

function identifierTagRanges(text) {
  const ranges = [];
  for (const match of text.matchAll(TAG_CODE)) {
    if (isIdentifierTag(match[1], match[2])) {
      ranges.push({ start: match.index, end: match.index + match[0].length });
    }
  }
  return ranges;
}

function overlaps(a, b) {
  return a.start < b.end && b.start < a.end;
}

function rangesToMark(text) {
  const tags = identifierTagRanges(text);
  const phi = findPhiInText(text).filter(
    (range) => !tags.some((tag) => overlaps(range, tag)),
  );
  return [...tags, ...phi].sort((a, b) => a.start - b.start);
}

function textNodesIn(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  return nodes;
}

function markTextNode(node, ranges) {
  const text = node.nodeValue;
  const fragment = document.createDocumentFragment();
  let at = 0;
  for (const { start, end } of ranges) {
    if (start > at) {
      fragment.appendChild(document.createTextNode(text.slice(at, start)));
    }
    const mark = document.createElement("mark");
    mark.className = "phi-value-mark";
    mark.textContent = text.slice(start, end);
    fragment.appendChild(mark);
    at = end;
  }
  if (at < text.length) {
    fragment.appendChild(document.createTextNode(text.slice(at)));
  }
  node.replaceWith(fragment);
}

/**
 * Mark possible PHI inside `root`.
 *
 * @param {HTMLElement} root
 * @returns {number} how many marks were added
 */
export function markPhiInDump(root) {
  let marks = 0;
  for (const node of textNodesIn(root)) {
    const ranges = rangesToMark(node.nodeValue);
    if (ranges.length > 0) {
      markTextNode(node, ranges);
      marks += ranges.length;
    }
  }
  return marks;
}
