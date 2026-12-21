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

  // The Mirabelle Info card (a side panel): the Viewer setting, what loads
  // and draws the exam on this page, and whether Cornerstone is loaded.
  appVersion: {
    // The coloured tag after a pane's name (RendererTag).
    tagNative: "Native",
    tagCornerstone: (version) => `Cornerstone ${version}`,
    // The app's tooltip on hovering the tag.
    tagNativeHint:
      "Native renderer: Mirabelle's own engine draws this pane, no Cornerstone. Click to switch to Cornerstone, or change it in Settings > Viewing > Viewer.",
    nativeChipHint: "Click to switch to Cornerstone",
    cornerstoneChipHint: "Click to switch to the Native renderer",
    tagCornerstoneHint: (version) =>
      `Cornerstone ${version}: the earlier viewer draws this pane. Click to switch to the Native renderer, or change it in Settings > Viewing > Viewer.`,
    // The card's foldable title, like the other side panels' titles.
    panelTitle: "Mirabelle Info",
    // Shown on the card whichever viewer is chosen.
    mirabelleVersion: "Mirabelle version",
    cornerstoneVersion: "Cornerstone version",
    native: "Native renderer",
    cornerstone: "Cornerstone",
    viewerSetting: "Viewer setting",
    onThisPage: "On this page",
    view3d: "3D view",
    views2d: "2D views",
    loading: "Exam loading",
    cornerstoneNotLoaded: "Cornerstone not loaded",
    nothingUsesCornerstone: "Nothing on this page uses it.",
    cornerstoneLoaded: (version) => `Cornerstone v${version} loaded`,
    // Followed by the reasons (engine.neededFor below), one a line.
    neededBy: "Needed by",
    // After the curator picked the Native renderer: Cornerstone was shut down
    // and what it held was let go. A browser can't take code out of an open
    // page, so this says "shut down", not "not loaded".
    cornerstoneShutDown: "Cornerstone shut down",
    shutDownDetail:
      "Nothing on this page uses it. The exams it cached, its graphics memory and its workers are freed. Only its code stays until the page is reloaded.",
    // Counted on the page, not assumed: what Cornerstone holds of an exam
    // the Native renderer loaded.
    examImagesInCornerstone: ({ images, inCornerstone }) =>
      `It holds ${count(inCornerstone)} of this exam's ${count(images)} images.`,
  },

  // The Native renderer, Mirabelle's own engine (Settings > Viewing > Viewer).
  engine: {
    paneFailed:
      "The Native renderer couldn't start in this pane. Settings > Viewing > Viewer switches back to Cornerstone.",
    // In the 3D pane of a colour exam, which has no 3D view.
    no3dForColour:
      "No 3D view for a colour exam. The other panes show it in colour.",
    // Why Cornerstone was loaded on this page: listed on the version card
    // after "Needed by".
    neededFor: {
      chosenEngine: "the Viewer setting (Cornerstone)",
      askedForExam: "an exam you opened with Cornerstone",
      thumbnails: "exam thumbnails",
    },
    // An exam Mirabelle's own loader can't read. `reason` is one of the
    // loader's fixed phrases, never from the files. Cornerstone is offered
    // only where it may read the exam (engine/dicom/volumeLoader).
    cantRead: (reason) =>
      `The Native renderer can't read this exam: ${reason}. Cornerstone may be able to.`,
    cantShow: (reason) => `This exam can't be shown: ${reason}.`,
    openWithCornerstone: "Open with Cornerstone",
    // An exam listed as a volume whose images don't make one.
    shownAsStack: (reason) =>
      `This exam's images don't make one volume (${reason}), so they are shown one by one.`,
  },

  // The choice of viewports in the tools panel.
  viewportPanes: {
    label: "Viewports",
    button: (layout) => `Viewports · ${layout}`,
    count: (shown) => `${shown} views`,
    // An arrangement the curator made by dragging panes or the lines between.
    custom: "Custom",
    layouts: {
      all: { name: "All 4", detail: "Axial, Coronal, Sagittal, 3D" },
      "2d": { name: "2D only", detail: "Axial, Coronal, Sagittal" },
      axial3d: { name: "Axial + 3D", detail: "Side by side" },
      axial: { name: "Axial only", detail: "One large view" },
      "3d": { name: "3D only", detail: "One large 3D view" },
    },
    pickOwn: "Or pick them",
    remembered:
      "This exam keeps this layout. Exams you haven't opened yet start with it.",
    show: (name) => `Show the ${name} viewport`,
    hide: (name) => `Hide the ${name} viewport`,
    lastOne: "One viewport always stays on.",
    slicePlanes: "Slice planes in 3D",
    slicePlanesDetail: "Axial, coronal and sagittal outlines",
    slicePlanesNeed3d: "Turn the 3D viewport on to see them.",
    arrange:
      "Drag a viewport by its name to move it, or the line between two to resize them.",
    reset: "Reset to default",
    resetHint: "Put the viewports back where they are by default",
    move: (name) => `Move the ${name} viewport`,
    moveHint:
      "Drag onto another viewport: its middle to swap places, an edge to sit on that side",
    resize: "Resize the viewports on either side",
    resizeHint: "Drag to resize. Double-click to share the room evenly.",
  },

  // Masking workflow confirmations.
  mask: {
    accepted: "Mask accepted",
    rejected: "Mask rejected",
    skipped: "Mask skipped",
    notMaskable: "Marked as not maskable",
    expanded: "Selection expanded",
    submitted: "Submitted for masking",
    selectionRemoved: "Selection removed",
  },

  // Masking workflow validation (user needs to do something first).
  maskValidation: {
    emptySelection: "Draw a selection before accepting.",
    notABox:
      "The selection must be a 3D box — draw across at least two planes, not a single slice.",
  },

  // The Mask page's Single | Multi switch.
  maskMode: {
    label: "Mask mode",
    single: "Single",
    multi: "Multi",
    // The second word, which the bar drops first when it runs out of room.
    nameRest: " mask",
    singleTitle:
      "Single mask: everything you draw makes one selection. Choosing it turns Auto PHI masks off.",
    multiTitle:
      "Multi mask: every rectangle you draw is a box of its own, with a name and a colour.",
  },

  // Auto PHI masks, and the boxes of the Mask page's Multi mode.
  autoMask: {
    toggle: "Auto PHI masks",
    toggleOff:
      "Off: only the masks you draw. Turn on to get a mask box for everything the PHI check flags, in the Multi mode.",
    toggleOn:
      "On: each PHI flag on the image gets a mask box. Check them, remove mistakes, and draw any that are missing.",
    previewOff:
      "Off: PHI flags show as outlines. Turn on to see the mask box each one gets, as on the Mask page.",
    previewOn:
      "On: each PHI flag on the slices gets a mask box, as on the Mask page. Masks are saved only there.",
    labels: { text: "Text box", face: "Face box", added: "Added box" },
    summaryLabel: "Mask boxes",
    count: (n) => `${count(n)} mask ${n === 1 ? "box" : "boxes"}`,
    hint: "Not PHI on a flag removes its box. Draw on the image to add one. On a volume it starts as a line in the other panes: draw across the line to give the box depth. Point at a box to move or resize it.",
    hintDrawn:
      "Draw on the image to add a box. On a volume it starts as a line in the other panes: draw across the line to give the box depth. Point at a box to move or resize it.",
    previewHint:
      "Not PHI on a flag, or × on its box, removes the box. Boxes are drawn, moved and saved on the Mask page.",
    chooseBox: "Drag to move this box, or click to resize it",
    scanning: "Still scanning, so more boxes can appear.",
    scanStillRunning:
      "The PHI check is still scanning this exam, so more boxes can appear. Wait for it before accepting.",
    removed: (n) => `${count(n)} removed as not PHI`,
    oneBoxOnly: (n) =>
      `The server saves one mask per exam for now, and this exam has ${count(n)}. Remove boxes until one is left to accept.`,
    removeBox: "Remove this box",
    addedName: (number) => `Mask ${number}`,
    addedListLabel: "Boxes you added",
    addedCount: (n) => `${count(n)} added`,
    goToBox: "Go to this box",
    reorderBox: "Drag to move this box up or down the list",
    renameBox: "Name of this box. Click to rename it",
    hideBox: "Hide this box on the image",
    showBox: "Show this box on the image",
    removeAll: "Remove all",
    removeAllTitle: "Remove every box you added",
    addedDetail: (from, to) =>
      from === to ? `Slice ${from + 1}` : `Slices ${from + 1}–${to + 1}`,
  },

  // List navigation (next / previous item).
  navigation: {
    noNext: (noun = "item") => `No next ${noun} available.`,
    noPrevious: (noun = "item") => `No previous ${noun} available.`,
    // The numbers in the Navigation panel (components/NavigationNumber).
    // `noun` is "visual review", "exam" or "file".
    searchNumber: (noun) => `Find another ${noun}`,
    examHint: "Type an exam number, its place in the list, or a series.",
    reviewHint: "Type a visual review number.",
    nothingFound: (noun) =>
      `No ${noun} found for that. Type its full number to look it up.`,
    showAllMatches: "Show all in the explorer",
    notFound: (noun, id) => `Found no ${noun} ${id} to open on this page.`,
    lookupFailed: (noun, id) =>
      `Couldn't look up ${noun} ${id}. Please try again.`,
    openedAlone: (noun, id) =>
      `Opened ${noun} ${id} on its own, outside a visual review.`,
    shareLink: "Link to this page",
    openInProduction: "Open in production Mirabelle",
    copyLink: "Copy link",
    linkCopied: "Link copied",
    linkNotCopied: "Couldn't copy the link. Copy it from the address bar.",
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

  // The full DICOM dump of one file, opened from the Details panel.
  dump: {
    open: "DICOM dump",
    openTitle: "Show the full DICOM dump of this image's file",
    title: "DICOM dump",
    position: (n, total) => `File ${count(n)} of ${count(total)}`,
    fileId: (id) => `File ID ${id}`,
    previous: "Previous file",
    next: "Next file",
    close: "Close",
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

  // Like the PHI check, this never says a picture is free of PHI: only what was
  // hidden, and that automatic checks can miss things.
  safeScreenshot: {
    title: "Safe screenshot",
    buttonTitle: "Safe screenshot: hide PHI, then take a picture",
    modesLabel: "What to show",
    modes: {
      hidden: "Hide all",
      blurred: "Blur images",
      everything: "Everything",
    },
    notes: {
      hidden: "All patient details and images are hidden.",
      blurred:
        "Patient details are hidden and images are blurred. Very large text can stay readable, so check the picture.",
      everything:
        "IDs, paths and series names are hidden, and faces and text found on images are blacked out. Detection misses some, so check the picture.",
    },
    images: {
      waiting: "Images stay blurred until the PHI check finishes.",
      incomplete:
        "The PHI check didn't finish on this exam, so images stay blurred. Reload the image to try again.",
      noCheck: "This page has no PHI check, so images stay blurred.",
      declared:
        "This exam's header says it's a photograph or a document, or shows the patient, so images stay blurred.",
      faceNotPlaced:
        "This is a head exam and the PHI check couldn't place the face, so images stay blurred.",
      faceIn3d:
        "A 3D view can show a face. Where one was found it's blacked out: make sure it's covered, or exit and turn the face away first.",
    },
    hideBoxes: "Hide boxes",
    showBoxes: "Show boxes",
    boxesHiddenNote:
      "Boxes are hidden on your screen only. They come back for the screenshot.",
    boxColor: "Box color",
    hints: "Help and notes",
    matchTheme: "Match theme",
    moveBar: "Drag to move this bar",
    tools: {
      draw: "Draw boxes",
      edit: "Edit boxes",
    },
    toolHints: {
      draw: "Drag on the page to cover something. Click a box you drew to move it, resize it or press Delete.",
      edit: "Click any box, including automatic ones, to move it, resize it or press Delete. Whatever a box stops covering will be in the picture.",
    },
    deleteBox: "Delete box",
    undo: "Undo",
    redo: "Redo",
    take: "Take screenshot",
    exit: "Exit",
    noTabCapture:
      "This browser can't capture just this tab. Use your system's screenshot tool on the page while it looks like this, leaving out the address bar: it shows the exam's number.",
    declined:
      "The browser didn't get permission to capture this tab. Try again, or use your system's screenshot tool on the page while it looks like this, leaving out the address bar: it shows the exam's number.",
    wontSettle:
      "The page keeps redrawing. Stop any cine and wait for images to finish loading, then try again.",
    failed:
      "Couldn't take the screenshot. Try again, or use your system's screenshot tool on the page while it looks like this, leaving out the address bar: it shows the exam's number.",
    reviewTitle: "Check this picture before sharing it",
    reviewBody:
      "This is exactly what will be saved. Automatic checks miss PHI, so look through all of it, corners included.",
    reviewDraw:
      "Missed something? Drag on the picture to cover it. Click a box you drew to move it, resize it or press Delete.",
    reviewConfirm: "I've looked through this picture and I don't see any PHI",
    reviewBack: "Back",
    reviewCopy: "Copy",
    reviewSave: "Save PNG",
    copyFailed: "Couldn't copy the picture. You can save it instead.",
    saveFailed: "Couldn't save the picture. Try again, or copy it instead.",
    pictureFailed: "Couldn't open the picture. Go back and take it again.",
    saved: "Screenshot saved.",
    copied: "Screenshot copied.",
    copiedUnchecked:
      "Copied. Automatic checks miss PHI, so look at it before you share it.",
    quickCopy: "Copy screenshot (Cmd+C or Ctrl+C)",
    copyKeys: "Cmd+C or Ctrl+C",
    quickCopyFailed:
      "Couldn't copy it straight away. Look through it here, then use Copy or Save.",
    confirmBeforeCopy:
      "Tick the box below first, once you've looked through it.",
    clickToCapture:
      "The browser needs a click to start a capture. Use the copy or camera button.",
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
      reading: "PHI check · reading details",
      waiting: "PHI check · waiting for images",
      noImages: "PHI check · no images",
      scanning: (percent) => `Scanning for PHI · ${percent}%`,
      toCheck: (n) => `${count(n)} PHI ${n === 1 ? "flag" : "flags"} to check`,
      allChecked: (n) =>
        `${n === 1 ? "1 flag" : `All ${count(n)} flags`} checked`,
      confirmed: (n) => `${count(n)} PHI confirmed`,
      nothing: "No PHI signs found",
      failed: "PHI scan incomplete",
    },
    status: {
      scanning: (scanned, total) =>
        `Scanning slice ${count(scanned)} of ${count(total)}`,
      reading: "Reading the exam's details",
      waiting: "Waiting for the first images",
      noImages: "No images to check",
      checking3d: "Checking the 3D view",
      toCheck: (n) => `${count(n)} to check`,
      checked: "All checked",
      nothing: "No signs found",
      incomplete: "Part of this exam couldn't be scanned.",
      loadFailed: "Loading this exam failed, so the check couldn't finish.",
      coverage: (scanned, total) => {
        if (total !== 1) {
          return `${count(scanned)} of ${count(total)} slices scanned.`;
        }
        return scanned === 1
          ? "The slice was scanned."
          : "The slice couldn't be scanned.";
      },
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
      everydayLabelsOn:
        "Labelling markers and captions Non-PHI text on the image. Click to hide those labels",
      everydayLabelsOff:
        "Label markers and captions (side markers, view counts, rotation) Non-PHI text on the image",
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
      object: "Object?",
      everydayText: "Non-PHI text",
    },
    everydayText: {
      title: "Non-PHI text",
      detail:
        "Reads as a marker or caption, such as a side marker, PORTABLE or a view count",
    },
    view3d: {
      heading: "3D view",
      views: { front: "Front", side: "Side", top: "Top" },
      thisView: "This view",
      turnTo: {
        front: "Turn the 3D view to the front",
        side: "Turn the 3D view to the side",
        top: "Turn the 3D view to the top",
      },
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
      raisedFrom: {
        front:
          "Seen from the front, standing proud of the clothing or the skin: stitching or embossing.",
      },
      stitchedTitle: "Stitched lettering or a logo",
      stitchedFrom: {
        front:
          "Seen from the front: a patch of thin raised strokes that turn every way, as joined-up lettering or a stitched logo does. The check can't read it.",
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
    numbers: {
      idle: "Copy numbers",
      busy: "Reading…",
      copied: "Numbers copied",
      failed: "Couldn't copy",
      title:
        "Copies counts, sizes, densities and scores of what this pane shows, for tuning the check. No picture and no text. Dev server only.",
    },
    objects: {
      title: "Objects on the patient",
      detail: (n) =>
        `${count(n)} dense ${n === 1 ? "thing" : "things"} worn or lying on the patient, seen from the front: buttons, zips, snaps, jewelry or leads. Look at them and the clothing in the 3D view for a name, a label or an engraving.`,
    },
    face: {
      title: "A face could be visible",
      detail: "This looks like a head scan. Check the 3D view from the front.",
      bodyPartOnly:
        "The header says this is a head scan. Check the 3D view from the front.",
      niftiUnsure:
        "This file says nothing of the body part, and its top is the size of a head. Check the 3D view from the front.",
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
    thumbnail: {
      flagged: "Possible PHI on this slice",
      filter: (n) =>
        `Slices with possible PHI: ${count(n)}. Shows only those. Markers and captions don't count, and a slice that isn't listed isn't cleared.`,
      filterNone:
        "No slices with possible PHI found. Markers and captions don't count, and this doesn't clear the slices.",
      tools: "PHI check on the slices",
    },
  },

  // The tomosynthesis viewer.
  tomo: {
    overviewHint: "Click the picture to go to the slice that spot comes from.",
    pickLinkedSeries: "Choose a series to link in the tools panel.",
    linkedSeriesLoading: "Loading the linked series…",
    linkedSeriesFailed: "Couldn't load the linked series.",
    linkedSeriesEmpty: (iec) => `IEC ${iec} has no images to show.`,
    linkedSeriesIsThisExam: "That's the exam already on screen.",
    lookingForSeries: "Looking for other series…",
    chooseSeries: "Choose a series",
    noSeriesNearby: "None found nearby",
  },

  // Neutral viewport empty states (never styled as errors).
  viewport: {
    noFiles: "There are no files in this review.",
    noImage: "No image to display",
    noMaskedImages: "No masked images to review yet",
    noMaskedImagesDetail:
      "They appear here once this exam's mask has been processed.",
    goToMask: "Go to Mask",
    submittedMaskLabel: "Previously submitted mask",
    selectionLabel: "Mask",
    removeSelection: "Remove the mask",
    // Short, under a pane's name, while the pane has nothing to show
    // (ViewportGridPlaceholder). A problem reaching Posda names itself
    // instead (connection.cause).
    paneNote: {
      failed: "Images didn't load",
      unread: "Can't be shown in this viewer",
      listFailed: "The review's list didn't load",
      noFiles: "No files in this review",
      crash: "Not shown after an error",
    },
  },

  // Actions on the toasts themselves.
  toasts: {
    clearAllErrors: (n) => `Clear all ${count(n)} errors`,
    dismiss: "Dismiss",
    reload: "Reload page",
  },

  // The title bar's activity log button and its list (features/notifications).
  notifications: {
    title: "Activity log",
    buttonLabel: (unread) =>
      unread > 0 ? `Activity log, ${unread} new` : "Activity log",
    clearAll: "Clear log",
    exportReport: "Export",
    exportTip: "Save the log as a text file",
    report: {
      heading: "Mirabelle activity log",
      exported: "Exported",
      version: "Mirabelle",
      page: "Page",
      browser: "Browser",
      entries: "Entries",
      empty: "(nothing logged)",
    },
    remove: "Delete entry",
    empty: "Nothing logged yet. Saves, errors and other messages collect here.",
    kind: { success: "Done", info: "Info", error: "Error" },
  },

  // The title bar's server status button and its panel
  // (features/server-status).
  serverStatus: {
    title: "Server status",
    checkNow: "Check now",
    checking: "Checking…",
    notChecked: "Not checked yet",
    checkedAt: (time) =>
      `Checked at ${time}. Checks every minute while you work.`,
    buttonLabel: (posda, masker) =>
      `Server status. Posda: ${posda}. Masker: ${masker}.`,
    card: {
      server: "Server",
      you: "You",
      online: "Online",
      offline: "Offline",
      details: "Details",
      posdaPart: "server and database",
      reviewPart: (id) => `visual review ${id}`,
      checked: (when) => `Checked ${when}`,
      usualAnswer: (time) => `Usually answers in ${time}`,
      queue: "in line",
      part: (label, count) => `${label}: ${count}`,
    },
    checks: {
      label: (count) => `The last ${count} checks of Posda`,
      count: (count) => (count === 1 ? "1 check" : `Last ${count} checks`),
      now: "now",
      answered: (time) => `Answered in ${time}`,
      signedOut: "Signed out",
      error: (status) => `Error ${status}`,
      noAnswer: "No answer",
    },
    posda: {
      name: "Posda",
      unread: { state: "Not checked yet", note: "" },
      working: {
        state: "Working",
        note: "The server and its database are answering.",
      },
      sluggish: {
        state: "Slow",
        note: "Posda is answering, but slowly. Exams and saves may take longer.",
      },
      slow: {
        state: "Slow",
        note: "A request has waited over 10 seconds for an answer.",
      },
      errors: {
        state: "Errors",
        note: "Posda answers with an error. Tell a Posda admin if it lasts.",
      },
      serverDown: {
        state: "Not answering",
        note: "Posda is down or restarting. Tell a Posda admin if it lasts.",
      },
      unreachable: {
        state: "Can't reach it",
        note: "Check your VPN first. Posda itself may be fine.",
      },
      offline: {
        state: "You're offline",
        note: "This computer has no internet connection. Posda itself may be fine.",
      },
      signedOut: {
        state: "Signed out",
        note: "Posda is answering. Sign in again to carry on.",
      },
    },
    masker: {
      name: "Masker",
      noReview: {
        state: "Unknown",
        note: "Open a visual review to see how its masks are coming along.",
      },
      unread: { state: "Not checked yet", note: "" },
      unreadable: {
        state: "Unknown",
        note: "Couldn't read this review's masks from Posda.",
      },
      idle: {
        state: "Nothing to mask",
        note: "No exam is waiting here, so this review can't show whether the Masker is running.",
      },
      working: {
        state: "Masking",
        note: "The Masker is working on this review.",
      },
      waiting: {
        state: "Exams waiting",
        note: "Submitted masks are waiting for their turn. The Masker also serves other reviews.",
      },
      stalled: {
        state: "May be stuck",
        note: (unchanged) =>
          `No exam here has moved for ${unchanged}. The Masker may have stopped, or be busy with other reviews. Tell a Posda admin if it lasts.`,
      },
      failing: {
        state: "Masks failing",
        note: "Exams failed while you were working. Filter by the errored status to see them.",
      },
      review: "Visual review",
      counts: {
        waiting: "Waiting",
        inProcess: "Being masked",
        failed: "Failed",
      },
      longestWait: (age) => `Longest known wait: ${age}`,
      basis:
        "Judged from this review's exams: the Masker doesn't report its own state.",
    },
    log: {
      stalled: "The Masker may be stuck",
      failing: "The Masker failed on an exam",
    },
  },

  // The sign-in screen (SignInDialog): Posda's own username and password,
  // asked for inside Mirabelle.
  signIn: {
    title: "Sign in",
    subtitle: "Use your Posda username and password.",
    username: "Username",
    password: "Password",
    showPassword: "Show password",
    hidePassword: "Hide password",
    submit: "Sign in",
    submitting: "Signing in…",
    close: "Not now",
    missing: "Enter your username and password.",
    wrong: "That username or password isn't right.",
    failed: "Couldn't sign in. Try again in a moment.",
    // Why Posda couldn't even be asked.
    problems: {
      unreachable:
        "Couldn't reach Posda. If you're off campus, connect to the UAMS VPN, then try again.",
      offline: "You're offline. Reconnect to the internet, then try again.",
      serverDown: "Posda isn't responding. Wait a minute, then try again.",
    },
    help: "No account, or forgot your password? Ask a Posda admin.",
    posdaPage: "Use Posda's sign-in page instead",
    devServer:
      "On this dev server every request keeps using MIRA_API_TOKEN from your .env file, so signing in here changes nothing.",
    // Toasts once signed in with an exam already on screen.
    doneRedoChange: "Signed in. Make your last change again.",
    doneMayReload: "Signed in. Reload the page if something is missing.",
  },

  // The title bar's account pill and the panel under it (AccountMenu).
  account: {
    unknown: "Curator",
    unknownLabel: "Curator workspace",
    signIn: "Sign in",
    title: "Account",
    signedInAs: "Signed in to Posda as",
    signOut: "Sign out",
    signOutNote:
      "Signing out closes the exam on screen and goes back to the home page.",
    devServer:
      "This dev server is signed in by MIRA_API_TOKEN from your .env file, so you'll still be signed in afterwards.",
  },

  // Problems reaching Posda, in the banner under the header
  // (ConnectionNotice). Each says what's wrong and what to do about it.
  connection: {
    signIn: "Sign in",
    reload: "Reload page",
    hide: "Hide this message",
    signedOut: {
      title: "You're not signed in to Posda",
      body: "Mirabelle loads and saves exams with your Posda sign-in. Sign in again to carry on.",
      bodyAfterChange:
        "Your last change wasn't saved. Sign in, then make the change again.",
      forbidden:
        "Already signed in? Your account may not have access to this review. Ask a Posda admin.",
      devServer:
        "This dev server signs in with MIRA_API_TOKEN from your .env file. If Posda turned it down, update the token and restart make serve.",
    },
    unreachable: {
      title: "Can't reach Posda",
      body: "Mirabelle couldn't connect to the Posda server. If you're off campus, connect to the UAMS VPN, then reload this page.",
      bodyAfterChange:
        "Your last change wasn't saved. If you're off campus, connect to the UAMS VPN, then make the change again.",
    },
    offline: {
      title: "You're offline",
      body: "Reconnect to the internet. This message goes away once you're back online; then reload anything that didn't load.",
    },
    serverDown: {
      title: "Posda isn't responding",
      body: "The Posda server didn't answer. This is usually brief: wait a minute, then reload this page. If it keeps happening, let the Posda team know.",
      bodyAfterChange:
        "Your last change wasn't saved. Wait a minute, then make the change again. If it keeps happening, let the Posda team know.",
    },
    slow: {
      title: "Still waiting for Posda…",
      body: "Large reviews can take a while to load. If you're off campus, check that you're connected to the UAMS VPN.",
    },
    // On the page of a problem that can clear without the curator: Posda out
    // of reach or not answering (ConnectionPage asks it again by itself).
    recheck:
      "Mirabelle keeps checking and opens the page as soon as Posda answers.",
    // The same problems when nothing has loaded, so they take the whole page
    // (ConnectionPage) rather than the banner.
    page: {
      signedOut: {
        title: "Sign in to see this page",
        message:
          "Mirabelle loads and saves exams with your Posda sign-in, and you're not signed in.",
      },
      unreachable: {
        title: "Can't reach Posda",
        message:
          "Mirabelle couldn't connect to the Posda server, so there's nothing to show here yet.",
        steps: [
          "If you're off campus, connect to the UAMS VPN.",
          "Check that your internet connection is working.",
          "Reload this page.",
        ],
      },
      offline: {
        title: "You're offline",
        message:
          "Reconnect to the internet. This page loads by itself once you're back online.",
      },
      serverDown: {
        title: "Posda isn't responding",
        message:
          "The Posda server didn't answer, so there's nothing to show here yet. This is usually brief.",
        steps: [
          "Wait a minute, then reload this page.",
          "If it keeps happening, let the Posda team know.",
        ],
      },
    },
    // Under the toast of a save that failed because of the problem.
    cause: {
      signedOut: "Not signed in to Posda",
      unreachable: "Couldn't reach Posda",
      offline: "No network connection",
      serverDown: "Posda isn't responding",
    },
  },

  // Whole-page states, when a page can't be shown at all (ErrorState).
  pages: {
    home: "Go to home",
    reload: "Reload page",
    notFound: {
      title: "Page not found",
      message:
        "There's no page at this address. Check the link, or start again from the home page.",
    },
    crash: {
      title: "Something went wrong on this page",
      message:
        "Mirabelle ran into an unexpected problem. Reloading usually fixes it. Anything you saved before this is safe in Posda.",
    },
    // One side card failed; the rest of the page still works.
    panelCrash: {
      message: "This card couldn't be shown.",
      retry: "Try again",
    },
    viewerFailed: {
      title: "The image viewer couldn't start",
      message: "Mirabelle couldn't set up its image viewer in this browser.",
      steps: [
        "Reload this page.",
        "Use an up-to-date Chrome or Edge.",
        "In the browser's settings, turn on “Use graphics acceleration when available”, then restart the browser.",
      ],
    },
  },

  // Errors. `generic` is the safe fallback when nothing more specific applies.
  errors: {
    generic: "Something went wrong. Please try again.",
    // Something failed in the background, not an action the curator took, so
    // there is nothing for them to "try again".
    unexpected: "Mirabelle ran into an unexpected problem.",
    unexpectedHint:
      "Anything you saved before this is safe. If something looks wrong, reload the page.",
    loadImage: "Couldn't load this image.",
    loadDump:
      "Couldn't load this file's dump, so it hasn't been checked for PHI.",
    framesFailed:
      "Some images failed to download. Use “Reload Image” to retry.",
    saveStatus: "Couldn't save the status. Please try again.",
    imagesNotSeen:
      "This exam's images didn't load, so it can't be approved. Reload it first.",
    submitMask: "Couldn't submit the mask. Please try again.",
    network: "Couldn't reach the server. Check your connection and try again.",
    downloadFailed: "Couldn't download the file. Please try again.",
    missingNiftiFile: "No downloadable NIfTI file was found for this record.",
    truncatedNifti:
      "This NIfTI file is corrupted. Only the part that could be read is shown; missing data appears black.",
    niftiTooLarge:
      "This NIfTI file is too large to display in the browser. Use Download to open it in a desktop viewer.",
    multipleSegImages: (iec) =>
      `More than one segmentation image was found for IEC ${iec}.`,
    segLoadError: `This segmentation file could not be loaded. 
                   It may be corrupted or use an unsupported format.
                   The volume will display, but no SEG will be overlayed!`,
  },
};

export default messages;
