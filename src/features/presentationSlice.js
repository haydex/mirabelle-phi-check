import { createSlice } from "@reduxjs/toolkit";
import { VOLUME_PRESETS } from "@/lib/volumePresets";
import { settingValue } from "@/features/settings/settingsStore";
import { SIDES } from "@/lib/shownSides";

export const Enums = {
  ViewOptions: Object.freeze({
    VOLUME: "volume",
    PROJECTION: "projection",
    MIN_PROJECTION: "min_projection",
    STACK: "stack",
    TOMO: "tomo",
  }),
  FunctionOptions: Object.freeze({
    MASK: "mask",
    BLACKOUT: "blackout",
    SLICE_REMOVE: "slice_remove",
  }),
  FormOptions: Object.freeze({
    CUBOID: "cuboid",
    CYLINDER: "cylinder",
  }),
  LeftClickOptions: Object.freeze({
    SELECTION: "selection",
    WINDOW_LEVEL: "window_level",
    CROSSHAIRS: "crosshairs",
  }),
  RightClickOptions: Object.freeze({
    ZOOM: "zoom",
    PAN: "pan",
  }),
};

/** The views the page offers for its exam: "volume", "stack", "tomo" or null. */
function examViewsOffered(presentation) {
  const { visibility } = presentation.toolsConfig.viewToolGroup;
  if (visibility.tomo) return "tomo";
  if (visibility.stack) return "stack";
  if (visibility.volume) return "volume";
  return null;
}

