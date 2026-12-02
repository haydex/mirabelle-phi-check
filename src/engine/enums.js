/**
 * Cornerstone's enums, as plain values.
 *
 * The app tells panes apart and names events with these, on Mirabelle's own
 * panes as much as on Cornerstone's, so they can't come from Cornerstone:
 * with the Mirabelle engine chosen, Cornerstone isn't loaded at all. Only the
 * ones the app uses are here. When Cornerstone does start, each value is
 * checked against its own (cornerstone/startCornerstone.js), so an upgrade
 * that changes one is noticed.
 */
import { EVENTS } from "./events";

const ViewportType = Object.freeze({
  STACK: "stack",
  ORTHOGRAPHIC: "orthographic",
  PERSPECTIVE: "perspective",
  VOLUME_3D: "volume3d",
  VIDEO: "video",
  WHOLE_SLIDE: "wholeSlide",
});

const OrientationAxis = Object.freeze({
  AXIAL: "axial",
  CORONAL: "coronal",
  SAGITTAL: "sagittal",
  ACQUISITION: "acquisition",
  AXIAL_REFORMAT: "axial_reformat",
  CORONAL_REFORMAT: "coronal_reformat",
  SAGITTAL_REFORMAT: "sagittal_reformat",
  REFORMAT: "reformat",
});

// How a pane combines what lies along its line of sight (vtk.js's numbers).
const BlendModes = Object.freeze({
  COMPOSITE: 0,
  MAXIMUM_INTENSITY_BLEND: 1,
  MINIMUM_INTENSITY_BLEND: 2,
  AVERAGE_INTENSITY_BLEND: 3,
});

const VOILUTFunctionType = Object.freeze({
  LINEAR: "LINEAR",
  SAMPLED_SIGMOID: "SIGMOID",
  LINEAR_EXACT: "LINEAR_EXACT",
});

const RequestType = Object.freeze({
  Interaction: "interaction",
  Thumbnail: "thumbnail",
  Prefetch: "prefetch",
  Compute: "compute",
});

const InterpolationType = Object.freeze({
  NEAREST: 0,
  LINEAR: 1,
  FAST_LINEAR: 2,
});

/** "@cornerstonejs/core"'s Enums. */
export const Enums = Object.freeze({
  Events: EVENTS,
  ViewportType,
  OrientationAxis,
  BlendModes,
  VOILUTFunctionType,
  RequestType,
  InterpolationType,
});

const MouseBindings = Object.freeze({
  Primary: 1,
  Secondary: 2,
  Primary_And_Secondary: 3,
  Auxiliary: 4,
  Primary_And_Auxiliary: 5,
  Secondary_And_Auxiliary: 6,
  Primary_And_Secondary_And_Auxiliary: 7,
  Fourth_Button: 8,
  Fifth_Button: 16,
  Wheel: 524288,
  Wheel_Primary: 524289,
});

const SegmentationRepresentations = Object.freeze({
  Labelmap: "Labelmap",
  Contour: "Contour",
  Surface: "Surface",
});

const ToolModes = Object.freeze({
  Active: "Active",
  Passive: "Passive",
  Enabled: "Enabled",
  Disabled: "Disabled",
});

