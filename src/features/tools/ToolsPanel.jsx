import React, { useState, useEffect, useMemo, useRef } from "react";
import { useSelector, useDispatch } from "react-redux";
import { setOption } from "@/features/optionSlice";
import { Enums } from "@/features/presentationSlice";
import {
  THRESHOLD_MAX,
  THRESHOLD_OFF,
  THRESHOLD_STEP,
} from "@/lib/volumePresets";

import { eventTarget } from "@/engine";
import { cornerstoneIfStarted } from "@/engine/cornerstoneLink";

import MaterialButtonSet from "@/components/MaterialButtonSet";
import MaterialIcon from "@/components/MaterialIcon";
import AppVersion from "@/components/AppVersion";
import DecimationNotice from "@/components/DecimationNotice";
import { settingValue } from "@/features/settings/settingsStore";
import {
  examStartMouseTools,
  leftClickSettingFor,
} from "@/features/settings/toolDefaults";

import useToolsManager from "./toolsManager";
import useToolsConfigs from "./toolsConfig";
import ToolsSection from "./ToolsSection";
import ViewResetControls from "./ViewResetControls";
import MoreToolsToggle, { useShowsAllTools } from "./MoreToolsToggle";

import "./ToolsPanel.css";

const TOOL_LABELS = {
  Volume: "Volume",
  "Maximum Intensity Projection": "MIP",
  "Minimum Intensity Projection": "MinIP",
  Stack: "Stack",
  "Window Level": "Window",
  Crosshairs: "Crosshair",
  Selection: "Select",
  Zoom: "Zoom",
  Pan: "Pan",
  Mask: "Mask",
  Blackout: "Blackout",
  "Slice Remove": "Cut slices",
  Cylinder: "Cylinder",
  Cuboid: "Box",
};

function toTitleCase(some_string) {
  if (some_string === "projection") return "Maximum Intensity Projection";
  if (some_string === "min_projection") return "Minimum Intensity Projection";
  return some_string.replace("_", " ").replace(/\w\S*/g, (txt) => {
    return txt.charAt(0).toUpperCase() + txt.substr(1).toLowerCase();
  });
}

