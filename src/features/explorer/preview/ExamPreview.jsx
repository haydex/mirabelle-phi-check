import React, { useEffect, useMemo, useRef, useState } from "react";

import MaterialIcon from "@/components/MaterialIcon";
import RendererTag, { RENDERERS } from "@/components/RendererTag";
import { useNativeEngineChoice } from "@/features/settings/settingsStore";
import { shortcutProps, useShortcut } from "@/features/shortcuts";
import { describeError } from "@/lib/describeError";
import { getCachedThumbnail } from "@/lib/iecExplorerData";

import Segmented from "../Segmented";
import { MIDDLE, viewsOf, voxelAt, voxelMiddle } from "./planeGeometry";
import { MARK_LOOKS, usePreviewMarks } from "./previewMarks";
import { releaseSegments, useSegLabels, useSegPlan } from "./previewSegments";
import PreviewPlanes from "./PreviewPlanes";
import { createPreviewRenderer } from "./previewRenderer";
import { PALETTES } from "./previewScene";
import {
  PreviewError,
  SHARP,
  filledSliceFor,
  loadPreviewVolume,
  peekPreviewVolume,
  releasePreviewDownloads,
  sharperCopyHelps,
} from "./previewVolume";

// The renderer tag's colours (RendererTag), as on the viewer's panes.
import "@/components/ViewportLabel.css";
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
  // The kinds of box the curator hid (previewMarks.js MARK_LOOKS).
  hiddenMarks: [],
};