const presentationSlice = createSlice({
  name: "presentation",
  initialState: {
    // Panel Configuration
    panelConfig: {
      compactPanel: null,
      visibility: {
        left: false,
        right: false,
        top: false,
        bottom: false,
        tools: false,
        files: false,
        description: false,
        navigation: false,
        search: false,
      },
      // Which sides of the exam pages are shown (lib/shownSides): one choice
      // for every exam page, starting as Settings > Panels says.
      open: Object.fromEntries(
        SIDES.map(({ id, setting }) => [id, settingValue(setting)]),
      ),
    },
    // Tools Configuration
    toolsConfig: {
      viewToolGroup: {
        visible: false,
        defaultValue: "volume",
        visibility: {
          volume: false,
          projection: false,
          minProjection: false,
          stack: false,
          tomo: false,
        },
      },
      functionToolGroup: {
        visible: false,
        defaultValue: "blackout",
        visibility: {
          mask: false,
          blackout: false,
          sliceRemove: false,
        },
      },
      formToolGroup: {
        visible: false,
        defaultValue: "cuboid",
        visibility: {
          cuboid: false,
          cylinder: false,
        },
      },
      filterToolGroup: {
        visible: false,
        noiseDefaultValue: 0,
        fillDefaultValue: 3,
      },
      leftClickToolGroup: {
        visible: false,
        defaultValue: "selection",
        visibility: {
          windowLevel: false,
          rectangleScissors: false,
          crossHairs: false,
        },
      },
      rightClickToolGroup: {
        visible: false,
        defaultValue: "pan",
        visibility: {
          zoom: false,
          pan: false,
        },
      },
      opacityToolGroup: {
        visible: false,
        min: 0,
        max: 1,
        step: 0.01,
        defaultValue: 1,
      },
      // Opacity + show/hide for the mask selection box (distinct from
      // opacityToolGroup, which drives the 3D volume's transfer function).
      maskToolGroup: {
        // The slider fades the box's SURFACES only — the outline (2D border,
        // 3D wireframe) and the drag handles hold full strength at every
        // position. That is what makes min 0 safe: at 0 the box is a clean
        // outline you can still see and grab, not an invisible one with live
        // handles. Making the box disappear entirely is the eye toggle's job,
        // which removes the overlays outright (and editing un-hides, see
        // MASK_DRAW_START_EVENT).
        visible: false,
        min: 0,
        max: 1,
        step: 0.05,
        // The built-in default; curators set their own in Settings
        // (features/settings), which is what exams start at.
        defaultValue: 0.5,
      },
      // The previously submitted mask's box (the amber overlay). Its own entry
      // rather than a rider on maskToolGroup because the two controls ship to
      // different routes: the mask route has both boxes, the mask REVIEW route
      // has no selection box but every reason to show where the mask it is
      // reviewing sits.
      prevMaskToolGroup: {
        visible: false,
        min: 0,
        max: 1,
        step: 0.05,
        // The built-in default; curators set their own in Settings.
        defaultValue: 0.2,
      },
      presetToolGroup: {
        visible: false,
        defaultValue: "CT-MIP",
      },
      decimateToolGroup: {
        visible: false,
        defaultValue: 300,
      },
      resetToolGroup: {
        visible: false,
        defaultValue: false,
      },
    },
    // Button Panel Configuration
    buttonConfig: {
      masker: {
        visible: false,
        visibility: {
          expand: false,
          clear: false,
          accept: false,
          skip: false,
          nonMaskable: false,
        },
      },
      maskerReview: {
        visible: false,
        visibility: {
          accepted: false,
          rejected: false,
        },
      },
      visualReview: {
        visible: false,
        visibility: {
          good: false,
          bad: false,
          blank: false,
          scout: false,
          other: false,
          flag: false,
        },
      },
    },
    // Filter Panel Configuration
    filterConfig: {
      visible: false,
      visibility: {
        type: false,
        vr: false,
        iec: false,
        file: false,
        series: false,
        timepoint: false,
        maskingStatus: false,
        reviewStatus: false,
        processingStatus: false,
        dicomType: false,
      },
    },

    maximumIntensityProjection: false,

    presets: VOLUME_PRESETS.map((preset) => preset.name),
  },
  reducers: {
    reset: (state, action) => {
      const initial = presentationSlice.getInitialState();
      return {
        ...initial,
        // Every exam starts with this, and the sides stay as the curator has
        // them now, not as they were when Mirabelle opened.
        panelConfig: { ...initial.panelConfig, open: state.panelConfig.open },
      };
    },

    /**
     * Sets up an exam page as it opens: everything emptied as in `reset`,
     * then the page's own controls (payload: "mask", "maskReview",
     * "visualReview"). The views of the exam on screen (volume, stack or
     * tomo) stay, until the page's exam load sets them again, in one step
     * with the rest. Emptied, the Viewports button and the view tools went
     * and came back on every move between Mask and Review, and the title bar
     * and the panels jumped with them.
     */
    openExamPage: (state, action) => {
      const views = examViewsOffered(state);
      const next = JSON.parse(
        JSON.stringify(presentationSlice.getInitialState()),
      );
      next.panelConfig.open = { ...state.panelConfig.open };
      const reducers = presentationSlice.caseReducers;
      const pageConfig = {
        mask: reducers.setMaskerConfig,
        maskReview: reducers.setMaskerReviewConfig,
        visualReview: reducers.setVisualReviewConfig,
      }[action.payload];
      pageConfig?.(next, action);
      if (views === "volume") reducers.setVolumeConfig(next, action);
      if (views === "stack" || views === "tomo") {
        reducers.setStackConfig(next, action);
      }
      if (views === "tomo") reducers.setTomoConfig(next, action);
      return next;
    },

    // Set the entire toolsConfig
    setToolsConfig: (state, action) => {
      state.toolsConfig = { ...state.toolsConfig, ...action.payload };
    },
    setPresets: (state, action) => {
      state.presets = action.payload;
    },
    addPreset: (state, action) => {
      if (!state.presets.includes(action.payload)) {
        state.presets.push(action.payload);
      }
    },
    removePreset: (state, action) => {
      state.presets = state.presets.filter(
        (preset) => preset !== action.payload,
      );
    },

    // toggle just the left/right booleans
    toggleLeftPanel(state) {
      state.panelConfig.open.left = !state.panelConfig.open.left;
    },
    toggleRightPanel(state) {
      state.panelConfig.open.right = !state.panelConfig.open.right;
    },
    /** Shows or hides some sides: { top: false, left: true }. */
    setSidesShown(state, action) {
      Object.assign(state.panelConfig.open, action.payload);
    },
    setCompactPanel(state, action) {
      state.panelConfig.compactPanel = action.payload;
    },

    // Sets the configuration for the Masker Route
    setMaskerConfig: (state, action) => {
      // const oldstate = { ...state };
      // // Reset to initialState manually
      // Object.assign(state,
      //   JSON.parse(JSON.stringify(presentationSlice.getInitialState())));

      state.panelConfig.visibility.tools = true;
      state.panelConfig.visibility.reset = true;

      // Set visibility for left and right panels
      state.panelConfig.visibility.left = true;
      state.panelConfig.visibility.right = true;

      state.toolsConfig.functionToolGroup.visible = true;
      state.toolsConfig.formToolGroup.visible = true;
      state.toolsConfig.filterToolGroup.visible = true;
      // Only the mask route draws a selection box, so it's the only route that
      // gets the box's opacity / show-hide controls.
      state.toolsConfig.maskToolGroup.visible = true;
      state.toolsConfig.prevMaskToolGroup.visible = true;

      state.toolsConfig.leftClickToolGroup.visible = true;
      // The selection (scissors) is the mask route's real left-click tool. It
      // stays disabled while the image loads and is enabled once the image is
      // ready, rather than falling back to the window-level tool on every load.
      state.toolsConfig.leftClickToolGroup.defaultValue =
        Enums.LeftClickOptions.SELECTION;
      state.toolsConfig.leftClickToolGroup.visibility.windowLevel = true;
      state.toolsConfig.leftClickToolGroup.visibility.rectangleScissors = true;

      state.toolsConfig.rightClickToolGroup.visible = true;
      state.toolsConfig.rightClickToolGroup.defaultValue =
        Enums.RightClickOptions.PAN;
      state.toolsConfig.rightClickToolGroup.visibility.zoom = true;
      state.toolsConfig.rightClickToolGroup.visibility.pan = true;

      state.buttonConfig.masker.visible = true;
      state.buttonConfig.masker.visibility.expand = true;
      state.buttonConfig.masker.visibility.clear = true;
      state.buttonConfig.masker.visibility.accept = true;
      state.buttonConfig.maskerReview.visibility.skip = true;
      state.buttonConfig.maskerReview.visibility.nonMaskable = true;

      state.filterConfig.visible = true;
      state.filterConfig.visibility.maskingStatus = true;
      state.filterConfig.visibility.dicomType = true;

      return state;
    },

    // Sets the configuration for the Masker Review Route
    setMaskerReviewConfig: (state, action) => {
      state.panelConfig.visibility.tools = true;
      state.panelConfig.visibility.reset = true;

      // The reviewer is judging the mask this exam was masked with, so the
      // overlay showing where that mask sits gets its control here too —
      // without maskToolGroup, since there is no selection box to control.
      state.toolsConfig.prevMaskToolGroup.visible = true;

      // Set visibility for left and right panels
      state.panelConfig.visibility.left = true;
      state.panelConfig.visibility.right = true;

      state.toolsConfig.leftClickToolGroup.visible = true;
      state.toolsConfig.leftClickToolGroup.defaultValue =
        Enums.LeftClickOptions.WINDOW_LEVEL;
      state.toolsConfig.leftClickToolGroup.visibility.windowLevel = true;

      state.toolsConfig.rightClickToolGroup.visible = true;
      state.toolsConfig.rightClickToolGroup.defaultValue =
        Enums.RightClickOptions.PAN;
      state.toolsConfig.rightClickToolGroup.visibility.zoom = true;
      state.toolsConfig.rightClickToolGroup.visibility.pan = true;

      state.buttonConfig.maskerReview.visible = true;
      state.buttonConfig.maskerReview.visibility.accepted = true;
      state.buttonConfig.maskerReview.visibility.rejected = true;
      state.buttonConfig.maskerReview.visibility.skip = true;
      state.buttonConfig.maskerReview.visibility.nonMaskable = true;

      state.filterConfig.visible = true;
      state.filterConfig.visibility.maskingStatus = true;
      state.filterConfig.visibility.dicomType = true;

      return state;
    },

    // Sets the configuration for the Visual Review Route
    setVisualReviewConfig: (state, action) => {
      state.panelConfig.visibility.tools = true;
      state.panelConfig.visibility.reset = true;
      state.panelConfig.visibility.description = true;

      // Set visibility for left and right panels
      state.panelConfig.visibility.left = true;
      state.panelConfig.visibility.right = true;

      state.toolsConfig.leftClickToolGroup.visible = true;
      state.toolsConfig.leftClickToolGroup.defaultValue =
        Enums.LeftClickOptions.WINDOW_LEVEL;
      state.toolsConfig.leftClickToolGroup.visibility.windowLevel = true;

      state.toolsConfig.rightClickToolGroup.visible = true;
      state.toolsConfig.rightClickToolGroup.defaultValue =
        Enums.RightClickOptions.PAN;
      state.toolsConfig.rightClickToolGroup.visibility.zoom = true;
      state.toolsConfig.rightClickToolGroup.visibility.pan = true;

      state.buttonConfig.visualReview.visible = true;
      state.buttonConfig.visualReview.visibility.good = true;
      state.buttonConfig.visualReview.visibility.bad = true;
      state.buttonConfig.visualReview.visibility.blank = true;
      state.buttonConfig.visualReview.visibility.scout = true;
      state.buttonConfig.visualReview.visibility.other = true;
      state.buttonConfig.visualReview.visibility.flag = true;

      state.filterConfig.visible = true;
      state.filterConfig.visibility.reviewStatus = true;
      //state.filterConfig.visibility.processingStatus = true;
      state.filterConfig.visibility.dicomType = true;

      return state;
    },

    // Sets the configuration for Stacks
    setStackConfig: (state, action) => {
      state.toolsConfig.viewToolGroup.visible = true;
      state.toolsConfig.viewToolGroup.defaultValue = Enums.ViewOptions.STACK;
      state.toolsConfig.viewToolGroup.visibility.stack = true;

      state.toolsConfig.functionToolGroup.defaultValue =
        Enums.FunctionOptions.BLACKOUT;
      state.toolsConfig.functionToolGroup.visibility.blackout = true;

      state.toolsConfig.formToolGroup.defaultValue = Enums.FormOptions.CUBOID;
      state.toolsConfig.formToolGroup.visibility.cuboid = true;

      state.toolsConfig.decimateToolGroup.visible = true;
      state.buttonConfig.masker.visibility.expand = false;
      state.toolsConfig.filterToolGroup.visible = false;

      return state;
    },

    // Offers the tomosynthesis viewer, on top of setStackConfig.
    setTomoConfig: (state, action) => {
      state.toolsConfig.viewToolGroup.visibility.tomo = true;

      return state;
    },

    // Sets the configuration for Stacks
    setVolumeConfig: (state, action) => {
      state.toolsConfig.viewToolGroup.visible = true;
      state.toolsConfig.viewToolGroup.defaultValue = Enums.ViewOptions.VOLUME;
      state.toolsConfig.viewToolGroup.visibility.volume = true;
      state.toolsConfig.viewToolGroup.visibility.projection = true;
      state.toolsConfig.viewToolGroup.visibility.minProjection = true;
      state.toolsConfig.viewToolGroup.visibility.stack = false;

      state.toolsConfig.functionToolGroup.defaultValue =
        Enums.FunctionOptions.BLACKOUT;
      state.toolsConfig.functionToolGroup.visibility.mask = true;
      state.toolsConfig.functionToolGroup.visibility.blackout = true;
      state.toolsConfig.functionToolGroup.visibility.sliceRemove = true;

      state.toolsConfig.formToolGroup.defaultValue = Enums.FormOptions.CUBOID;
      state.toolsConfig.formToolGroup.visibility.cuboid = true;
      state.toolsConfig.formToolGroup.visibility.cylinder = true;

      state.toolsConfig.leftClickToolGroup.visibility.crossHairs = true;

      state.toolsConfig.opacityToolGroup.visible = true;
      state.toolsConfig.presetToolGroup.visible = true;
      state.toolsConfig.decimateToolGroup.visible = true;

      return state;
    },

    // Sets the configuration for Stacks
    setNiftiConfig: (state, action) => {
      state.buttonConfig.visualReview.visibility.flag = false;
      state.toolsConfig.viewToolGroup.visibility.stack = false;

      // Set visibility for left and right panels
      state.panelConfig.visibility.left = true;
      state.panelConfig.visibility.right = true;

      state.filterConfig.visibility.iec = false;
      state.filterConfig.visibility.file = true;
      state.filterConfig.visibility.processingStatus = false;
      state.filterConfig.visibility.dicomType = false;
      state.toolsConfig.decimateToolGroup.visible = false;

      return state;
    },
  },
});

export const {
  setPresets,
  addPreset,
  removePreset,
  setToolsConfig,
  reset,
  openExamPage,
  toggleLeftPanel,
  toggleRightPanel,
  setSidesShown,
  setCompactPanel,
  setMaskerConfig,
  setMaskerReviewConfig,
  setVisualReviewConfig,
  setStackConfig,
  setTomoConfig,
  setVolumeConfig,
  setNiftiConfig,
} = presentationSlice.actions;

export default presentationSlice.reducer;
