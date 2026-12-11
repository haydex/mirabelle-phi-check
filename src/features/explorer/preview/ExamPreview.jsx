import React, { useEffect, useMemo, useRef, useState } from "react";

import MaterialIcon from "@/components/MaterialIcon";
import { shortcutProps, useShortcut } from "@/features/shortcuts";
import { describeError } from "@/lib/describeError";
import { getCachedThumbnail } from "@/lib/iecExplorerData";

import Segmented from "../Segmented";
import {
  PreviewError,
  filledSliceFor,
  loadPreviewVolume,
  releasePreviewDownloads,
} from "./previewVolume";
import { PALETTES, createVolumeRenderer } from "./volumeRenderer";

import "./ExamPreview.css";

// An exam is loaded once it has stayed chosen this long, so arrowing along
// the grid doesn't start a download for every tile passed.
const DWELL_MS = 320;
// The picture follows arriving slices at most this often.
const REDRAW_MS = 140;

const PREFERENCES_KEY = "mirabelle.explorerPreview";
const DEFAULT_PREFERENCES = {
  view: "3d",
  look: "auto",
  palette: "natural",
  turning: false,
  // A CT's threshold holds from one CT to the next (the units are the same);
  // null until the curator sets one. Both are shares of the slider's range.
  ctThreshold: null,
  brightness: 0.5,
};

const isShare = (value) => Number.isFinite(value) && value >= 0 && value <= 1;

// CT thresholds, as shares of its fixed range (-1024 to 2048 HU).
const CT_SKIN = 0.236; // about -300 HU
const CT_BONE = 0.415; // about 250 HU
const STEPS = 1000;

function readPreferences() {
  try {
    const stored = JSON.parse(localStorage.getItem(PREFERENCES_KEY) ?? "{}");
    const preferences = { ...DEFAULT_PREFERENCES, ...stored };
    if (preferences.ctThreshold !== null && !isShare(preferences.ctThreshold)) {
      preferences.ctThreshold = DEFAULT_PREFERENCES.ctThreshold;
    }
    if (!isShare(preferences.brightness)) {
      preferences.brightness = DEFAULT_PREFERENCES.brightness;
    }
    return preferences;
  } catch (error) {
    console.warn(
      "[ExamPreview] couldn't read the saved choices:",
      describeError(error),
    );
    return DEFAULT_PREFERENCES;
  }
}

function writePreferences(preferences) {
  try {
    localStorage.setItem(PREFERENCES_KEY, JSON.stringify(preferences));
  } catch (error) {
    // Private mode or a full quota: the choices just last this visit.
    console.warn(
      "[ExamPreview] couldn't save the choices:",
      describeError(error),
    );
  }
}

/**
 * Where a copy's values split into background and body: Otsu's threshold
 * over what has arrived, as a share of the copy's range.
 */
function bodyThreshold(volume) {
  const BINS = 64;
  const bins = new Float64Array(BINS);
  const [low, high] = volume.range;
  const perBin = (BINS - 1) / (high - low || 1);
  const [width, height] = volume.size;
  const sliceLength = width * height;
  let count = 0;
  volume.filled.forEach((arrived, slice) => {
    if (!arrived) return;
    const end = (slice + 1) * sliceLength;
    for (let index = slice * sliceLength; index < end; index += 1) {
      const bin = Math.round((volume.values[index] - low) * perBin);
      bins[Math.min(BINS - 1, Math.max(0, bin))] += 1;
      count += 1;
    }
  });
  if (count === 0) return 0.3;
  let total = 0;
  bins.forEach((amount, bin) => {
    total += amount * bin;
  });
  let best = 0;
  let bestSpread = -1;
  let below = 0;
  let belowSum = 0;
  for (let bin = 0; bin < BINS - 1; bin += 1) {
    below += bins[bin];
    belowSum += bins[bin] * bin;
    const above = count - below;
    if (below === 0 || above === 0) continue;
    const gap = belowSum / below - (total - belowSum) / above;
    const spread = below * above * gap * gap;
    if (spread > bestSpread) {
      bestSpread = spread;
      best = bin;
    }
  }
  return Math.min(0.7, Math.max(0.08, (best + 0.5) / BINS));
}

