const VIEWS = new Map(
  [
    ["volume", { label: "3D volume", icon: "deployed_code" }],
    ["stack", { label: "2D stack", icon: "layers" }],
    ["projection", { label: "MIP", icon: "deployed_code" }],
    ["min_projection", { label: "MinIP", icon: "deployed_code" }],
    ["tomo", { label: "Tomosynthesis", icon: "layers" }],
  ].map(([value, copy]) => [value, Object.freeze(copy)]),
);

/**
 * Authored header copy only. Route values establish the workflow and whether
 * an exam is selected; identifiers and other route content are never returned.
 * Never accept metadata, Redux title/titleDetail, or server text as labels.
 */
// The base path the app is served under (the router's basename in index.js).
const APP_BASE = "/mira";

/** The address within the app, as the router's own paths are written. */
export function appPath() {
  const { pathname } = window.location;
  return pathname.startsWith(APP_BASE)
    ? pathname.slice(APP_BASE.length)
    : pathname;
}

export function getPageHeader(pathname, view) {
  const parts = pathname.split("/").filter(Boolean);
  let title = "Mirabelle";
  let description = "Image de-identification workspace";
  let examSelected = false;
  let viewer = false;
  const selected = (index) => Boolean(parts[index] && parts[index] !== "*");

  if (parts.length === 0) {
    title = "Home";
  } else if (parts[0] === "explore") {
    title = "Explorer";
    description = "Browse reviews and exams";
  } else if (parts[0] === "mask" && parts[1] === "review") {
    title = "Review a mask";
    description = "Mask quality assurance";
    examSelected = selected(parts[2] === "iec" ? 3 : 4);
    viewer = true;
  } else if (parts[0] === "mask") {
    title = "Create a mask";
    description = "Image masking";
    examSelected = selected(parts[1] === "iec" ? 2 : 3);
    viewer = true;
  } else if (parts[0] === "review" && parts[1] === "dicom") {
    title = "DICOM review";
    description = "Visual review";
    examSelected = selected(parts[2] === "iec" ? 3 : 4);
    viewer = true;
  } else if (parts[0] === "review" && parts[1] === "nifti") {
    title = "NIfTI review";
    description = "Visual review";
    examSelected = selected(parts[2] === "file" ? 3 : 4);
    viewer = true;
  } else if (parts[0] === "dump") {
    title = "DICOM metadata";
    description = "Header inspection";
    examSelected = selected(1);
  } else if (parts[0] === "test") {
    title = "Route tests";
    description = "Developer tools";
  } else if (parts[0] === "dev" && parts[1] === "messages") {
    title = "Message preview";
    description = "Developer tools";
  }

  return Object.freeze({
    title,
    description,
    examSelected,
    // An exam is open in the image viewer (what focus mode needs).
    showsImages: viewer && examSelected,
    view: viewer && examSelected ? (VIEWS.get(view) ?? null) : null,
  });
}
