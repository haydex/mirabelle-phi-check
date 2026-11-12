/**
 * The home page's four workflows, in the order an exam goes through curation:
 * both kinds of image review first, then masking, then the mask check.
 *
 * Everything here is fixed text and example links. `target` is a static
 * assistant destination; never derive it, or anything else, from exam data.
 * `picture` names the tile's rendered picture (HomeWorkflows.jsx) and `wide`
 * which tiles take the larger share of a row (HomeWorkflows.css).
 */
export const WORKFLOWS = Object.freeze([
  {
    id: "dicom",
    target: "workflow-dicom",
    title: "Review DICOM",
    description: "Rate each exam and flag what needs masking.",
    picture: "slices",
    wide: true,
    routes: [
      { label: "Volume", detail: "IEC", to: "/review/dicom/iec/1117950" },
      { label: "Stack", detail: "IEC", to: "/review/dicom/iec/1167702" },
      { label: "Worklist", detail: "VR", to: "/review/dicom/vr/1515" },
      {
        label: "Segmentation",
        detail: "SEG",
        to: "/review/dicom/iec/1220008",
      },
    ],
  },
  {
    id: "nifti",
    target: "workflow-nifti",
    title: "Review NIfTI",
    description: "Rate each file Good or Bad.",
    picture: "volume",
    routes: [
      { label: "File", detail: "NIfTI", to: "/review/nifti/file/155149761" },
      { label: "Worklist", detail: "VR", to: "/review/nifti/vr/1" },
    ],
  },
  {
    id: "mask",
    target: "workflow-mask",
    title: "Mask PHI",
    description: "Draw a box over the identifying area.",
    picture: "mask",
    routes: [
      { label: "Volume", detail: "IEC", to: "/mask/iec/1117950" },
      { label: "Stack", detail: "IEC", to: "/mask/iec/1167702" },
      { label: "Worklist", detail: "VR", to: "/mask/vr/1336" },
    ],
  },
  {
    id: "check",
    target: "workflow-mask-review",
    title: "Check masks",
    description: "Accept or reject each masked exam.",
    picture: "check",
    wide: true,
    routes: [
      { label: "Volume", detail: "IEC", to: "/mask/review/iec/1117950" },
      { label: "Stack", detail: "IEC", to: "/mask/review/iec/1167702" },
      { label: "Worklist", detail: "VR", to: "/mask/review/vr/1336" },
    ],
  },
]);
