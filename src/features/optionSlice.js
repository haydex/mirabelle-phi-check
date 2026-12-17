import { createSlice } from "@reduxjs/toolkit";
import { Enums } from "@/features/presentationSlice";
import { readTomoSettings } from "@/features/tomo-view/tomoOptions";
import { isBoolean, readSavedChoice } from "@/lib/savedChoice";
import { SETTINGS_BY_OPTION } from "@/features/settings/settingsCatalog";
import {
  defaultArrangement,
  defaultMaskView,
  optionDefaults,
  optionsResetForExam,
} from "@/features/settings/settingsStore";
import { panesIn } from "@/features/volume-view/paneArrangement";
import { THRESHOLD_OFF } from "@/lib/volumePresets";

// The Settings dialog's defaults for the mask boxes (features/settings).
const maskViewDefaults = defaultMaskView();
// And for the viewports a volume exam opens with.
const startArrangement = defaultArrangement();

// Options kept in this browser: read here, saved by store.js as they change.
export const SAVED_OPTION_KEYS = Object.freeze({
  sliceBrowserWidth: "mirabelle.sliceBrowserWidth",
  tomo: "mirabelle.tomo",
  // The decimate count and whether it is pinned (`persistent`).
  decimation: "mirabelle.decimation",
});

const savedDecimation = readSavedChoice(
  SAVED_OPTION_KEYS.decimation,
  null,
  (value) =>
    Number.isInteger(value?.decimate) &&
    value.decimate >= 0 &&
    isBoolean(value.persistent),
);

const initialState = {
  left: false,
  right: false,
  reset: false,
  view: Enums.ViewOptions.VOLUME,
  function: Enums.FunctionOptions.BLACKOUT,
  form: Enums.FormOptions.CUBOID,
  noise: 0,
  fill: 3,
  leftClick: Enums.LeftClickOptions.SELECTION,
  rightClick: Enums.RightClickOptions.PAN,
  opacity: 1,
  // The 3D volume hides everything below this value, whichever preset is active.
  volumeThreshold: THRESHOLD_OFF,
  // Selection-box overlay controls. `opacity` above is the 3D volume's scalar
  // opacity — these two are the mask box drawn on top of it. Half opacity is
  // the useful starting point: the glass reads clearly as a solid region while
  // the anatomy inside it stays legible, which is the state a curator checks a
  // selection in. Full opacity is a deliberate "show me what the mask does"
  // move, not something to have to undo on every exam.
  maskOpacity: maskViewDefaults.opacity,
  maskVisible: maskViewDefaults.visible,
  // The Mask panel's Result preview: paints what Function, Shape, Noise and
  // Fill will do inside the selection instead of the green glass. Off until
  // the curator turns it on.
  maskPreview: false,
  // The PREVIOUS mask's box — the geometry this exam was already masked with,
  // read back from the API. Shown by default, because "what was masked here
  // before?" is context the curator wants before drawing rather than after,
  // and an exam that has one is the only exam this appears on at all. Faint,
  // though: it is a reference sitting behind the work, not the work, and at
  // this end of the slider it reads as a hollow glass outline that doesn't
  // compete with the selection being drawn on top of it.
  prevMaskOpacity: maskViewDefaults.prevOpacity,
  prevMaskVisible: maskViewDefaults.prevVisible,
  // Whether this exam HAS a previous mask to show. Set by the mask viewer once
  // the stored parameters are resolved against the loaded volume. The control
  // itself is always on the panel — this only decides whether it is live, so
  // an exam with nothing to show says so instead of the row vanishing.
  prevMaskAvailable: false,
  // The Mask page's mode: "single" is one selection drawn by hand, "multi"
  // makes every rectangle a box of its own (see lib/maskViewPrefs).
  maskMode: "single",
  // Auto PHI masks: the PHI check's flags become mask boxes for the curator
  // to check. It adds boxes, so it works in the Multi mode.
  autoMask: false,
  // The active pane: the one last clicked. Until then it is the Settings
  // default (Viewing > Active viewport, the 3D pane unless changed), so an
  // exam opens with it already picked.
  viewport: "coronal3d",
  // Null until a preset is picked or the exam's modality decides one.
  preset: null,
  decimate: 0,
  persistent: true,
  loading: false,
  // Download progress shown in the loading indicator, 0–100, or null when
  // unknown. Cleared whenever `loading` changes, so a stale percentage never
  // shows on the next load.
  loadingProgress: null,
  // Legacy exam context set by viewers. The application header deliberately
  // ignores this field: identifiers and free-text metadata must not become
  // page headings or browser-tab titles.
  titleDetail: null,
  // Width of the stack's slice browser in px once dragged. Null until then,
  // which leaves it at the stylesheet's default.
  sliceBrowserWidth: readSavedChoice(
    SAVED_OPTION_KEYS.sliceBrowserWidth,
    null,
    (width) => width === null || (Number.isFinite(width) && width > 0),
  ),
  // Whether the curator last chose the Tomo view over the Stack view, so the next
  // DBT exam in the queue opens the same way.
  tomoPreferred: false,
  // The Tomo view's layout, slab and overview choices.
  tomo: readTomoSettings(readSavedChoice(SAVED_OPTION_KEYS.tomo, null)),
  // The series shown beside the exam on screen in the Tomo view's linked layout.
  tomoLinkedIec: null,
  // How a volume exam's viewports are arranged (see
  // volume-view/paneArrangement), and the panes in that arrangement, for what
  // only needs to know which are on. setPaneArrangement keeps the two in step.
  paneArrangement: startArrangement,
  shownPanes: panesIn(startArrangement),
  // The options the Settings dialog has defaults for start there instead.
  ...optionDefaults(),
};

