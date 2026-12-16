/**
 * Authored application help only. This module has no access to exams, the page,
 * storage, or the network. The local input gateway calls the classifier; the
 * assistant receives only its allowlisted topic ID, never the question text.
 */
const topics = [
  {
    id: "overview",
    label: "What can Mirabelle do?",
    keywords: [
      "mirabelle",
      "getting started",
      "get started",
      "what can you do",
    ],
    answer:
      "Mirabelle is a browser workspace for reviewing DICOM and NIfTI images and masking identifying regions. Create a mask, review a submitted mask, or visually review images. This local assistant explains the controls and marks where to click; you make every image and review decision.",
    steps: [
      {
        target: "home",
        label: "Find a workflow",
        explanation:
          "Click the Mirabelle logo to return home. The four workflow cards explain the available tasks; their links open example workflows.",
      },
    ],
    related: ["masking", "mask-review", "dicom", "nifti", "privacy"],
  },
  {
    id: "privacy",
    label: "How is assistant privacy protected?",
    keywords: [
      "privacy",
      "private",
      "safe assistant",
      "ai agent",
      "artificial intelligence",
      "language model",
      "cloud",
      "send data",
      "patient name",
      "patient information",
      "medical record",
      "mrn",
      "upload",
    ],
    answer:
      "This assistant uses local, authored Mirabelle help rather than a cloud language model. A local gateway turns a question into an approved help topic and discards the question. The help engine receives only that topic ID. It cannot read images, DICOM headers, exam details, identifiers, or screenshots. Do not enter patient information; use general questions about Mirabelle controls. The assistant cannot decide whether an exam is de-identified.",
    steps: [],
    related: ["phi-check", "safe-screenshot", "overview"],
  },
  {
    id: "home",
    label: "Go to the home page",
    keywords: ["home", "homepage", "start page", "workflow cards", "main menu"],
    answer:
      "The Mirabelle logo in the header takes you home. Its cards follow an exam through curation: Review DICOM or Review NIfTI, then Mask PHI, then Check masks. The links in each card are examples; use your assigned worklist link for your own curation task.",
    steps: [
      {
        target: "home",
        label: "Open home",
        explanation: "Click the Mirabelle logo in the header to open home.",
      },
    ],
    related: ["masking", "mask-review", "dicom", "nifti"],
  },
  {
    id: "masking",
    label: "Create a mask",
    keywords: [
      "create mask",
      "create a mask",
      "masking",
      "masker",
      "draw",
      "selection",
      "blackout",
      "mask",
    ],
    answer:
      "In the masking workflow, choose the masking function and shape available for the current image, then choose Select. Draw the region in a 2D image pane and inspect its extent through the slices. Clear Selection removes the current selection, and so does the × on the green box's corner, or Backspace or Delete. Undo brings it back. Accept Selection submits it, so check the region before clicking. Available functions differ between stacks and volumes.",
    steps: [
      {
        target: "tools",
        label: "Choose the masking controls",
        explanation:
          "In Tools, inspect the Function and Shape controls. Choose the available function and shape for the region you intend to mask.",
      },
      {
        target: "selection",
        label: "Choose Select",
        explanation:
          "Click Select, then drag in a 2D pane to draw the region. Select becomes available after the image is ready.",
      },
      {
        target: "accept-selection",
        label: "Review before submitting",
        explanation:
          "Inspect the selection across the slices. Click Accept Selection only when you are ready to submit the mask.",
      },
    ],
    related: ["mask-visibility", "slices", "phi-check", "mask-review"],
  },
  {
    id: "mask-review",
    label: "Review a submitted mask",
    keywords: [
      "review mask",
      "review a mask",
      "mask review",
      "masker review",
      "accept mask",
      "reject mask",
      "submitted mask",
      "non maskable",
      "skip mask",
    ],
    answer:
      "Mask Review displays the masked images. Inspect all relevant slices and PHI Check findings, and compare the submitted region when its overlay is available. Choose Accept Mask, Reject Mask, Skip Mask, or Non-Maskable according to your curation protocol. These controls save a decision and may advance to the next exam; the assistant only points them out.",
    steps: [
      {
        target: "mask-visibility",
        label: "Inspect the previous mask",
        explanation:
          "Use Previous opacity and its eye button in Tools to show or hide the previous mask, the amber box of what was submitted. A value of none means the exam has no previous mask.",
      },
      {
        target: "phi-check",
        label: "Check remaining flags",
        explanation:
          "Inspect the PHI Check panel and any unscanned-image warnings. A flag here may identify information that remains in the masked images.",
      },
      {
        target: "review-actions",
        label: "Choose the review decision",
        explanation:
          "Use the review actions below the image after inspecting it. You must choose the decision yourself.",
      },
    ],
    related: ["phi-check", "mask-visibility", "navigation"],
  },
  {
    id: "dicom",
    label: "Review DICOM images",
    keywords: [
      "dicom",
      "visual review",
      "good",
      "bad",
      "scout",
      "blank",
      "flag for masking",
      "review actions",
    ],
    answer:
      "DICOM visual review supports image stacks and volumes, with available tools determined by the series. Inspect slices, relevant views, details, and PHI Check findings. The review bar offers Good, Bad, Blank, Scout, Other, and, where available, Flag for Masking. Choose the result according to your curation protocol; saving a decision can advance the worklist.",
    steps: [
      {
        target: "tools",
        label: "Adjust the image",
        explanation:
          "Use Tools to choose Window, Zoom, Pan, or an available view mode for your inspection.",
      },
      {
        target: "phi-check",
        label: "Inspect PHI flags",
        explanation:
          "Open PHI Check and inspect the findings and coverage warnings before making your review decision.",
      },
      {
        target: "review-actions",
        label: "Find the review actions",
        explanation:
          "The action bar below the image saves the review result you choose. The assistant does not click these buttons for you.",
      },
    ],
    related: ["slices", "views", "details", "tomo"],
  },
  {
    id: "nifti",
    label: "Review NIfTI images",
    keywords: ["nifti", "nii", "nifti review"],
    answer:
      "NIfTI review opens an image file or a volume-rendering worklist. Use the orthogonal image panes and available 3D or projection views to inspect the volume. Mirabelle streams large NIfTI files and keeps their first volume. Check load and PHI coverage warnings: a partially loaded or truncated file has not been fully inspected.",
    steps: [
      {
        target: "views",
        label: "Choose an available view",
        explanation:
          "Use View mode in Tools to choose Volume, MIP, or MinIP where available. Inspect the 2D panes as well as the rendering.",
      },
      {
        target: "phi-check",
        label: "Inspect PHI coverage",
        explanation:
          "Check the PHI Check findings and coverage warnings, then inspect the images yourself.",
      },
      {
        target: "review-actions",
        label: "Find review decisions",
        explanation:
          "Choose the appropriate available review action only after your inspection.",
      },
    ],
    related: ["views", "decimation", "phi-check", "navigation"],
  },
  {
    id: "navigation",
    label: "Move through the worklist",
    keywords: [
      "navigation",
      "navigate",
      "next",
      "previous",
      "worklist",
      "another exam",
      "back",
      "forward",
    ],
    answer:
      "In a worklist, Previous and Next are in the Navigation panel. A dimmed control indicates that there is no exam in that direction. These controls move between exams; use the slice scrollbar or thumbnails to move within one exam. If Navigation is absent, the page may be a single-exam link. Return to your assigned worklist link to review a queue.",
    steps: [
      {
        target: "navigation",
        label: "Find Previous and Next",
        explanation:
          "Click Previous or Next in Navigation to change the exam. Inspect and save any intended mask or review result before leaving.",
      },
    ],
    related: ["filters", "slices", "home"],
  },
  {
    id: "filters",
    label: "Filter the worklist",
    keywords: [
      "filters",
      "filter",
      "search",
      "find exam",
      "status",
      "dicom type",
    ],
    answer:
      "Worklist routes can show filters for the statuses and image types supported by that workflow. Choose the available values in the title bar's filters (or open its Filters button when the window is narrow); each choice applies at once. If nothing matches, broaden the choices. Filters may not be present on a single-exam route. Enter any worklist identifiers directly in Mirabelle controls, outside the assistant.",
    steps: [
      {
        target: "filters",
        label: "Find the filters",
        explanation:
          "The filters sit in the title bar, after the page name. Pick a value and it applies at once; typed fields apply on Enter. On a narrow window, open the Filters button first.",
      },
    ],
    related: ["navigation", "home"],
  },
  {
    id: "phi-check",
    label: "Use PHI Check",
    keywords: [
      "phi",
      "phi check",
      "identifying information",
      "de identify",
      "deidentification",
      "burned in",
      "face",
      "flags",
      "flagged text",
    ],
    answer:
      "PHI Check flags possible identifying text, header values, and face regions for curator inspection. Select a flag to move the image to its location. Mark it PHI or Not PHI after looking at it. J and K move between open flags; P marks PHI, X marks Not PHI, and M toggles the marks. A clear check does not prove an exam is de-identified: inspect the images and any coverage warnings. The assistant cannot see these findings.",
    steps: [
      {
        target: "phi-check",
        label: "Open PHI Check",
        explanation:
          "Find PHI Check in the Details side panel, or use the PHI status chip in the header to go to an open flag. Inspect each selected region yourself.",
      },
    ],
    related: ["masking", "mask-review", "privacy", "safe-screenshot"],
  },
  {
    id: "tools",
    label: "Find the image tools",
    keywords: [
      "tools",
      "tool",
      "sidebar",
      "side panel",
      "left panel",
      "controls",
      "mouse",
      "touch",
    ],
    answer:
      "Tools are in the left side panel. Interaction controls choose the view mode and the tools assigned to the left and right mouse buttons. Display and Mask sections appear where supported. On small screens, tap Tools in the workspace toolbar to open the panel. With touch, one finger uses the selected left-button tool; use two fingers to move and pinch to zoom where available.",
    steps: [
      {
        target: "tools",
        label: "Open Tools",
        explanation:
          "Find the Tools side panel. If it is folded to icons, point at its icon on the rail, or use the side-panel buttons in the header to bring the panels back; on a small screen, tap Tools above the workspace.",
      },
    ],
    related: ["window", "zoom", "pan", "views", "reset"],
  },
  {
    id: "window",
    label: "Adjust brightness and contrast",
    keywords: [
      "window",
      "window level",
      "brightness",
      "contrast",
      "too dark",
      "too bright",
      "exposure",
    ],
    answer:
      "Choose Window under the left mouse button controls in Tools, then drag in an image pane to adjust window and level. This changes the display so you can inspect different intensities. It does not remove PHI or change the review decision. On touch screens, drag with one finger after selecting Window.",
    steps: [
      {
        target: "window",
        label: "Choose Window",
        explanation:
          "Click Window in Tools, then drag in the image pane to change its window and level.",
      },
    ],
    related: ["zoom", "pan", "reset", "views"],
  },
  {
    id: "zoom",
    label: "Zoom into an image",
    keywords: ["zoom", "magnify", "enlarge", "closer"],
    answer:
      "Choose Zoom under the right mouse button controls in Tools, then drag with the right mouse button in the image pane. On touch screens, pinch to zoom. Inspect the surrounding slices and views as well as the enlarged area.",
    steps: [
      {
        target: "zoom",
        label: "Choose Zoom",
        explanation:
          "Click Zoom, then right-drag in the image pane, or pinch on a touch screen.",
      },
    ],
    related: ["pan", "window", "reset"],
  },
  {
    id: "pan",
    label: "Move the image within a pane",
    keywords: ["pan", "move image", "move the image", "reposition"],
    answer:
      "Choose Pan under the right mouse button controls in Tools, then drag with the right mouse button to move the image within its pane. On touch screens, drag with two fingers. Combine Pan with Zoom to bring a region back into view.",
    steps: [
      {
        target: "pan",
        label: "Choose Pan",
        explanation:
          "Click Pan, then right-drag in the image pane, or drag with two fingers on a touch screen.",
      },
    ],
    related: ["zoom", "reset"],
  },
  {
    id: "reset",
    label: "Recover your image view",
    keywords: [
      "reset",
      "lost image",
      "lost the image",
      "restore view",
      "start over",
    ],
    answer:
      "Under Reset in Tools, Cameras puts zoom, pan, slices and the 3D rotation back to how this image opens. Everything also resets the window, view, preset, sliders and mouse tools, and returns an expanded pane to the grid. Neither changes your selection: Clear Selection is the separate masking action that removes it. Each exam keeps the view, the viewport layout and the full-size pane you left it with when you come back to it.",
    steps: [
      {
        target: "reset",
        label: "Find Reset",
        explanation:
          "Use Cameras to bring the image back into view, or Everything to start over on this image. These are display controls; inspect the image before changing a mask or review decision.",
      },
    ],
    related: ["window", "zoom", "masking"],
  },
  {
    id: "slices",
    label: "Browse slices and thumbnails",
    keywords: [
      "slice",
      "slices",
      "scroll",
      "scrollbar",
      "thumbnail",
      "thumbnails",
      "cine",
      "play",
      "filmstrip",
    ],
    answer:
      "Move through slices with the mouse wheel or the pane's slice scrollbar. Stacks also have a thumbnail browser: click a thumbnail to show that slice, or use Play and the speed selector for cine playback. Pause to inspect any suspicious region. PHI ticks and thumbnail badges point to flagged slices; they do not replace inspecting the full image.",
    steps: [
      {
        target: "slices",
        label: "Find slice navigation",
        explanation:
          "Use the slice scrollbar beside an image pane. In a stack, click a thumbnail in the slice browser to show that slice.",
      },
    ],
    related: ["navigation", "phi-check", "decimation", "tomo"],
  },
  {
    id: "views",
    label: "Choose volume or projection views",
    keywords: [
      "volume",
      "3d",
      "mip",
      "minip",
      "projection",
      "view mode",
      "crosshair",
      "crosshairs",
      "orthogonal",
      "axial",
      "coronal",
      "sagittal",
      "rendering preset",
    ],
    answer:
      "View mode in Tools shows the choices available for the exam. Volume shows the 3D rendering with orthogonal 2D panes. MIP emphasizes high intensities; MinIP emphasizes low intensities. Projections can hide information, so inspect the 2D slices too. Rendering preset, Volume opacity, and Threshold adjust the 3D display where available. Crosshair links positions across the 2D volume panes.",
    steps: [
      {
        target: "views",
        label: "Find View mode",
        explanation:
          "Choose one of the available View mode buttons in Tools. Stack, Volume, MIP, MinIP, or Tomo appear only when supported.",
      },
    ],
    related: ["window", "phi-check", "decimation", "tomo"],
  },
  {
    id: "decimation",
    label: "Understand decimation",
    keywords: [
      "decimation",
      "decimate",
      "hidden slices",
      "missing slices",
      "all slices",
      "slow",
      "large file",
      "loading",
    ],
    answer:
      "Decimation reduces the slices used for display. The notice near the control explains the slices shown and hidden. Set Decimation to 0 and click Refresh to inspect without decimation. The Persistent option keeps that choice across navigation. Hidden, failed, or still-loading slices have not been fully checked, so read the coverage warnings before deciding that inspection is complete.",
    steps: [
      {
        target: "decimation",
        label: "Find Decimation",
        explanation:
          "In Tools > Display, enter 0 in Decimation and click Refresh when you need every slice. Inspect the notice and any load or PHI coverage warnings.",
      },
    ],
    related: ["slices", "phi-check", "nifti"],
  },
  {
    id: "mask-visibility",
    label: "Show or hide mask overlays",
    keywords: [
      "mask opacity",
      "selection opacity",
      "previous opacity",
      "submitted opacity",
      "mask visibility",
      "show mask",
      "hide mask",
      "previous mask",
      "show previous mask",
      "hide previous mask",
      "show submitted mask",
      "hide submitted mask",
      "overlay",
      "transparent",
    ],
    answer:
      "The Mask section in Tools separates the current selection from the previous mask, the amber box of what was submitted before. Each has its own eye button and opacity slider. Hiding an overlay only changes its display; it does not remove or undo a mask. Previous opacity reads none when the exam has no previous mask.",
    steps: [
      {
        target: "mask-visibility",
        label: "Find the overlay controls",
        explanation:
          "Use the eye button beside Selection opacity or Previous opacity to show or hide that overlay, then adjust its slider as needed.",
      },
    ],
    related: ["masking", "mask-review", "phi-check"],
  },
  {
    id: "details",
    label: "Find exam details and reload",
    keywords: [
      "details",
      "header",
      "metadata",
      "reload",
      "failed",
      "error",
      "retry",
      "dicom dump",
    ],
    answer:
      "The Details panel contains information for the exam and, where available, a DICOM dump and Reload Image control. Reload Image retries loading the current image. On small screens, tap Details to open the panel. These details may contain PHI: inspect them directly in Mirabelle and do not copy them into an assistant question. This assistant cannot read or summarize them.",
    steps: [
      {
        target: "details",
        label: "Open Details",
        explanation:
          "Find the right-hand Details panel or its toggle. On small screens, tap Details above the workspace. Keep exam values in these controls.",
      },
    ],
    related: ["phi-check", "privacy", "decimation"],
  },
  {
    id: "safe-screenshot",
    label: "Take a safe screenshot",
    keywords: [
      "screenshot",
      "screen shot",
      "capture",
      "share screen",
      "screen capture",
    ],
    answer:
      "Use Safe Screenshot in the header to prepare a protected capture. Its preview hides or blurs sensitive content, with options and coverage notes that explain what can be shown. Inspect the protected preview before saving or sharing it. The assistant does not receive screenshots and does not verify that a capture is free of PHI.",
    steps: [
      {
        target: "safe-screenshot",
        label: "Find Safe Screenshot",
        explanation:
          "Click Safe Screenshot in the header, choose the protection options, and inspect the preview before taking the screenshot.",
      },
    ],
    related: ["privacy", "phi-check"],
  },
  {
    id: "shortcuts",
    label: "Learn keyboard shortcuts",
    keywords: [
      "shortcut",
      "shortcuts",
      "keyboard",
      "hotkey",
      "hotkeys",
      "keys",
    ],
    answer:
      "Press ? for the list of every key that works on the page you are on; the keyboard button in the header opens the same list, and pointing at a button shows its key. Each review action shows its key on its button: G, B, L, S, O and F in visual review; A, R, S and N in Mask Review; C and A when masking, where Command-Z on a Mac or Ctrl-Z elsewhere undoes a selection change and adding Shift redoes it. The left and right arrows move between exams, and the up and down arrows between slices. W, T and D choose the left mouse tool, Z and H the right one, and 1, 2 and 3 the view. The square brackets fold the side panels to icons, and Shift-F is Full screen. For PHI inspection, J and K select the next and previous open flags, P marks the selected flag PHI, X marks it Not PHI, and M toggles marks. Saving actions can advance the worklist; use them only after your inspection. Focus an assistant text field to type without invoking viewer shortcuts.",
    steps: [
      {
        target: "phi-check",
        label: "Find the PHI inspection controls",
        explanation:
          "Inspect PHI Check before using its decision shortcuts. Each shortcut acts on the selected finding.",
      },
    ],
    related: ["phi-check", "masking", "mask-review"],
  },
  {
    id: "tomo",
    label: "Inspect tomosynthesis images",
    keywords: ["tomo", "tomosynthesis", "dbt", "slab", "montage"],
    answer:
      "For supported DICOM breast tomosynthesis series, Tomo provides slice, slab, overview, and linked-series inspection controls. Use its slice controls to move through depth and the slab controls to adjust the projection. A slab projection can hide details, so inspect individual slices as well. Tomo is offered only for supported review series.",
    steps: [
      {
        target: "tomo",
        label: "Find Tomo controls",
        explanation:
          "Choose Tomo from View mode when available, then use the tomosynthesis controls in Tools to inspect slices and slabs.",
      },
    ],
    related: ["slices", "views", "dicom"],
  },
];

