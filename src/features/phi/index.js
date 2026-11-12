export { default as PhiPanel } from "./PhiPanel";
export { default as PhiStatusChip } from "./PhiStatusChip";
export { default as PhiActionHint } from "./PhiActionHint";
export { default as PhiPaneNote } from "./PhiPaneNote";
export { default as PhiValue } from "./PhiValue";
export { usePhiCheck } from "./usePhiCheck";
export { beginPhiCheck, scanExamForPhi } from "./phiScanner";
export { attachPhiMarks } from "./phiViewportMarks";
export { attachPhi3dMarks } from "./phi3dMarks";
export { setBlackingOut, usePhiSnapshot } from "./phiStore";
export { DECISION } from "./phiDecisions";
export { markPhiInDump } from "./dumpMarks";
export { findPhiInText } from "./textPatterns";

// A numbers-only readout for tuning the check on an exam nobody else may see
// (phiNumbers.js). On the dev server only: it adds a console command. webpack
// writes the build's mode in here, and leaves the readout out of a built app.
// eslint-disable-next-line no-undef
if (process.env.NODE_ENV === "development") {
  import("./phiNumbers").catch((error) =>
    console.warn("[phi] the numbers readout didn't load:", error),
  );
  import("./phiSliceNumbers").catch((error) =>
    console.warn("[phi] the slice numbers readout didn't load:", error),
  );
}
