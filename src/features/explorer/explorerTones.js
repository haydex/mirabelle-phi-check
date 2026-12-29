/**
 * The icon and colour each kind of thing has on the Explorer's pages, so a
 * workflow, a format or a list looks the same on a tab, a card and a heading.
 *
 * `tone` names one of the colours in Explorer.css (`.explorer-tone.is-…`),
 * the same ones the modalities use (components/ModalityChip.css).
 */

import { STEP_ICONS } from "@/lib/stepIcons";

/** The three ways of walking a review. */
export const WORKFLOW_LOOKS = Object.freeze({
  review: { icon: STEP_ICONS.review, tone: "blue" },
  mask: { icon: STEP_ICONS.mask, tone: "pink" },
  check: { icon: "verified", tone: "green" },
});

/** The two file formats. */
export const FORMAT_LOOKS = Object.freeze({
  dicom: { icon: "stacks", tone: "blue", label: "DICOM" },
  nifti: { icon: "neurology", tone: "violet", label: "NIfTI" },
});

/** The library's lists, and what a typed number finds. */
export const SOURCE_LOOKS = Object.freeze({
  all: { icon: "apps", tone: null },
  favorites: { icon: "star", tone: "amber" },
  recent: { icon: "history", tone: "violet" },
  open: { icon: "pending_actions", tone: "amber" },
  largest: { icon: "weight", tone: "pink" },
  examples: { icon: "auto_awesome", tone: "teal" },
  lookup: { icon: "tag", tone: "blue" },
});

/** A review (a list of exams) or one exam on its own. */
export const SCOPE_ICONS = Object.freeze({
  vr: "photo_library",
  exam: "image",
});

/** How far along an exam is. */
export const STATUS_LOOKS = Object.freeze({
  pending: { icon: "schedule", tone: "amber" },
  done: { icon: "check_circle", tone: "green" },
  skipped: { icon: "redo", tone: null },
});