// Options navigation must NOT reset (the ones with a Settings default reset or
// carry as the curator chose there, see features/settings):
//   - `persistent`, the flag that pins the decimate count;
//   - the mask-box appearance, which is remembered per exam instead (see
//     lib/maskViewPrefs). Resetting it here corrupted that memory: the mask
//     route resets options and THEN navigates, so if the new exam id arrives
//     even one render later, there is a render still showing the old exam
//     with the opacity already snapped back to 1 — and the per-exam saver,
//     which cannot tell that apart from the curator moving the slider,
//     recorded 100% over the value that exam actually had.
const PRESERVED_ON_RESET = new Set([
  "persistent",
  "maskOpacity",
  "maskVisible",
  "prevMaskOpacity",
  "prevMaskVisible",
  // Owned by the mask route, which recomputes it on every exam load (false
  // while loading, then whatever the new exam has). resetOptions must leave it
  // alone: a reset that no exam load follows would kill the control for an
  // exam that stays on screen, with nothing left to recompute it.
  "prevMaskAvailable",
  // Owned by the exam loads too: each sets the view once it knows whether the
  // exam is a volume or a stack. Reset here, a stack's title and tools said "3D
  // volume" for a moment on every move to the next one.
  "view",
  // Owned by the exam loads, which raise the indicator when they start and
  // take it down when they finish or are abandoned. The single-exam routes
  // reset options in their own effect, which runs AFTER the viewer's load
  // effect has raised the indicator (parent effects run after children's),
  // so resetting here took it straight back down and hid the whole load.
  "loading",
  "loadingProgress",
  // Layout choices, which carry across the queue.
  "sliceBrowserWidth",
  "tomo",
  // Each exam keeps its own (VolumeView); the Settings default decides what an
  // exam not opened yet starts with.
  "paneArrangement",
  "shownPanes",
]);
// `?decimate=N` in the URL. Read here, when the store is created, so the very
// first exam load already uses it — applying it later from an effect would
// start a full-resolution load only to throw it away. From then on Redux is
// the source of truth and hooks/useDecimateInUrl mirrors it back to the URL.
export const DECIMATE_URL_PARAM = "decimate";

function readDecimateFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const value = Number.parseInt(params.get(DECIMATE_URL_PARAM), 10);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

const optionSlice = createSlice({
  name: "options",
  // Only the store's starting value comes from the URL, or else from the
  // count this browser kept pinned. `initialState` itself keeps 0, so a
  // non-persistent reset still means "no decimation".
  initialState: {
    ...initialState,
    decimate:
      readDecimateFromUrl() ||
      (savedDecimation?.persistent ? savedDecimation.decimate : 0),
    persistent: savedDecimation?.persistent ?? initialState.persistent,
  },
  reducers: {
    setOption: (state, action) => {
      const { key, value } = action.payload;
      state[key] = value;
    },
    // For the exam about to open. Options with a Settings default arrive in
    // the payload when this exam starts at the default, and otherwise carry
    // on from the exam before.
    resetOptions: {
      reducer: (state, action) => {
        const examDefaults = action.payload ?? {};
        Object.keys(state).forEach((key) => {
          if (key in examDefaults) {
            state[key] = examDefaults[key];
            return;
          }
          if (SETTINGS_BY_OPTION[key]) return;
          if (PRESERVED_ON_RESET.has(key)) return;
          // `persistent` means the curator pinned the decimate count, so
          // navigation must not clear it.
          if (state.persistent && key === "decimate") return;
          state[key] = initialState[key];
        });
      },
      prepare: () => ({ payload: optionsResetForExam() }),
    },
    // The viewports' arrangement, and with it which viewports are on.
    setPaneArrangement: (state, action) => {
      state.paneArrangement = action.payload;
      state.shownPanes = panesIn(action.payload);
    },
    setTitle: (state, action) => {
      state.title = action.payload;
    },
    setTitleDetail: (state, action) => {
      state.titleDetail = action.payload;
    },
    setLoading: (state, action) => {
      state.loading = action.payload;
      state.loadingProgress = null;
    },
    setLoadingProgress: (state, action) => {
      state.loadingProgress = action.payload;
    },
  },
});

export const {
  setOption,
  resetOptions,
  setPaneArrangement,
  setTitle,
  setTitleDetail,
  setLoading,
  setLoadingProgress,
} = optionSlice.actions;
export default optionSlice.reducer;