function startingThreshold(volume) {
  return volume.modality === "CT" ? CT_SKIN : bodyThreshold(volume);
}

// A projection suits scans whose bright spots are the point.
function lookFor(preference, volume) {
  if (preference !== "auto") return preference;
  return ["PT", "NM"].includes(volume?.modality) ? "mip" : "surface";
}

function thresholdWords(volume, share) {
  if (volume?.modality !== "CT") return `${Math.round(share * 100)}%`;
  const [low, high] = volume.range;
  return `${Math.round(low + share * (high - low))} HU`;
}

/**
 * The chosen exam's preview copy as it loads: `{ volume, version, failure,
 * loading }`. `volume` is the same object throughout, filling in; `version`
 * changes each time it has more to show.
 */
function usePreviewVolume(kind, id) {
  const [state, setState] = useState({
    volume: null,
    version: 0,
    failure: null,
    loading: false,
  });

  useEffect(() => {
    if (!id) {
      setState({ volume: null, version: 0, failure: null, loading: false });
      return undefined;
    }
    const stop = new AbortController();
    let pending = null;
    let timer = null;
    setState({ volume: null, version: 0, failure: null, loading: true });

    const show = () => {
      timer = null;
      const volume = pending;
      setState((previous) => ({
        volume,
        version: previous.version + 1,
        failure: null,
        loading: !volume.done,
      }));
    };
    const onProgress = (volume) => {
      pending = volume;
      if (volume.done) {
        clearTimeout(timer);
        show();
      } else if (timer === null) {
        timer = setTimeout(show, REDRAW_MS);
      }
    };
    const dwell = setTimeout(() => {
      loadPreviewVolume(kind, id, { signal: stop.signal, onProgress }).catch(
        (error) => {
          if (stop.signal.aborted) return;
          console.warn(
            `[ExamPreview] no preview for ${id}:`,
            describeError(error),
          );
          setState((previous) => ({
            ...previous,
            loading: false,
            // Only a PreviewError's words are safe to show.
            failure:
              error instanceof PreviewError
                ? error.message
                : "It couldn't be loaded",
          }));
        },
      );
    }, DWELL_MS);

    return () => {
      clearTimeout(dwell);
      clearTimeout(timer);
      stop.abort();
    };
  }, [kind, id]);

  return state;
}

/**
 * The 3D picture, for as long as `shown`. Returns the canvas's ref, the
 * renderer (null until made), the patient direction at each edge, and
 * whether the browser refused a WebGL context.
 */
function useVolumeRenderer(shown) {
  const canvasRef = useRef(null);
  const [renderer, setRenderer] = useState(null);
  const [edges, setEdges] = useState(null);
  const [refused, setRefused] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!shown || !canvas) return undefined;
    let made = null;
    try {
      made = createVolumeRenderer(canvas, { onOrientation: setEdges });
    } catch (error) {
      console.warn(
        "[ExamPreview] no 3D in this browser:",
        describeError(error),
      );
      setRefused(true);
      return undefined;
    }
    const sizes = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      made.resize(Math.round(width), Math.round(height));
    });
    sizes.observe(canvas.parentElement);
    setRenderer(made);
    return () => {
      sizes.disconnect();
      made.dispose();
      setRenderer(null);
      setEdges(null);
    };
  }, [shown]);

  return { canvasRef, renderer, edges, refused };
}

function EdgeLetters({ edges }) {
  if (!edges) return null;
  return ["left", "right", "top", "bottom"].map((edge) => (
    <span
      key={edge}
      className={`exam-preview__edge is-${edge}`}
      aria-hidden="true"
    >
      {edges[edge]}
    </span>
  ));
}

/**
 * A button over the picture's corner, as the viewer's panes have.
 */
function StageButton({ icon, label, pressed, onClick, shortcut }) {
  return (
    <button
      type="button"
      className="exam-preview__corner-button"
      aria-label={label}
      aria-pressed={pressed}
      onClick={onClick}
      {...(shortcut ? shortcutProps(shortcut) : {})}
    >
      <MaterialIcon icon={icon} />
    </button>
  );
}

