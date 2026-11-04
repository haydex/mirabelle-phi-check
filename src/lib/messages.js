/**
 * Central catalog of all user-facing copy in Mirabelle.
 *
 * Keeping every message in one place keeps tone, casing, and punctuation
 * consistent and makes copy easy to review or localize later. Prefer adding
 * a string here over hardcoding one at a call site.
 */

// 1184 -> "1,184"
const count = (n) => n.toLocaleString();

export const messages = {
  // Review status confirmations (DICOM / NIfTI).
  status: {
    set: (label) => `Status set to ${label}`,
    flaggedForMasking: "Flagged for masking",
  },

  // Masking workflow confirmations.
  mask: {
    accepted: "Mask accepted",
    rejected: "Mask rejected",
    skipped: "Mask skipped",
    notMaskable: "Marked as not maskable",
    expanded: "Selection expanded",
    submitted: "Submitted for masking",
  },

  // Masking workflow validation (user needs to do something first).
  maskValidation: {
    emptySelection: "Draw a selection before accepting.",
    notABox:
      "The selection must be a 3D box — draw across at least two planes, not a single slice.",
  },

  // List navigation (next / previous item).
  navigation: {
    noNext: (noun = "item") => `No next ${noun} available.`,
    noPrevious: (noun = "item") => `No previous ${noun} available.`,
  },

  // Filtering / list loading.
  filters: {
    noResults: "No results were found for the selected filters.",
    loadFailed: "Couldn't load the list. Please try again.",
  },

  // Loading indicators.
  loading: {
    segVolume: "Loading volume for segmentation…",
  },

  // Informational notices (non-error feedback about what happened).
  info: {
    segNoBaseImage: (iec) =>
      `No matching image series was found for segmentation IEC ${iec}; ` +
      `showing the segmentation on its own.`,
  },

  // Decimation skips slices, and PHI on a skipped slice is never shown.
  decimation: {
    slicesShown: (shown, total) =>
      `${count(shown)} of ${count(total)} slices shown`,
    slicesHidden: (hidden) =>
      `${count(hidden)} hidden. PHI on them won't be seen.`,
    noneHidden: "None hidden.",
    offTitle: "Decimate is off",
    offAllShown: (total) => `All ${count(total)} slices shown.`,
    offNoExam: "Every slice will be loaded.",
  },

  // The PHI check: automatic flags for the curator to look at. It never says an
  // exam is free of PHI, only that nothing was found in what it could scan.
  phi: {
    panelTitle: "PHI Check",
    groups: {
      image: "On the image",
      view3d: "In the 3D view",
      header: "In the header",
      name: "In names and details",
    },
    chip: {
      waiting: "PHI check",
      scanning: (percent) => `Scanning for PHI · ${percent}%`,
      toCheck: (n) => `${count(n)} PHI ${n === 1 ? "flag" : "flags"} to check`,
      allChecked: (n) => `${n === 1 ? "1 flag" : `All ${count(n)} flags`} checked`,
      confirmed: (n) => `${count(n)} PHI confirmed`,
      nothing: "No PHI signs found",
      failed: "PHI scan incomplete",
    },
    status: {
      scanning: (scanned, total) =>
        `Scanning slice ${count(scanned)} of ${count(total)}`,
      waiting: "Waiting for the images",
      checking3d: "Checking the 3D view",
      toCheck: (n) => `${count(n)} to check`,
      checked: "All checked",
      nothing: "No signs found",
      coverage: (scanned, total) =>
        total === 1
          ? "The slice was scanned."
          : `${count(scanned)} of ${count(total)} slices scanned.`,
      hidden: (n) =>
        `${count(n)} more ${n === 1 ? "slice is" : "slices are"} hidden by Decimate and can't be checked.`,
      failed: "The pixel scan stopped, so burned-in text may not be flagged.",
      failedSlices: (n) =>
        `${count(n)} ${n === 1 ? "slice" : "slices"} failed to load and can't be checked.`,
      caveat: "Automatic checks can miss PHI, so keep looking.",
    },
    actions: {
      notPhi: "Not PHI",
      phi: "PHI",
      undo: "Undo",
      ignoreEverywhere: "Ignore everywhere",
      ignoreEverywhereTitle:
        "Stop flagging this exact value on every exam, in this browser",
      marksOn: "Hide marks on the image",
      marksOff: "Show marks on the image",
    },
    decided: {
      notPhi: "Not PHI",
      phi: "PHI confirmed",
      ignored: "Ignored everywhere",
    },
    keys: { next: "next", notPhi: "not PHI", phi: "PHI", marks: "marks" },
    marks: {
      text: "Text?",
      textConfirmed: "PHI",
      face: "Face?",
    },
    view3d: {
      heading: "3D view",
      views: { front: "Front", side: "Side", top: "Top" },
      thisView: "This view",
      turnTo: { front: "Turn the 3D view to the front", side: "Turn the 3D view to the side", top: "Turn the 3D view to the top" },
      viewState: {
        pending: "Not checked yet.",
        clear: "No text seen from here.",
        flagged: "Text seen from here.",
      },
      textTitle: "Text in the 3D view",
      seenFrom: {
        front: "Seen from the front. On the slices it's only a thin line.",
        side: "Seen from the side. On the slices it's only a thin line.",
        top: "Seen from above, through the slices.",
      },
      screenTitle: "Text-like marks on screen",
      seenOnScreen: {
        front: "Seen in the 3D view, from the front.",
        back: "Seen in the 3D view, from the back.",
        left: "Seen in the 3D view, from the patient's left.",
        right: "Seen in the 3D view, from the patient's right.",
        top: "Seen in the 3D view, from above.",
        bottom: "Seen in the 3D view, from below.",
      },
      pane: {
        checking: "Checking this view",
        clear: "This view checked",
        flagged: "Text seen in this view",
      },
    },
    face: {
      title: "A face could be visible",
      detail: "This looks like a head scan. Check the 3D view from the front.",
      bodyPartOnly:
        "The header says this is a head scan. Check the 3D view from the front.",
    },
    hint: {
      toCheck: (n) => `${count(n)} PHI ${n === 1 ? "flag" : "flags"} open`,
      confirmed: (n) => `${count(n)} PHI confirmed`,
    },
    details: { flagged: (detail) => `Possible PHI. ${detail}` },
    dump: {
      summary: (n) =>
        `${count(n)} possible PHI ${n === 1 ? "mark" : "marks"} below`,
      none: "No PHI patterns found in this dump.",
    },
    thumbnail: { flagged: "Possible PHI on this slice" },
  },

  // Neutral viewport empty states (never styled as errors).
  viewport: {
    noImage: "No image to display",
    noMaskedImages: "No masked images to review for this exam yet.",
  },

  // Actions on the toasts themselves.
  toasts: {
    clearAllErrors: (n) => `Clear all ${count(n)} errors`,
  },

  // Errors. `generic` is the safe fallback when nothing more specific applies.
  errors: {
    generic: "Something went wrong. Please try again.",
    loadImage: "Couldn't load this image.",
    framesFailed:
      "Some images failed to download. Use “Reload Image” to retry.",
    saveStatus: "Couldn't save the status. Please try again.",
    submitMask: "Couldn't submit the mask. Please try again.",
    network: "Couldn't reach the server. Check your connection and try again.",
    downloadFailed: "Couldn't download the file. Please try again.",
    missingNiftiFile: "No downloadable NIfTI file was found for this record.",
    truncatedNifti:
      "This NIfTI file is corrupted. Only the part that could be read is shown; missing data appears black.",
    niftiTooLarge:
      "This NIfTI file is too large to display in the browser. Use Download to open it in a desktop viewer.",
    loginFailed: "Not logged in. Please login to Posda first.",
    multipleSegImages: (iec) =>
      `More than one segmentation image was found for IEC ${iec}.`,
    segLoadError: `This segmentation file could not be loaded. 
                   It may be corrupted or use an unsupported format.
                   The volume will display, but no SEG will be overlayed!`, 
  },
};

export default messages;