const ToolEvents = Object.freeze({
  TOOL_ACTIVATED: "CORNERSTONE_TOOLS_TOOL_ACTIVATED",
  TOOLGROUP_VIEWPORT_ADDED: "CORNERSTONE_TOOLS_TOOLGROUP_VIEWPORT_ADDED",
  TOOLGROUP_VIEWPORT_REMOVED: "CORNERSTONE_TOOLS_TOOLGROUP_VIEWPORT_REMOVED",
  TOOL_MODE_CHANGED: "CORNERSTONE_TOOLS_TOOL_MODE_CHANGED",
  CROSSHAIR_TOOL_CENTER_CHANGED:
    "CORNERSTONE_TOOLS_CROSSHAIR_TOOL_CENTER_CHANGED",
  ANNOTATION_ADDED: "CORNERSTONE_TOOLS_ANNOTATION_ADDED",
  ANNOTATION_COMPLETED: "CORNERSTONE_TOOLS_ANNOTATION_COMPLETED",
  ANNOTATION_MODIFIED: "CORNERSTONE_TOOLS_ANNOTATION_MODIFIED",
  ANNOTATION_REMOVED: "CORNERSTONE_TOOLS_ANNOTATION_REMOVED",
  ANNOTATION_RENDERED: "CORNERSTONE_TOOLS_ANNOTATION_RENDERED",
  SEGMENTATION_MODIFIED: "CORNERSTONE_TOOLS_SEGMENTATION_MODIFIED",
  SEGMENTATION_RENDERED: "CORNERSTONE_TOOLS_SEGMENTATION_RENDERED",
  SEGMENTATION_REPRESENTATION_ADDED:
    "CORNERSTONE_TOOLS_SEGMENTATION_REPRESENTATION_ADDED",
  SEGMENTATION_ADDED: "CORNERSTONE_TOOLS_SEGMENTATION_ADDED",
  SEGMENTATION_REPRESENTATION_MODIFIED:
    "CORNERSTONE_TOOLS_SEGMENTATION_REPRESENTATION_MODIFIED",
  SEGMENTATION_REMOVED: "CORNERSTONE_TOOLS_SEGMENTATION_REMOVED",
  SEGMENTATION_REPRESENTATION_REMOVED:
    "CORNERSTONE_TOOLS_SEGMENTATION_REPRESENTATION_REMOVED",
  SEGMENTATION_DATA_MODIFIED: "CORNERSTONE_TOOLS_SEGMENTATION_DATA_MODIFIED",
  KEY_DOWN: "CORNERSTONE_TOOLS_KEY_DOWN",
  KEY_UP: "CORNERSTONE_TOOLS_KEY_UP",
  MOUSE_DOWN: "CORNERSTONE_TOOLS_MOUSE_DOWN",
  MOUSE_UP: "CORNERSTONE_TOOLS_MOUSE_UP",
  MOUSE_DOWN_ACTIVATE: "CORNERSTONE_TOOLS_MOUSE_DOWN_ACTIVATE",
  MOUSE_DRAG: "CORNERSTONE_TOOLS_MOUSE_DRAG",
  MOUSE_MOVE: "CORNERSTONE_TOOLS_MOUSE_MOVE",
  MOUSE_CLICK: "CORNERSTONE_TOOLS_MOUSE_CLICK",
  MOUSE_DOUBLE_CLICK: "CORNERSTONE_TOOLS_MOUSE_DOUBLE_CLICK",
  MOUSE_WHEEL: "CORNERSTONE_TOOLS_MOUSE_WHEEL",
  TOUCH_START: "CORNERSTONE_TOOLS_TOUCH_START",
  TOUCH_START_ACTIVATE: "CORNERSTONE_TOOLS_TOUCH_START_ACTIVATE",
  TOUCH_PRESS: "CORNERSTONE_TOOLS_TOUCH_PRESS",
  TOUCH_DRAG: "CORNERSTONE_TOOLS_TOUCH_DRAG",
  TOUCH_END: "CORNERSTONE_TOOLS_TOUCH_END",
  TOUCH_TAP: "CORNERSTONE_TOOLS_TAP",
  TOUCH_SWIPE: "CORNERSTONE_TOOLS_SWIPE",
});

/** "@cornerstonejs/tools"'s Enums. */
export const ToolsEnums = Object.freeze({
  Events: ToolEvents,
  MouseBindings,
  SegmentationRepresentations,
  ToolModes,
});

/** "@cornerstonejs/nifti-volume-loader"'s Enums. */
export const NiftiEnums = Object.freeze({
  Events: Object.freeze({
    NIFTI_VOLUME_LOADED: "CORNERSTONE_NIFTI_VOLUME_LOADED",
    NIFTI_VOLUME_PROGRESS: "CORNERSTONE_NIFTI_VOLUME_PROGRESS",
    NIFTI_VOLUME_TRUNCATED: "CORNERSTONE_NIFTI_VOLUME_TRUNCATED",
    NIFTI_FILE_READ: "CORNERSTONE_NIFTI_FILE_READ",
  }),
});

// Compares one enum of ours with Cornerstone's: every name we hold must have
// the same value there. Returns the names that differ.
function namesThatDiffer(ours, theirs, path) {
  const differing = [];
  for (const [name, value] of Object.entries(ours)) {
    const where = `${path}.${name}`;
    if (value !== null && typeof value === "object") {
      differing.push(...namesThatDiffer(value, theirs?.[name] ?? {}, where));
    } else if (theirs?.[name] !== value) {
      differing.push(where);
    }
  }
  return differing;
}

/**
 * The names whose values here are not Cornerstone's own, given its packages'
 * enums. Empty when all is well.
 *
 * @param {{ core: object, tools: object, nifti: object }} theirs
 * @returns {string[]}
 */
export function enumsThatDiffer({ core, tools, nifti }) {
  // The file-header event is the DICOM loader's, not one of core's enums.
  const coreEvents = Object.fromEntries(
    Object.entries(EVENTS).filter(([name]) => name !== "DATASET_CACHE_CHANGED"),
  );
  return [
    ...namesThatDiffer({ ...Enums, Events: coreEvents }, core, "Enums"),
    ...namesThatDiffer(ToolsEnums, tools, "ToolsEnums"),
    ...namesThatDiffer(NiftiEnums, nifti, "NiftiEnums"),
  ];
}
