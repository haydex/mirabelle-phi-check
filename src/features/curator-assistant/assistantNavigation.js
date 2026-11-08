/**
 * Local UI adapter. The assistant supplies an authored target ID, never a CSS
 * selector, URL, patient/exam identifier, or executable action. This adapter
 * opens panels and navigates to Home only. It never reads content from a
 * target and never clicks a control or submits a curator's decision.
 */
const defineTarget = (id, label, options = {}) =>
  Object.freeze({
    id,
    label,
    selector: `[data-curator-target="${id}"]`,
    unavailable: `${label} is not available in this view. Open the relevant workflow using your assigned work link, then try this step again.`,
    ...options,
  });

export const ASSISTANT_TARGETS = Object.freeze({
  home: defineTarget("home", "Mirabelle home", { destination: "/" }),
  "workflow-mask": defineTarget("workflow-mask", "Create a mask", {
    destination: "/",
  }),
  "workflow-mask-review": defineTarget(
    "workflow-mask-review",
    "Review a mask",
    { destination: "/" },
  ),
  "workflow-dicom": defineTarget("workflow-dicom", "Explore DICOM", {
    destination: "/",
  }),
  "workflow-nifti": defineTarget("workflow-nifti", "Explore NIfTI", {
    destination: "/",
  }),
  navigation: defineTarget("navigation", "Navigation", { panel: "left" }),
  filters: defineTarget("filters", "Exam filters"),
  "phi-check": defineTarget("phi-check", "PHI check", { panel: "right" }),
  tools: defineTarget("tools", "Tools", { panel: "left" }),
  window: defineTarget("window", "Window", { panel: "left" }),
  zoom: defineTarget("zoom", "Zoom", { panel: "left" }),
  pan: defineTarget("pan", "Pan", { panel: "left" }),
  reset: defineTarget("reset", "Reset", {
    unavailable:
      "This viewer has no reset button. Use Window, Zoom, and Pan in Tools to adjust the image.",
  }),
  selection: defineTarget("selection", "Select", { panel: "left" }),
  "clear-selection": defineTarget("clear-selection", "Clear Selection"),
  "accept-selection": defineTarget("accept-selection", "Accept Selection"),
  "review-actions": defineTarget("review-actions", "Review actions"),
  slices: defineTarget("slices", "Slice browser"),
  views: defineTarget("views", "View mode", { panel: "left" }),
  decimation: defineTarget("decimation", "Decimation", { panel: "left" }),
  "mask-visibility": defineTarget("mask-visibility", "Mask visibility", {
    panel: "left",
  }),
  details: defineTarget("details", "Details", { panel: "right" }),
  "safe-screenshot": defineTarget("safe-screenshot", "Safe screenshot"),
  tomo: defineTarget("tomo", "Tomo", { panel: "left" }),
});

export function getAssistantTarget(id) {
  return typeof id === "string" && Object.hasOwn(ASSISTANT_TARGETS, id)
    ? ASSISTANT_TARGETS[id]
    : null;
}

const PANEL_TOGGLE_ACTIONS = Object.freeze({
  left: "presentation/toggleLeftPanel",
  right: "presentation/toggleRightPanel",
});

/**
 * The caller measures/highlights `target.selector` after React has rendered.
 * Read only the panel's authored visibility attribute. No DOM text, form
 * values, links, route params, Redux data, or image pixels enter the guide.
 */
export async function prepareAssistantTarget(
  id,
  { dispatch, navigate, documentRoot = document } = {},
) {
  const target = getAssistantTarget(id);
  if (!target) {
    return {
      status: "unavailable",
      target: null,
      message: "Choose a supported Mirabelle guide step.",
    };
  }

  if (target.destination) {
    await navigate?.(target.destination);
    return { status: "prepared", target, message: null };
  }

  if (!documentRoot.querySelector(target.selector)) {
    return { status: "unavailable", target, message: target.unavailable };
  }

  const panel = target.panel
    ? documentRoot.getElementById(`${target.panel}-panel`)
    : null;
  if (panel) {
    if (window.matchMedia?.("(max-width: 1100px)").matches) {
      dispatch?.({
        type: "presentation/setCompactPanel",
        payload: target.panel,
      });
    } else if (panel.getAttribute("aria-hidden") === "true") {
      dispatch?.({ type: PANEL_TOGGLE_ACTIONS[target.panel] });
    }
  } else {
    // Close an existing compact drawer before pointing to a header/viewer
    // control. The adapter still never invokes that control itself.
    dispatch?.({ type: "presentation/setCompactPanel", payload: null });
  }

  return { status: "prepared", target, message: null };
}
