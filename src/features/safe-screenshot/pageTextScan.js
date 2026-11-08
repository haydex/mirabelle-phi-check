/**
 * Looks for PHI in what the page says, wherever it says it: text that matches the
 * PHI check's patterns, and this exam's own values, so a patient's ID is hidden in a
 * toast or a pane's label as well as in the details panel.
 *
 * Elements with a match get an attribute that safeScreenshotMasks.css hides. The
 * attribute is all that changes on them, so React isn't disturbed. Everything comes
 * off when the safe screenshot closes.
 */

import { useEffect, useLayoutEffect } from "react";

import { findPhiInText } from "@/features/phi";

const MASK_ATTRIBUTE = "data-safe-shot-mask";
const NOT_READ =
  ".material-symbols-rounded, .material-symbols-outlined, script, style, noscript";
// Rows whose values are this exam's own, and hidden: see DetailsPanel.
const HIDDEN_ROW_VALUES =
  "#details-panel .detail-item:not([data-shareable]) dd";
// Shorter than this, a value would match too much to mean anything.
const MIN_KNOWN_VALUE_LENGTH = 3;
const BLUR_VARIABLE = "--safe-shot-blur";
const MIN_BLUR_PX = 1.5;
// Enough to flatten text at this canvas's scale, leaving a picture of what's where.
const BLUR_SHARE_OF_SHORT_SIDE = 0.02;

function knownValuesOf(findings) {
  const values = findings.map(({ value }) => value);
  document.querySelectorAll(HIDDEN_ROW_VALUES).forEach((row) => {
    values.push(row.textContent);
  });
  return values
    .filter((value) => typeof value === "string")
    .map((value) => value.trim().toLowerCase())
    .filter((value) => value.length >= MIN_KNOWN_VALUE_LENGTH);
}

function holdsPhi(text, knownValues) {
  if (findPhiInText(text).length > 0) return true;
  const lowered = text.toLowerCase();
  return knownValues.some((value) => lowered.includes(value));
}

function maskTextNodes(root, knownValues) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const element = walker.currentNode.parentElement;
    const text = walker.currentNode.nodeValue.trim();
    if (text && !element.closest(NOT_READ) && holdsPhi(text, knownValues)) {
      element.setAttribute(MASK_ATTRIBUTE, "");
    }
  }
}

function fieldText(field) {
  return field.tagName === "SELECT"
    ? (field.selectedOptions[0]?.textContent ?? "")
    : field.value;
}

function maskFields(root, knownValues) {
  root.querySelectorAll("input, select, textarea").forEach((field) => {
    if (holdsPhi(fieldText(field), knownValues)) {
      field.setAttribute(MASK_ATTRIBUTE, "");
    }
  });
}

function setCanvasBlurs(root) {
  root.querySelectorAll("canvas").forEach((canvas) => {
    const { width, height } = canvas.getBoundingClientRect();
    const blur = Math.max(
      MIN_BLUR_PX,
      Math.min(width, height) * BLUR_SHARE_OF_SHORT_SIDE,
    );
    canvas.style.setProperty(BLUR_VARIABLE, `${blur}px`);
  });
}

function scanPage(root, findings) {
  const knownValues = knownValuesOf(findings);
  maskTextNodes(root, knownValues);
  maskFields(root, knownValues);
  setCanvasBlurs(root);
}

function clearScan(root) {
  root.querySelectorAll(`[${MASK_ATTRIBUTE}]`).forEach((element) => {
    element.removeAttribute(MASK_ATTRIBUTE);
  });
  root.querySelectorAll("canvas").forEach((canvas) => {
    canvas.style.removeProperty(BLUR_VARIABLE);
  });
}

/**
 * Keeps the page scanned while the safe screenshot is open. A value that's gone
 * from the page stays hidden until it closes, which errs the right way.
 *
 * @param {object[]} findings the PHI check's, for the values it found
 */
export function usePageTextScan(findings) {
  useLayoutEffect(() => {
    const root = document.getElementById("root");
    scanPage(root, findings);
  }, [findings]);

  useEffect(() => {
    const root = document.getElementById("root");
    const observer = new MutationObserver(() => scanPage(root, findings));
    observer.observe(root, {
      subtree: true,
      childList: true,
      characterData: true,
    });
    return () => observer.disconnect();
  }, [findings]);

  useEffect(() => () => clearScan(document.getElementById("root")), []);
}