/**
 * The Explorer's preview of the chosen exam: a 3D picture to turn and zoom,
 * or its slices to leaf through, made from a reduced copy of the exam
 * (previewVolume.js) so it comes up in seconds. It only looks: opening the
 * exam in its viewer is the button under it, or Enter.
 *
 * @param {object} props
 * @param {string} props.kind the list's name in lib/iecExplorerData
 * @param {string | null} props.id the chosen exam, or null
 * @param {boolean | undefined} props.volumetric what the exam's details say
 *   it is: false for a stack of separate images, which has no 3D view
 * @param {boolean} props.expanded whether the preview has the wide column
 * @param {() => void} props.onToggleExpanded
 * @param {() => void} props.onClose closes the preview
 */
export default function ExamPreview({
  kind,
  id,
  volumetric,
  expanded,
  onToggleExpanded,
  onClose,
}) {
  const [preferences, setPreferences] = useState(readPreferences);
  const choose = (changes) =>
    setPreferences((previous) => {
      const next = { ...previous, ...changes };
      writePreferences(next);
      return next;
    });

  const { volume, version, failure, loading } = usePreviewVolume(kind, id);
  // The threshold the curator set, by the scale it is on: a CT's holds from
  // one CT to the next, and is kept with the other choices; anything else's
  // is its own.
  const { ctThreshold, brightness } = preferences;
  const setCtThreshold = (value) => choose({ ctThreshold: value });
  const setBrightness = (value) => choose({ brightness: value });
  const [ownThreshold, setOwnThreshold] = useState(null);
  const [slice, setSlice] = useState(null);
  useEffect(() => {
    setOwnThreshold(null);
    setSlice(null);
  }, [kind, id]);
  useEffect(() => releasePreviewDownloads, []);

  const isCt = volume?.modality === "CT";
  // Worked out again as slices arrive, until the curator sets one.
  const suggestedThreshold = useMemo(
    () => (volume ? startingThreshold(volume) : 0.3),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [volume, version],
  );
  const threshold = (isCt ? ctThreshold : ownThreshold) ?? suggestedThreshold;
  const setThreshold = isCt ? setCtThreshold : setOwnThreshold;

  // A stack of separate images, or a browser without WebGL, leafs through
  // slices only. Until the copy says otherwise, the details' word is taken.
  const solid = volume ? volume.isSolid || !volume.done : volumetric !== false;
  const wants3d = preferences.view === "3d" && solid && volumetric !== false;
  const { canvasRef, renderer, edges, refused } = useVolumeRenderer(
    wants3d && Boolean(id),
  );
  const can3d = solid && volumetric !== false && !refused;
  const view = wants3d && !refused ? "3d" : "slices";
  const look = lookFor(preferences.look, volume);

  useEffect(() => {
    if (!renderer) return;
    if (volume?.isSolid) renderer.setVolume(volume);
    else renderer.clear();
    // `version` says the same volume has more slices in.
  }, [renderer, volume, version]);
  useEffect(() => {
    renderer?.setStyle({
      mode: look,
      threshold,
      brightness,
      palette: preferences.palette,
    });
  }, [renderer, look, threshold, brightness, preferences.palette]);
  useEffect(() => {
    renderer?.setAutoRotate(preferences.turning);
  }, [renderer, preferences.turning]);

  const depth = volume?.size[2] ?? 0;
  const chosenSlice = Math.min(
    Math.max(0, depth - 1),
    slice ?? Math.floor(depth / 2),
  );
  const shownSlice = volume ? filledSliceFor(volume.filled, chosenSlice) : -1;
  const stepSlice = (by) => {
    if (depth < 2) return false;
    setSlice(Math.min(depth - 1, Math.max(0, chosenSlice + by)));
    return undefined;
  };

  // The wheel leafs through slices. (In 3D it is the renderer's zoom.)
  const stageRef = useRef(null);
  const stepSliceRef = useRef(stepSlice);
  stepSliceRef.current = stepSlice;
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || view !== "slices") return undefined;
    const onWheel = (event) => {
      if (stepSliceRef.current(event.deltaY > 0 ? 1 : -1) === false) return;
      event.preventDefault();
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [view]);

  const hasExam = Boolean(id);
  const toggleView = () => {
    if (!can3d) return false;
    choose({ view: view === "3d" ? "slices" : "3d" });
    return view === "3d" ? "Slices" : "3D";
  };
  const toggleLook = () => {
    choose({ look: look === "surface" ? "mip" : "surface" });
    return look === "surface" ? "Projection" : "Surface";
  };
  const nextPalette = () => {
    const names = Object.keys(PALETTES);
    const next = names[(names.indexOf(preferences.palette) + 1) % names.length];
    choose({ palette: next });
    return `${PALETTES[next].label} colours`;
  };
  const toggleTurning = () => {
    choose({ turning: !preferences.turning });
    return preferences.turning ? "Turning stopped" : "Turning";
  };
  const resetView = () => {
    renderer?.resetView();
    return "View reset";
  };
  const in3d = hasExam && view === "3d";
  useShortcut("explorer.previewMode", toggleView, { enabled: hasExam });
  useShortcut("explorer.previewLook", toggleLook, { enabled: in3d });
  useShortcut("explorer.previewColours", nextPalette, { enabled: in3d });
  useShortcut("explorer.previewTurn", toggleTurning, { enabled: in3d });
  useShortcut("explorer.previewReset", resetView, { enabled: in3d });
  useShortcut("explorer.previewExpand", () => onToggleExpanded(), {
    enabled: hasExam,
  });
  useShortcut("explorer.sliceBack", () => stepSlice(-1), {
    enabled: hasExam && view === "slices",
  });
  useShortcut("explorer.sliceOn", () => stepSlice(1), {
    enabled: hasExam && view === "slices",
  });

  const poster = hasExam ? getCachedThumbnail(kind, id) : null;
  const picture = shownSlice >= 0 ? volume.pictures[shownSlice] : null;
  const drawn3d = view === "3d" && volume?.isSolid;
  const arrivedShare = volume ? volume.arrived / (depth || 1) : 0;
  const palette = PALETTES[preferences.palette] ?? PALETTES.natural;

  const sliceSlider = (
    <div className="exam-preview__slider">
      <span>Slice</span>
      <input
        type="range"
        className="slider-input"
        aria-label="Slice"
        min={0}
        max={Math.max(0, depth - 1)}
        value={chosenSlice}
        disabled={depth < 2}
        onChange={(event) => setSlice(Number(event.target.value))}
      />
      <output>{depth > 0 ? `${chosenSlice + 1} / ${depth}` : "–"}</output>
    </div>
  );
  const thresholdSlider = (
    <div className="exam-preview__slider">
      {isCt ? (
        <span className="exam-preview__presets">
          <button
            type="button"
            className={Math.abs(threshold - CT_SKIN) < 0.01 ? "is-active" : ""}
            title="Show the skin surface"
            onClick={() => setCtThreshold(CT_SKIN)}
          >
            Skin
          </button>
          <button
            type="button"
            className={Math.abs(threshold - CT_BONE) < 0.01 ? "is-active" : ""}
            title="Show the bones"
            onClick={() => setCtThreshold(CT_BONE)}
          >
            Bone
          </button>
        </span>
      ) : (
        <span>Threshold</span>
      )}
      <input
        type="range"
        className="slider-input"
        aria-label="Threshold"
        min={0}
        max={STEPS}
        value={Math.round(threshold * STEPS)}
        onChange={(event) => setThreshold(Number(event.target.value) / STEPS)}
      />
      <output>{thresholdWords(volume, threshold)}</output>
    </div>
  );
  const brightnessSlider = (
    <div className="exam-preview__slider">
      <span>Brightness</span>
      <input
        type="range"
        className="slider-input"
        aria-label="Brightness"
        min={0}
        max={STEPS}
        value={Math.round(brightness * STEPS)}
        onChange={(event) => setBrightness(Number(event.target.value) / STEPS)}
      />
      <output>{Math.round(brightness * 100)}%</output>
    </div>
  );

  return (
    <div
      id="explorer-preview"
      className={`exam-preview is-${view}`}
      data-view={view}
    >
      <div className="exam-preview__stage" ref={stageRef}>
        {wants3d && !refused && hasExam && (
          <canvas
            ref={canvasRef}
            className="exam-preview__canvas"
            hidden={!drawn3d}
            aria-label="The exam in 3D. Drag to turn it, scroll to zoom."
          />
        )}
        {view === "slices" && picture && (
          <img
            className="exam-preview__slice"
            src={picture}
            alt=""
            draggable={false}
          />
        )}
        {hasExam && !drawn3d && !(view === "slices" && picture) && poster && (
          <img
            className="exam-preview__poster"
            src={poster}
            alt=""
            draggable={false}
          />
        )}
        {drawn3d && <EdgeLetters edges={edges} />}
        {hasExam && volume && (
          <span className="exam-preview__badge">
            {view === "3d"
              ? look === "mip"
                ? "MIP"
                : "Surface"
              : `${volume.frameNumbers[shownSlice] ?? "–"} / ${volume.totalFrames}`}
          </span>
        )}
        <div className="exam-preview__corner">
          {view === "3d" && (
            <>
              <StageButton
                icon="360"
                label="Turn by itself"
                pressed={preferences.turning}
                onClick={() => choose({ turning: !preferences.turning })}
                shortcut="explorer.previewTurn"
              />
              <StageButton
                icon="restart_alt"
                label="Reset the view"
                onClick={resetView}
                shortcut="explorer.previewReset"
              />
              <button
                type="button"
                className="exam-preview__corner-button exam-preview__palette"
                style={{ "--swatch": palette.tint }}
                aria-label={`Colours: ${palette.label}`}
                onClick={nextPalette}
                {...shortcutProps("explorer.previewColours")}
              >
                <span aria-hidden="true" />
              </button>
            </>
          )}
          <StageButton
            icon={expanded ? "close_fullscreen" : "open_in_full"}
            label={expanded ? "Smaller preview" : "Larger preview"}
            pressed={expanded}
            onClick={onToggleExpanded}
            shortcut="explorer.previewExpand"
          />
          <StageButton
            icon="close"
            label="Close the preview"
            onClick={onClose}
            shortcut="panel.right"
          />
        </div>
        {hasExam && loading && (
          <span className="exam-preview__progress" aria-hidden="true">
            <span style={{ width: `${Math.max(4, arrivedShare * 100)}%` }} />
          </span>
        )}
        {hasExam && failure && !volume && (
          <p className="exam-preview__note">
            <MaterialIcon icon="hide_image" />
            No preview: {failure}.
          </p>
        )}
      </div>

      {hasExam && (
        <div className="exam-preview__controls">
          <Segmented
            label="Preview"
            items={[
              {
                id: "3d",
                label: "3D",
                icon: "view_in_ar",
                active: view === "3d",
                disabled: !can3d,
                title: can3d
                  ? "Turn it around in 3D"
                  : "No 3D view: these are separate images, not a volume",
                onClick: () => choose({ view: "3d" }),
                shortcut: "explorer.previewMode",
              },
              {
                id: "slices",
                label: "Slices",
                icon: "layers",
                active: view === "slices",
                title: "Leaf through its slices",
                onClick: () => choose({ view: "slices" }),
                shortcut: "explorer.previewMode",
              },
            ]}
          />
          {view === "3d" && (
            <Segmented
              label="3D look"
              items={[
                {
                  id: "surface",
                  label: "Surface",
                  active: look === "surface",
                  title: "A shaded surface where values reach the threshold",
                  onClick: () => choose({ look: "surface" }),
                  shortcut: "explorer.previewLook",
                },
                {
                  id: "mip",
                  label: "MIP",
                  active: look === "mip",
                  title:
                    "Maximum intensity projection: the brightest value along each line of sight",
                  onClick: () => choose({ look: "mip" }),
                  shortcut: "explorer.previewLook",
                },
              ]}
            />
          )}
        </div>
      )}
      {hasExam &&
        (view === "slices"
          ? sliceSlider
          : look === "surface"
            ? thresholdSlider
            : brightnessSlider)}
    </div>
  );
}
