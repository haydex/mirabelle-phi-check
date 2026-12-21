/**
 * What the Explorer lists, and where each thing opens.
 *
 * A place is `{ scope, format, workflow, id }`:
 *   - `scope`: "vr" for a visual review (a list of exams), "exam" for one
 *     exam on its own;
 *   - `format`: "dicom" or "nifti";
 *   - `workflow`: "review", "mask" or "check" (NIfTI has only "review");
 *   - `id`: the VR's number, or the exam's (an IEC or a NIfTI file).
 *
 * Only numbers from the address are kept in a place, never anything read
 * from an exam. Nothing here asks Posda for anything: what a review holds is
 * reviewDirectory.js's to ask.
 */

/**
 * Each way of walking a review. `page` is the viewer route's prefix (also
 * the key lib/lastExamInVr files the last exam under), `kind` the list's name
 * in lib/iecExplorerData, and `tab` its name on the review's tabs.
 */
const WALKS = Object.freeze({
  "dicom:review": {
    page: "review/dicom",
    kind: "dicom-review",
    tab: "Review",
    title: "DICOM review",
  },
  "dicom:mask": {
    page: "mask",
    kind: "mask",
    tab: "Mask",
    title: "Masking",
  },
  "dicom:check": {
    page: "mask/review",
    kind: "mask-review",
    tab: "Check masks",
    title: "Mask check",
  },
  "nifti:review": {
    page: "review/nifti",
    kind: "nifti",
    tab: "Review",
    title: "NIfTI review",
  },
});

export const WORKFLOWS_OF = Object.freeze({
  dicom: ["review", "mask", "check"],
  nifti: ["review"],
});

/** The word for one exam of this format: "IEC" or "File". */
export function examLabel(format) {
  return format === "nifti" ? "File" : "IEC";
}

/** Whether `workflow` is one this format has. */
export function hasWorkflow(format, workflow) {
  return WORKFLOWS_OF[format]?.includes(workflow) ?? false;
}

/** How a format's exams are walked in a workflow, or null. */
export function walkOf(format, workflow) {
  return WALKS[`${format}:${workflow}`] ?? null;
}

/**
 * The format and workflow whose exams a list of `kind` holds
 * (lib/iecExplorerData), or null.
 *
 * @returns {{ format: string, workflow: string } | null}
 */
export function walkOfKind(kind) {
  const key = Object.keys(WALKS).find((name) => WALKS[name].kind === kind);
  if (!key) return null;
  const [format, workflow] = key.split(":");
  return { format, workflow };
}

/** A positive whole number, as a place's id. Null for anything else. */
export function numberId(value) {
  const text = String(value ?? "").trim();
  return /^[1-9]\d{0,11}$/.test(text) ? text : null;
}

/**
 * The Explorer page of a review: its exams as a grid.
 *
 * @param {{ format: string, workflow?: string, id: string }} place
 * @returns {string}
 */
export function explorerPathOf({ format, workflow = "review", id }) {
  const base = `/explore/${format}/${id}`;
  return workflow === "review" ? base : `${base}/${workflow}`;
}

/**
 * The viewer page of a place. For a review, `examId` picks the exam; without
 * one the viewer resumes where the curator left off (lib/lastExamInVr).
 *
 * @returns {string | null}
 */
export function viewerPathOf(
  { scope, format, workflow, id, vr },
  examId = null,
) {
  const walk = walkOf(format, workflow);
  if (!walk) return null;
  // An exam seen inside a review (recentPlaces.js) opens there again.
  if (scope === "exam" && vr) {
    return viewerPathOf({ scope: "vr", format, workflow, id: vr }, id);
  }
  if (scope === "exam") {
    return `/${walk.page}/${format === "nifti" ? "file" : "iec"}/${id}`;
  }
  const review = `/${walk.page}/vr/${id}`;
  if (examId == null) return review;
  return format === "nifti"
    ? `${review}/${examId}`
    : `${review}/${examId}/All/All`;
}

/**
 * The same exam in another workflow. One seen inside a review stays in it,
 * except on the way from DICOM review to masking, which goes by the exam's own
 * address: its loader finds the review (lib/examInReview).
 *
 * @param {object} place an exam's place
 * @param {string} workflow "review", "mask" or "check"
 * @returns {object} a place
 */
export function examInWorkflow(place, workflow) {
  const { scope, format, id, vr } = place;
  const staysInReview =
    vr && (workflow === "review" || place.workflow !== "review");
  return { scope, format, workflow, id, ...(staysInReview && { vr }) };
}

// "mask/review" before "mask", which it starts with.
const WALKS_LONGEST_FIRST = Object.entries(WALKS).sort(
  ([, a], [, b]) => b.page.length - a.page.length,
);

function startsWithParts(parts, prefix) {
  return prefix.every((part, index) => parts[index] === part);
}

/**
 * The place a viewer address shows, with the exam on screen if it names
 * one: `{ scope, format, workflow, id, examId }`. Null for any other page.
 *
 * @param {string} pathname without the app's base ("/mira")
 */
export function placeOfViewerPath(pathname) {
  const parts = pathname.split("/").filter(Boolean);
  for (const [key, walk] of WALKS_LONGEST_FIRST) {
    const pageParts = walk.page.split("/");
    if (!startsWithParts(parts, pageParts)) continue;
    const [format, workflow] = key.split(":");
    const [unit, rawId, rawExam] = parts.slice(pageParts.length);
    const id = numberId(rawId);
    if (!id) return null;
    if (unit === "vr") {
      return {
        scope: "vr",
        format,
        workflow,
        id,
        examId: numberId(rawExam),
      };
    }
    if (unit === (format === "nifti" ? "file" : "iec")) {
      return { scope: "exam", format, workflow, id, examId: id };
    }
    return null;
  }
  return null;
}

/** What tells two places apart in a list: a review or exam, whatever its workflow. */
export function placeKey({ scope, format, id }) {
  return `${scope}:${format}:${id}`;
}