const fallback = {
  id: "help",
  label: "Choose a Mirabelle help topic",
  keywords: [],
  answer:
    "I can explain Mirabelle workflows and mark the controls to use. Try asking how to create a mask, inspect PHI flags, browse slices, adjust contrast, or move through a worklist. I use local help topics and cannot inspect an exam or answer patient-specific questions. Choose a suggested topic if your question is not recognized.",
  steps: [],
  related: ["overview", "masking", "phi-check", "navigation", "privacy"],
};

function freezeTopic(topic) {
  Object.freeze(topic.keywords);
  topic.steps.forEach(Object.freeze);
  Object.freeze(topic.steps);
  Object.freeze(topic.related);
  return Object.freeze(topic);
}

export const ASSISTANT_TOPICS = Object.freeze(topics.map(freezeTopic));
const HELP_TOPIC = freezeTopic(fallback);
const topicsById = new Map(ASSISTANT_TOPICS.map((topic) => [topic.id, topic]));

/** Never accepts paths, instructions, or exam context as help content. */
export function getAssistantTopic(id) {
  return topicsById.get(id) ?? HELP_TOPIC;
}

function normalizedWords(text) {
  return text
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const broadKeywords = new Set([
  "mirabelle",
  "worklist",
  "controls",
  "tool",
  "tools",
  "mask",
  "volume",
  "header",
]);

/**
 * Local gateway classifier: the only output is an allowlisted topic ID or null.
 * Raw input is never retained, returned, interpolated, or sent to the help engine.
 * This is topic matching, not an attempt to detect or redact every form of PHI.
 */
export function resolveAssistantQuestion(question) {
  if (typeof question !== "string" || question.length > 1000) return null;
  const words = ` ${normalizedWords(question)} `;
  if (words.trim().length === 0) return null;
  let bestId = null;
  let bestScore = 0;
  for (const topic of ASSISTANT_TOPICS) {
    let score = 0;
    let matches = 0;
    for (const phrase of topic.keywords) {
      const normalized = normalizedWords(phrase);
      if (words.includes(` ${normalized} `)) {
        // Specific phrases beat broad terms such as "mask" or "image".
        score = Math.max(
          score,
          broadKeywords.has(normalized) ? 5 : normalized.split(" ").length * 10,
        );
        matches += 1;
      }
    }
    // Independent matching terms break ties without outweighing specificity.
    if (matches > 0) score += matches / 100;
    if (score > bestScore) {
      bestId = topic.id;
      bestScore = score;
    }
  }
  return bestId;
}