const isShare = (value) => Number.isFinite(value) && value >= 0 && value <= 1;
const isMarkKind = (kind) => Object.hasOwn(MARK_LOOKS, kind);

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
    const { hiddenMarks } = preferences;
    if (!Array.isArray(hiddenMarks) || !hiddenMarks.every(isMarkKind)) {
      preferences.hiddenMarks = DEFAULT_PREFERENCES.hiddenMarks;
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

/**
 * How a copy is drawn in 3D away from the preview (a card turning under the
 * pointer, CardHover3D): with the preview's own look, colours, brightness
 * and CT threshold, so the two match.
 */
export function previewStyleFor(volume) {
  const preferences = readPreferences();
  const isCt = volume.modality === "CT";
  return {
    mode: lookFor(preferences.look, volume),
    threshold:
      (isCt ? preferences.ctThreshold : null) ?? startingThreshold(volume),
    brightness: preferences.brightness,
    palette: preferences.palette,
  };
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
    // A copy kept from an earlier look shows at once, without the dwell.
    const kept = peekPreviewVolume(kind, id);
    if (kept) {
      setState({ volume: kept, version: 1, failure: null, loading: false });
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

// How often the sharpening bar moves.
const SHARPENING_MS = 400;
const NOT_SHARP = { volume: null, version: 0, share: null };

/**
 * A DICOM volume's sharper copy, made once its quick copy is complete and
 * only when it would show more: `{ volume, version, share }`. `volume` stays
 * null until the copy is whole (half a sharp copy looks coarser than the
 * quick one), and `share` says how far it has got meanwhile (null when no
 * copy is being made).
 */
function useSharpVolume(kind, id, quick) {
  const [state, setState] = useState(NOT_SHARP);
  const wanted = Boolean(
    quick?.done && quick.isSolid && sharperCopyHelps(quick),
  );

  useEffect(() => {
    setState(NOT_SHARP);
    if (!wanted || !id) return undefined;
    const stop = new AbortController();
    let timer = null;
    let pending = null;
    const showShare = () => {
      timer = null;
      const share = pending.arrived / pending.size[2];
      setState((previous) => ({ ...previous, share }));
    };
    setState({ ...NOT_SHARP, share: 0 });
    loadPreviewVolume(kind, id, {
      signal: stop.signal,
      detail: SHARP,
      onProgress: (sharp) => {
        pending = sharp;
        if (!sharp.done) {
          if (timer === null) timer = setTimeout(showShare, SHARPENING_MS);
          return;
        }
        clearTimeout(timer);
        // The quick copy's scale, so a threshold set on it means the same.
        sharp.range = quick.range;
        setState((previous) => ({
          volume: sharp,
          version: previous.version + 1,
          share: null,
        }));
      },
    }).catch((error) => {
      if (stop.signal.aborted) return;
      // The quick copy stays: it is only less sharp.
      console.warn(
        `[ExamPreview] no sharper copy of ${id}:`,
        describeError(error),
      );
      setState(NOT_SHARP);
    });
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
    // `quick` is read once it is complete, which `wanted` says.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, id, wanted]);

  return state;
}

/**
 * The 3D picture, for as long as `shown`, drawn by the renderer Settings >
 * Viewing > Viewer names (previewRenderer.js), and made again when that
 * changes. Returns the ref of the element it draws in, the renderer (null
 * until made), which renderer it is, the patient direction at each edge,
 * and whether it couldn't start.
 */
function useVolumeRenderer(shown) {
  const hostRef = useRef(null);
  const native = useNativeEngineChoice();
  const engine = native ? RENDERERS.NATIVE : RENDERERS.CORNERSTONE;
  const [renderer, setRenderer] = useState(null);
  const [edges, setEdges] = useState(null);
  // Which renderer couldn't start: the other one is tried when the setting
  // changes, since its host is drawn again in the same render.
  const [refusedBy, setRefusedBy] = useState(null);
  const refused = refusedBy === engine;

  useEffect(() => {
    const host = hostRef.current;
    if (!shown || !host) return undefined;
    let made = null;
    let cancelled = false;
    createPreviewRenderer(host, { native, onOrientation: setEdges }).then(
      (renderer) => {
        if (cancelled) {
          renderer.dispose();
          return;
        }
        made = renderer;
        setRenderer(renderer);
      },
      (error) => {
        if (cancelled) return;
        console.warn("[ExamPreview] no 3D here:", describeError(error));
        setRefusedBy(native ? RENDERERS.NATIVE : RENDERERS.CORNERSTONE);
      },
    );
    return () => {
      cancelled = true;
      made?.dispose();
      setRenderer(null);
      setEdges(null);
    };
  }, [shown, native]);

  return { hostRef, renderer, engine, edges, refused };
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
 * The kinds of box over the exam, each with its colour, as buttons that hide
 * or show that kind in the flat views and the 3D.
 */
function MarkLegend({ marks, hidden, onFlip }) {
  const firstOfKind = new Map();
  marks.forEach((mark) => {
    if (!firstOfKind.has(mark.kind)) firstOfKind.set(mark.kind, mark);
  });
  if (firstOfKind.size === 0) return null;
  return (
    <div className="exam-preview__legend" role="group" aria-label="Boxes shown">
      {[...firstOfKind.values()].map((mark) => {
        const shown = !hidden.includes(mark.kind);
        return (
          <button
            key={mark.kind}
            type="button"
            className={`exam-preview__legend-item${
              mark.dashed ? " is-dashed" : ""
            }`}
            style={{ "--mark-color": mark.color }}
            aria-pressed={shown}
            title={`${shown ? "Hide" : "Show"}: ${mark.label}`}
            onClick={() => onFlip(mark.kind)}
          >
            <span className="exam-preview__swatch" aria-hidden="true" />
            {mark.label}
          </button>
        );
      })}
    </div>
  );
}

// The legend's entry for a SEG's segments, in the first one's colour. The
// SEG's own names for them are left out: they are free text.
function segmentsLegendEntry(segments) {
  const count = segments.colors.length;
  const [red, green, blue] = segments.colors[0].map((channel) =>
    Math.round(channel * 255),
  );
  return {
    kind: "segments",
    ...MARK_LOOKS.segments,
    label: count === 1 ? "Segment" : `Segments (${count})`,
    color: `rgb(${red}, ${green}, ${blue})`,
  };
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
 * @param {string | null | undefined} props.modality what the exam's details
 *   say it is: a SEG is shown over the images it was drawn on
 * @param {React.ReactNode} [props.children] what floats over the picture's
 *   foot, such as the exam's PHI signs
 *
 * Its size and closing are the floating window's (FloatingPreview).
 */
export default function ExamPreview({
  kind,
  id,
  volumetric: examVolumetric,
  modality,
  children,
}) {
  const [preferences, setPreferences] = useState(readPreferences);
  const choose = (changes) =>
    setPreferences((previous) => {
      const next = { ...previous, ...changes };
      writePreferences(next);
      return next;
    });

  // A SEG exam shows the images it was drawn on, with its segments over them.
  const plan = useSegPlan(kind, id, modality, DWELL_MS);
  const imagesId = plan.imagesId;
  const ownImages = imagesId === id;
  // A SEG's own details don't say what its images are.
  const volumetric = ownImages ? examVolumetric : undefined;
  const shown = usePreviewVolume(kind, imagesId);
  const { volume, version, failure } = shown;
  const loading = shown.loading || plan.waiting;
  const sharp = useSharpVolume(kind, imagesId, volume);
  // What the 3D and the flat views draw: the sharper copy once it is whole.
  // The Slices view keeps the quick copy, which has the slices' pictures.
  const drawn = sharp.volume ?? volume;
  const drawnVersion = sharp.volume ? `sharp ${sharp.version}` : version;
  // The threshold the curator set, by the scale it is on: a CT's holds from
  // one CT to the next, and is kept with the other choices; anything else's
  // is its own.
  const { ctThreshold, brightness } = preferences;
  const setCtThreshold = (value) => choose({ ctThreshold: value });
  const setBrightness = (value) => choose({ brightness: value });
  const [ownThreshold, setOwnThreshold] = useState(null);
  // The point the flat views cut through, as shares of each voxel axis. Its
  // depth is also the slice the Slices view shows.
  const [cursor, setCursor] = useState(MIDDLE);
  useEffect(() => {
    setOwnThreshold(null);
    setCursor(MIDDLE);
  }, [kind, id]);
  useEffect(
    () => () => {
      releasePreviewDownloads();
      releaseSegments();
    },
    [],
  );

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
  const { hostRef, renderer, engine, edges, refused } = useVolumeRenderer(
    wants3d && Boolean(id),
  );
  const can3d = solid && volumetric !== false && !refused;
  const view = wants3d && !refused ? "3d" : "slices";
  const look = lookFor(preferences.look, volume);

  useEffect(() => {
    if (!renderer) return;
    if (drawn?.isSolid) {
      renderer.setVolume(drawn, { sameScan: drawn === sharp.volume });
    } else {
      renderer.clear();
    }
    // `drawnVersion` says the same copy has more slices in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [renderer, drawn, drawnVersion]);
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
  const chosenSlice = depth > 0 ? voxelAt(cursor[2], depth) : 0;
  const shownSlice = volume ? filledSliceFor(volume.filled, chosenSlice) : -1;
  const setSlice = (index) =>
    setCursor((previous) => {
      const next = [...previous];
      next[2] = voxelMiddle(index, depth);
      return next;
    });
  const stepSlice = (by) => {
    if (depth < 2) return false;
    setSlice(Math.min(depth - 1, Math.max(0, chosenSlice + by)));
    return undefined;
  };

  // The three flat views, for a scan whose slices stack into a solid. Their
  // axes settle as slices arrive.
  const views = useMemo(
    () => (drawn?.isSolid ? viewsOf(drawn) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [drawn, drawnVersion],
  );
  const showPlanes = Boolean(views) && volumetric !== false;
  // The boxes over the exam, less the kinds the curator hid. A SEG's are its
  // own, not its images', so none are drawn over them.
  const allMarks = usePreviewMarks(
    kind,
    ownImages ? id : null,
    drawn,
    drawnVersion,
    DWELL_MS,
  );
  const segments = useSegLabels(plan.segId, drawn, drawnVersion);
  const shownSegments = preferences.hiddenMarks.includes("segments")
    ? null
    : segments;
  const legendMarks = segments
    ? [...allMarks, segmentsLegendEntry(segments)]
    : allMarks;
  const hiddenKey = preferences.hiddenMarks.join(" ");
  const marks = useMemo(
    () =>
      allMarks.filter((mark) => !preferences.hiddenMarks.includes(mark.kind)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allMarks, hiddenKey],
  );
  const flipMarkKind = (markKind) => {
    const hidden = preferences.hiddenMarks;
    choose({
      hiddenMarks: hidden.includes(markKind)
        ? hidden.filter((other) => other !== markKind)
        : [...hidden, markKind],
    });
  };
  useEffect(() => {
    if (!renderer || !drawn?.isSolid) return;
    const cuts = showPlanes
      ? views.map((view) => {
          const count = drawn.size[view.across];
          return {
            axis: view.across,
            share: voxelMiddle(voxelAt(cursor[view.across], count), count),
            color: view.color,
          };
        })
      : [];
    renderer.setGuides({ cuts, boxes: marks });
  }, [renderer, drawn, views, showPlanes, cursor, marks]);
  useEffect(() => {
    renderer?.setSegments(shownSegments);
  }, [renderer, shownSegments]);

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
      className={`exam-preview is-${view}${showPlanes ? " has-planes" : ""}`}
      data-view={view}
    >
      <div className="exam-preview__stage" ref={stageRef}>
        {wants3d && !refused && hasExam && (
          // The renderer puts its own canvas in here (previewRenderer.js).
          <div
            ref={hostRef}
            className="exam-preview__canvas"
            hidden={!drawn3d}
            role="img"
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
            {/* What draws the 3D: the viewer's own tag, Native or
                Cornerstone, as Settings > Viewing > Viewer says. */}
            {view === "3d" && <RendererTag renderer={engine} />}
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
        </div>
        {hasExam && loading && (
          <span className="exam-preview__progress" aria-hidden="true">
            <span style={{ width: `${Math.max(4, arrivedShare * 100)}%` }} />
          </span>
        )}
        {hasExam && !loading && sharp.share !== null && (
          <span
            className="exam-preview__progress is-sharpening"
            title="Loading a sharper copy"
          >
            <span style={{ width: `${Math.max(4, sharp.share * 100)}%` }} />
          </span>
        )}
        {hasExam && failure && !volume && (
          <p className="exam-preview__note">
            <MaterialIcon icon="hide_image" />
            No preview: {failure}.
          </p>
        )}
        {hasExam && children}
      </div>

      {hasExam && showPlanes && (
        <PreviewPlanes
          volume={drawn}
          version={drawnVersion}
          views={views}
          cursor={cursor}
          onCursor={setCursor}
          marks={marks}
          segments={shownSegments}
        />
      )}
      {hasExam && showPlanes && (
        <MarkLegend
          marks={legendMarks}
          hidden={preferences.hiddenMarks}
          onFlip={flipMarkKind}
        />
      )}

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