export default function ToolsPanel({
  toolGroup,
  toolGroup3d,
  onPresetChange,
  preset3d,
  renderingEngine,
  onApplyDecimate,
  frameCounts,
  children,
}) {
  const dispatch = useDispatch();

  const presets = useSelector((state) => state.presentation.presets);
  const resetVisible = useSelector(
    (state) => state.presentation.panelConfig.visibility.reset,
  );
  const globalToolsConfig = useSelector(
    (state) => state.presentation.toolsConfig,
  );
  const globalStateValues = useSelector((state) => state.options);
  const [appliedDecimate, setAppliedDecimate] = useState(
    globalStateValues.decimate,
  );

  // pull filters config + values from Redux
  // const { filterToolGroup } = globalToolsConfig;
  const noise = globalStateValues.noise;
  const fill = globalStateValues.fill;

  const handleNoiseChange = (e) => {
    const value = parseInt(e.target.value);
    dispatch(setOption({ key: "noise", value }));
  };

  const handleFillChange = (e) => {
    const value = parseInt(e.target.value);
    dispatch(setOption({ key: "fill", value }));
  };

  // pull opacity config + value from Redux
  const { opacityToolGroup } = globalToolsConfig;
  const opacity = globalStateValues.opacity;

  const handleOpacityChange = (e) => {
    const value = parseFloat(e.target.value);
    dispatch(setOption({ key: "opacity", value }));
  };

  const volumeThreshold = globalStateValues.volumeThreshold;

  const handleVolumeThresholdChange = (e) => {
    const value = parseInt(e.target.value);
    dispatch(setOption({ key: "volumeThreshold", value }));
  };

  // pull mask selection-box config + values from Redux
  const { maskToolGroup } = globalToolsConfig;
  const maskOpacity = globalStateValues.maskOpacity;
  const maskVisible = globalStateValues.maskVisible;

  const handleMaskOpacityChange = (e) => {
    const value = parseFloat(e.target.value);
    dispatch(setOption({ key: "maskOpacity", value }));
  };

  const handleMaskVisibleToggle = () => {
    dispatch(setOption({ key: "maskVisible", value: !maskVisible }));
  };

  // Paints what Function, Shape, Noise and Fill will do inside the selection.
  const maskPreview = globalStateValues.maskPreview;

  const handleMaskPreviewToggle = () => {
    dispatch(setOption({ key: "maskPreview", value: !maskPreview }));
  };

  // The previously submitted mask's box. Its own tool group, because it ships
  // to more routes than the selection box does: the mask review route shows
  // the submitted mask without any selection to control.
  const { prevMaskToolGroup } = globalToolsConfig;
  const prevMaskOpacity = globalStateValues.prevMaskOpacity;
  const prevMaskVisible = globalStateValues.prevMaskVisible;
  const prevMaskAvailable = globalStateValues.prevMaskAvailable;

  const handlePrevMaskOpacityChange = (e) => {
    const value = parseFloat(e.target.value);
    dispatch(setOption({ key: "prevMaskOpacity", value }));
  };

  const handlePrevMaskVisibleToggle = () => {
    dispatch(setOption({ key: "prevMaskVisible", value: !prevMaskVisible }));
  };

  // pull decimate config + value from Redux
  const { decimateToolGroup } = globalToolsConfig;
  const decimate = globalStateValues.decimate;
  const persistent = globalStateValues.persistent;

  const handleDecimateChange = (e) => {
    console.log("Decimate input changed:", e.target.value);
    const value = parseInt(e.target.value) || 0;
    setAppliedDecimate(Math.max(value, 0));
  };

  const handleDecimateApply = () => {
    dispatch(setOption({ key: "decimate", value: appliedDecimate }));
    if (onApplyDecimate) {
      onApplyDecimate(appliedDecimate);
    }
  };

  const handleDecimateInputKeyDown = (event) => {
    if (event.key !== "Enter") {
      return;
    }
    event.preventDefault();
    handleDecimateApply();
  };

  // Escape hides the hover notice until the pointer comes back to the input
  const [isNoticeDismissed, setNoticeDismissed] = useState(false);

  useEffect(() => {
    const dismissOnEscape = (event) => {
      if (event.key === "Escape") {
        setNoticeDismissed(true);
      }
    };
    window.addEventListener("keydown", dismissOnEscape);
    return () => window.removeEventListener("keydown", dismissOnEscape);
  }, []);

  const handlePersistentToggle = () => {
    dispatch(setOption({ key: "persistent", value: !persistent }));
  };

  // const [selectedPreset, setSelectedPreset] = useState(preset3d);

  // The selection (scissors) button stays disabled until the image finishes
  // loading and its segmentation is active (AllowSegmentationDrawing fires).
  const [selectionReady, setSelectionReady] = useState(false);

  // The mouse tools this exam starts with (Settings defaults). Once per tool
  // group: each exam gets a new one, and the manager sets them up on it.
  const startTools = useMemo(
    () => examStartMouseTools(globalToolsConfig),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [toolGroup],
  );
  const manager = useToolsManager({
    toolGroup,
    toolGroup3d,
    defaultLeftClickMode: startTools.left,
    defaultRightClickMode: startTools.right,
    leftClickSetting: leftClickSettingFor(globalToolsConfig),
    renderingEngine,
  });
  const toolsConfigs = useToolsConfigs({ manager, selectionReady });
  const leftClickRef = useRef(globalStateValues.leftClick);
  leftClickRef.current = globalStateValues.leftClick;

  // The AllowSegmentationDrawing listener below is registered once on mount, so
  // it must reach the manager through a ref that every render refreshes rather
  // than closing over the mount-time `manager`. On IEC navigation the tool group
  // is destroyed and recreated: this panel remounts (keyed on iec) while
  // MaskIEC's toolGroup state still points at the old group, then re-renders
  // with the new one. A listener that captured `manager` at mount would keep
  // arming the scissors on the destroyed tool group, so the selection tool
  // silently fails to activate on the new image until the user clicks the
  // Selection button (which runs through the current render's manager).
  const managerRef = useRef(manager);
  managerRef.current = manager;

  useEffect(() => {
    // The left-click drawing tool stays disabled while the image loads (see
    // toolsManager). Each viewport fires "AllowSegmentationDrawing" once its
    // segmentation is active — the point drawing becomes safe. Enabling any
    // earlier throws "No active segmentation detected".
    const handler = (evt) => {
      // Before enabling the scissors, make sure the segmentation is active on
      // every 2D drawing pane — not just the one that fired — so drawing in any
      // pane can't hit "No active segmentation" while the others are still
      // finishing setup. Panes without the rep yet are skipped; they'll fire
      // their own event and re-run this handler once they're ready.
      const readySegmentationId = evt.detail?.segmentationId;
      // Cornerstone's panes only: a native pane draws on the page's
      // selection with no segmentation to make active.
      const started = cornerstoneIfStarted();
      if (readySegmentationId && started) {
        started.core
          .getRenderingEngines()[0]
          ?.getViewports()
          .forEach((vp) => {
            if (vp.id.startsWith("coronal3d")) return; // 3D pane: no drawing
            try {
              started.tools.segmentation.activeSegmentation.setActiveSegmentation(
                vp.id,
                readySegmentationId,
              );
            } catch {
              // Segmentation not represented in this viewport yet — ignore.
            }
          });
      }
      // The image is loaded and its segmentation is active, so the selection
      // (scissors) button is now safe to use — enable it.
      setSelectionReady(true);
      // A tool the curator picked while the image loaded stays picked.
      if (leftClickRef.current === Enums.LeftClickOptions.SELECTION) {
        managerRef.current.switchLeftClickMode(
          Enums.LeftClickOptions.SELECTION,
        );
      }
    };
    // Cornerstone's panes announce it on Cornerstone's own target, which
    // the engine's front listens to once Cornerstone is loaded.
    eventTarget.addEventListener("AllowSegmentationDrawing", handler);
    return () => {
      eventTarget.removeEventListener("AllowSegmentationDrawing", handler);
    };
  }, []);

  const handlePresetChange = (event) => {
    const newPreset = event.target.value;
    console.log("Selected Preset:", newPreset);
    // setSelectedPreset(newPreset);
    // Each preset starts as designed: slider values picked for one curve mean
    // something else on the next.
    dispatch(
      setOption({ key: "opacity", value: settingValue("volumeOpacity") }),
    );
    dispatch(
      setOption({
        key: "volumeThreshold",
        value: settingValue("volumeThreshold"),
      }),
    );
    onPresetChange(newPreset);
  };

  // The Simple layout keeps the tools marked `data-tools-extra` under its
  // More tools button (simpleLayout.css). They stay mounted, so their keys
  // work either way.
  const showsAllTools = useShowsAllTools();

  return (
    <>
      <div
        id="tools-panel"
        className="side-panel"
        data-curator-target="tools"
        data-all-tools={showsAllTools ? "" : undefined}
      >
        <h2 id="title">
          <MaterialIcon icon="tune" />
          <span>Tools</span>
        </h2>
        <div className="wrapper">
          {(globalToolsConfig.viewToolGroup.visible ||
            globalToolsConfig.leftClickToolGroup.visible ||
            globalToolsConfig.rightClickToolGroup.visible) && (
            <ToolsSection
              id="interaction"
              title="Interaction"
              label="Interaction tools"
            >
              {globalToolsConfig.viewToolGroup.visible && (
                <div data-curator-target="views">
                  <p className="tool-control-label">View mode</p>
                  <MaterialButtonSet
                    labels={TOOL_LABELS}
                    buttonConfig={toolsConfigs.viewGroupButtonConfig}
                    initialActiveButton={toTitleCase(globalStateValues.view)}
                  />
                </div>
              )}
              {globalToolsConfig.leftClickToolGroup.visible && (
                <div>
                  <p className="tool-control-label">
                    <span className="mouse-tool-label">Left mouse button</span>
                    <span className="touch-tool-label">One finger</span>
                  </p>
                  <MaterialButtonSet
                    labels={TOOL_LABELS}
                    buttonConfig={toolsConfigs.leftClickGroupButtonConfig}
                    initialActiveButton={toTitleCase(
                      globalStateValues.leftClick,
                    )}
                  />
                </div>
              )}
              {globalToolsConfig.rightClickToolGroup.visible && (
                <div data-tools-extra="">
                  <p className="tool-control-label">
                    <span className="mouse-tool-label">Right mouse button</span>
                    <span className="touch-tool-label">Two fingers</span>
                  </p>
                  <MaterialButtonSet
                    labels={TOOL_LABELS}
                    buttonConfig={toolsConfigs.rightClickGroupButtonConfig}
                    initialActiveButton={toTitleCase(
                      globalStateValues.rightClick,
                    )}
                  />
                  <p className="touch-tool-hint">
                    {globalStateValues.rightClick ===
                    Enums.RightClickOptions.ZOOM
                      ? "Pinch to zoom; drag with two fingers to move."
                      : "Drag with two fingers to move the image."}
                  </p>
                </div>
              )}
            </ToolsSection>
          )}
          {resetVisible && (
            <ViewResetControls
              manager={manager}
              selectionReady={selectionReady}
            />
          )}
          {children}
          {/* Mask before Display: on the mask pages it is the work in hand,
            and Display holds the settings a curator changes least. */}
          {(globalToolsConfig.functionToolGroup.visible ||
            globalToolsConfig.formToolGroup.visible ||
            maskToolGroup.visible ||
            prevMaskToolGroup.visible ||
            globalToolsConfig.filterToolGroup.visible) && (
            <ToolsSection id="mask" title="Mask" label="Mask settings">
              {globalToolsConfig.functionToolGroup.visible && (
                <div>
                  <p className="tool-control-label">Function</p>
                  <MaterialButtonSet
                    labels={TOOL_LABELS}
                    buttonConfig={toolsConfigs.functionGroupButtonConfig}
                    initialActiveButton={toTitleCase(
                      globalStateValues.function,
                    )}
                  />
                </div>
              )}
              {globalToolsConfig.formToolGroup.visible && (
                <div>
                  <p className="tool-control-label">Shape</p>
                  <MaterialButtonSet
                    labels={TOOL_LABELS}
                    buttonConfig={toolsConfigs.formGroupButtonConfig}
                    initialActiveButton={toTitleCase(globalStateValues.form)}
                  />
                </div>
              )}
              {maskToolGroup.visible &&
                globalToolsConfig.functionToolGroup.visible && (
                  <div
                    className="mask-control"
                    data-curator-target="mask-preview"
                  >
                    <p className="tool-control-label value-label">
                      Result preview
                      <span>{maskPreview ? "on" : "off"}</span>
                    </p>
                    <div className="mask-control-row">
                      <button
                        type="button"
                        title={
                          maskPreview
                            ? "Back to the green selection box"
                            : "Show what Accept will do inside the box. " +
                              "Mask's Noise and Fill look is approximate."
                        }
                        className={`mask-visibility-btn ${maskPreview ? "is-active" : ""}`}
                        aria-label="Result preview"
                        aria-pressed={maskPreview}
                        // A hidden box has nowhere to show the preview.
                        disabled={!maskVisible}
                        onClick={handleMaskPreviewToggle}
                      >
                        <MaterialIcon icon="preview" />
                      </button>
                      <span className="mask-preview-note">
                        {maskPreview
                          ? "Opacity below sets its strength"
                          : "Shows Function, Shape, Noise and Fill"}
                      </span>
                    </div>
                  </div>
                )}
              {maskToolGroup.visible && (
                <div
                  className="mask-control"
                  data-curator-target="mask-visibility"
                >
                  <p className="tool-control-label value-label">
                    Selection opacity
                    <span>
                      {maskVisible
                        ? `${Math.round(maskOpacity * 100)}%`
                        : "hidden"}
                    </span>
                  </p>
                  <div className="mask-control-row">
                    <button
                      type="button"
                      title={maskVisible ? "Hide mask" : "Show mask"}
                      className={`mask-visibility-btn ${maskVisible ? "is-active" : ""}`}
                      aria-label={maskVisible ? "Hide mask" : "Show mask"}
                      aria-pressed={maskVisible}
                      onClick={handleMaskVisibleToggle}
                    >
                      <MaterialIcon
                        icon={maskVisible ? "visibility" : "visibility_off"}
                      />
                    </button>
                    <input
                      type="range"
                      min={maskToolGroup.min}
                      max={maskToolGroup.max}
                      step={maskToolGroup.step}
                      value={maskOpacity}
                      // A hidden box can't show a change in opacity, so the slider is
                      // dead weight until it's shown again.
                      disabled={!maskVisible}
                      onChange={handleMaskOpacityChange}
                      aria-label="Mask opacity"
                    />
                  </div>
                </div>
              )}
              {/* Shown on every mask and mask-review exam, so the curator always has
            the control for this box in the same place — including on exams
            with nothing to show, where it reads "none" rather than
            disappearing and leaving them to wonder whether the exam has no
            submitted mask or the panel has no control for it. */}
              {prevMaskToolGroup.visible && (
                <div
                  className="mask-control prev-mask-control"
                  data-curator-target="mask-visibility"
                  data-tools-extra=""
                >
                  <p className="tool-control-label value-label">
                    Previous opacity
                    <span>
                      {!prevMaskAvailable
                        ? "none"
                        : prevMaskVisible
                          ? `${Math.round(prevMaskOpacity * 100)}%`
                          : "hidden"}
                    </span>
                  </p>
                  <div className="mask-control-row">
                    <button
                      type="button"
                      title={
                        !prevMaskAvailable
                          ? "This exam has no previous mask"
                          : prevMaskVisible
                            ? "Hide previous mask"
                            : "Show previous mask"
                      }
                      className={`mask-visibility-btn ${prevMaskVisible ? "is-active" : ""}`}
                      aria-label={
                        prevMaskVisible
                          ? "Hide previous mask"
                          : "Show previous mask"
                      }
                      aria-pressed={prevMaskVisible}
                      // Only the "there is no such mask" case disables the toggle;
                      // whenever the exam has one, hiding and showing it is the
                      // curator's call.
                      disabled={!prevMaskAvailable}
                      onClick={handlePrevMaskVisibleToggle}
                    >
                      <MaterialIcon
                        icon={prevMaskVisible ? "visibility" : "visibility_off"}
                      />
                    </button>
                    <input
                      type="range"
                      min={prevMaskToolGroup.min}
                      max={prevMaskToolGroup.max}
                      step={prevMaskToolGroup.step}
                      value={prevMaskOpacity}
                      disabled={!prevMaskAvailable || !prevMaskVisible}
                      onChange={handlePrevMaskOpacityChange}
                      aria-label="Previously submitted mask opacity"
                    />
                  </div>
                </div>
              )}
              {globalToolsConfig.filterToolGroup.visible && (
                <div className="mask-filters" data-tools-extra="">
                  <div className="noise-control">
                    <label
                      htmlFor="mask-noise"
                      className="tool-control-label value-label"
                    >
                      Noise <span>{noise}</span>
                    </label>
                    <input
                      type="range"
                      id="mask-noise"
                      min={0}
                      max={10}
                      step={1}
                      value={noise}
                      onChange={handleNoiseChange}
                    />
                  </div>
                  <div className="fill-control">
                    <label
                      htmlFor="mask-fill"
                      className="tool-control-label value-label"
                    >
                      Fill <span>{fill}</span>
                    </label>
                    <input
                      type="range"
                      id="mask-fill"
                      min={0}
                      max={10}
                      step={1}
                      value={fill}
                      onChange={handleFillChange}
                    />
                  </div>
                </div>
              )}
            </ToolsSection>
          )}
          {(decimateToolGroup.visible ||
            globalToolsConfig.presetToolGroup.visible ||
            opacityToolGroup.visible) && (
            <ToolsSection
              id="display"
              title="Display"
              label="Display settings"
              data-tools-extra=""
            >
              {decimateToolGroup.visible && (
                <div
                  className="decimate-control"
                  data-curator-target="decimation"
                >
                  <label
                    htmlFor="decimate-input"
                    className="tool-control-label"
                  >
                    Decimation
                  </label>
                  <div
                    className={`decimate-control-row ${isNoticeDismissed ? "is-notice-dismissed" : ""}`}
                  >
                    <input
                      type="text"
                      id="decimate-input"
                      inputMode="numeric"
                      value={appliedDecimate}
                      onChange={handleDecimateChange}
                      onKeyDown={handleDecimateInputKeyDown}
                      onMouseEnter={() => setNoticeDismissed(false)}
                      className={`decimate-input ${decimate > 0 ? "is-decimating" : ""}`}
                      placeholder="300"
                    />
                    {/* Shown under the row only while the input is hovered */}
                    <DecimationNotice frameCounts={frameCounts} />
                    <button
                      type="button"
                      title="Persistent"
                      className={`decimate-action-btn persistent-btn ${persistent ? "is-active" : ""}`}
                      aria-label="Persistent"
                      aria-pressed={persistent}
                      onClick={handlePersistentToggle}
                    >
                      <span className="decimate-btn-icon">✓</span>
                      <span className="decimate-tooltip">Persistent</span>
                    </button>
                    <button
                      type="button"
                      title="Refresh"
                      className="decimate-action-btn refresh-btn"
                      aria-label="Refresh"
                      onClick={handleDecimateApply}
                    >
                      <span className="decimate-btn-icon">↻</span>
                      <span className="decimate-tooltip">Refresh</span>
                    </button>
                  </div>
                </div>
              )}
              {globalToolsConfig.presetToolGroup.visible && (
                <div>
                  <label htmlFor="preset-select" className="tool-control-label">
                    Rendering preset
                  </label>
                  <div className="preset-dropdown-container">
                    {/* <label htmlFor="preset-select">Preset:</label> */}
                    <select
                      id="preset-select"
                      value={preset3d ?? ""}
                      onChange={handlePresetChange}
                      className="preset-select"
                    >
                      {presets.map((preset) => (
                        <option key={preset} value={preset}>
                          {preset}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
              {opacityToolGroup.visible && (
                <div className="opacity-control">
                  <label
                    htmlFor="volume-opacity"
                    className="tool-control-label value-label"
                  >
                    Volume opacity <span>{Math.round(opacity * 100)}%</span>
                  </label>
                  <input
                    type="range"
                    id="volume-opacity"
                    min={opacityToolGroup.min}
                    max={opacityToolGroup.max}
                    step={opacityToolGroup.step}
                    value={opacity}
                    onChange={handleOpacityChange}
                  />
                </div>
              )}
              {opacityToolGroup.visible && (
                <div className="opacity-control">
                  <label
                    htmlFor="volume-threshold"
                    className="tool-control-label value-label"
                  >
                    Threshold
                    <span>
                      {volumeThreshold <= THRESHOLD_OFF
                        ? "Off"
                        : volumeThreshold}
                    </span>
                  </label>
                  <input
                    id="volume-threshold"
                    type="range"
                    min={THRESHOLD_OFF}
                    max={THRESHOLD_MAX}
                    step={THRESHOLD_STEP}
                    value={volumeThreshold}
                    onChange={handleVolumeThresholdChange}
                  />
                </div>
              )}
            </ToolsSection>
          )}
          <MoreToolsToggle />
        </div>
      </div>
      {/* Its own card, but in Tools' dock frame, so it stays under Tools
        wherever Tools is moved and is never moved on its own. */}
      <div className="side-panel app-version-panel">
        <AppVersion />
      </div>
    </>
  );
}
