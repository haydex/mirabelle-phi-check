/**
 * Cornerstone itself: the only file in the app that imports its packages.
 * webpack keeps this file, and them, apart from the rest of the app, and the
 * browser fetches it when engine/cornerstoneLink's needCornerstone is first
 * called: at start-up with the Cornerstone engine chosen, or later when a
 * page Mirabelle's own engine can't show yet asks for it.
 */
import * as core from "@cornerstonejs/core";
import * as tools from "@cornerstonejs/tools";
import * as dicomLoader from "@cornerstonejs/dicom-image-loader";
import * as niftiLoader from "@cornerstonejs/nifti-volume-loader";
import * as adapters from "@cornerstonejs/adapters";
import * as polySeg from "@cornerstonejs/polymorphic-segmentation";
import vtkCellArray from "@kitware/vtk.js/Common/Core/CellArray";
import vtkDataArray from "@kitware/vtk.js/Common/Core/DataArray";
import vtkPolyData from "@kitware/vtk.js/Common/DataModel/PolyData";
import vtkActor from "@kitware/vtk.js/Rendering/Core/Actor";
import vtkMapper from "@kitware/vtk.js/Rendering/Core/Mapper";
import { Representation } from "@kitware/vtk.js/Rendering/Core/Property/Constants";
import vtkVolumeMapper from "@kitware/vtk.js/Rendering/Core/VolumeMapper";
import macro from "@kitware/vtk.js/macros";

// These two are not in @cornerstonejs/core's exports map, so they are reached
// as files. Webpack resolves relative paths without consulting the exports
// map and dedupes them against cornerstone's own imports by absolute path, so
// the override lib/maskBoxVolumeMapper registers lands in the very
// CLASS_MAPPING the engine's live view-node factories read from.
import vtkStreamingOpenGLVolumeMapper from "../../node_modules/@cornerstonejs/core/dist/esm/RenderingEngine/vtkClasses/vtkStreamingOpenGLVolumeMapper";
import { registerOverride as registerStreamingOverride } from "../../node_modules/@cornerstonejs/core/dist/esm/RenderingEngine/vtkClasses/vtkStreamingOpenGLViewNodeFactory";

import { enumsThatDiffer } from "@/engine/enums";
import configureCacheSize from "@/lib/cacheSizing";
import { openDicomRequest, uncapImageLoadPool } from "@/lib/examDownloads";
import { installFileTrimming } from "@/lib/fileTrimming";
import { applySavingOptions } from "@/lib/savingOptions";
import { APP_PRESETS } from "@/lib/volumePresets";
import { watchViewportBackgrounds } from "@/lib/viewportBackground";

/** What engine/cornerstoneLink's stand-ins turn into. */
export const cornerstonePackages = Object.freeze({
  core,
  tools,
  dicomLoader,
  niftiLoader,
  adapters,
  polySeg,
  // The parts of vtk.js the app's own Cornerstone code builds with.
  vtk: Object.freeze({
    vtkActor,
    vtkMapper,
    vtkVolumeMapper,
    vtkPolyData,
    vtkCellArray,
    vtkDataArray,
    Representation,
    macro,
    vtkStreamingOpenGLVolumeMapper,
    registerStreamingOverride,
  }),
});

// The app keeps Cornerstone's enums as values of its own (engine/enums.js).
// An upgrade of Cornerstone that changes one has to be seen.
function warnOfChangedEnums() {
  const differing = enumsThatDiffer({
    core: core.Enums,
    tools: tools.Enums,
    nifti: niftiLoader.Enums,
  });
  if (differing.length > 0) {
    console.error(
      "[cornerstone] engine/enums.js no longer matches Cornerstone:",
      differing.join(", "),
    );
  }
}

const RENDERING_ENGINE_ID = "re1";

// Whether setUpOnce has run. It is never undone: Cornerstone's code, and
// what is registered with it, stay in the page while it is shut down.
let isSetUp = false;

/**
 * Cornerstone's start-up. Called by engine/cornerstoneLink, after it has made
 * `cornerstonePackages` reachable: the app's own files called from here
 * already reach Cornerstone through it.
 *
 * Called again when Cornerstone is needed after stopCornerstone. Then only
 * what the stop let go is made again.
 */
export async function startCornerstone() {
  if (isSetUp) {
    stopSweepingLateArrivals();
    restartWorkers();
  } else {
    await setUpOnce();
    isSetUp = true;
  }
  if (!core.getRenderingEngine(RENDERING_ENGINE_ID)) {
    new core.RenderingEngine(RENDERING_ENGINE_ID);
  }
}

/**
 * Shuts Cornerstone down: lets go of everything it holds that takes memory.
 * Called by engine/cornerstoneLink once none of its panes is on the page,
 * after the curator has picked the Native renderer.
 *
 * Its code stays (a browser can't take a script out of an open page), so
 * startCornerstone brings it back without a download.
 */
export function stopCornerstone() {
  // The tool groups and selections of pages whose panes have closed.
  tools.ToolGroupManager.destroy();
  tools.segmentation.removeAllSegmentations();
  tools.segmentation.removeAllSegmentationRepresentations();
  // Its graphics contexts, and with them every texture on the graphics card.
  core.getRenderingEngines().forEach(destroyEngine);
  letGoOfExamsAndWorkers();
  sweepLateArrivals();
}

// Destroying an engine doesn't end its WebGL contexts: they live on until the
// page frees them, and Chrome allows 16 at once. Left alone, each switch to
// the Native renderer and back added eight, and from the third Chrome began
// dropping the oldest contexts still in use (panes', the assistant's).
function destroyEngine(engine) {
  const contexts = contextsOf(engine);
  engine.destroy();
  contexts.forEach(endContext);
}

// The WebGL contexts an engine draws with, each on a canvas off the page: a
// pool of seven (Cornerstone 5's engine), or one (the tiled engine it makes
// for thumbnails). Cornerstone has no call for them, so its fields are read;
// should an upgrade rename them, none is found and the stop is as before.
function contextsOf(engine) {
  const inner = engine._implementation ?? engine;
  const offscreens = inner.contextPool?.getAllContexts() ?? [
    inner.offscreenMultiRenderWindow,
  ];
  return offscreens
    .map((offscreen) => offscreen?.getOpenGLRenderWindow?.())
    .filter((glWindow) => glWindow?.getContext?.())
    .map((glWindow) => ({
      gl: glWindow.getContext(),
      canvas: glWindow.getCanvas(),
    }));
}

// Ends a context now. Cornerstone's own listeners don't hear of it: a loss
// soon after a large upload reads to it as the graphics card running out of
// memory, and it would lower the texture size it allows.
function endContext({ gl, canvas }) {
  canvas.addEventListener(
    "webglcontextlost",
    (event) => event.stopImmediatePropagation(),
    { capture: true, once: true },
  );
  gl.getExtension("WEBGL_lose_context")?.loseContext();
}

// Every exam it has cached, then the files those were read from, then its
// workers.
function letGoOfExamsAndWorkers() {
  core.cache.purgeCache();
  dicomLoader.wadouri.dataSetCacheManager.purge();
  dicomLoader.wadouri.fileManager.purge();
  stopWorkers();
}

// What can still land in a stopped Cornerstone: a file that was already on
// its way when it stopped, and the volume of a load the curator has left
// that was still being made. Each is let go soon after it lands, so a
// stopped Cornerstone stays empty. (No new file is asked for meanwhile:
// lib/examDownloads sends none of its loader's requests while it is shut
// down.)
const LATE_ARRIVALS = [
  core.Enums.Events.IMAGE_LOADED,
  core.Enums.Events.IMAGE_LOAD_FAILED,
  core.Enums.Events.IMAGE_CACHE_IMAGE_ADDED,
  core.Enums.Events.VOLUME_CACHE_VOLUME_ADDED,
];
// Long enough for the few that land together to go in one sweep.
const SWEEP_AFTER_MS = 250;
let sweepTimer = null;

function sweepSoon() {
  clearTimeout(sweepTimer);
  sweepTimer = setTimeout(letGoOfExamsAndWorkers, SWEEP_AFTER_MS);
}

function sweepLateArrivals() {
  LATE_ARRIVALS.forEach((type) =>
    core.eventTarget.addEventListener(type, sweepSoon),
  );
}

function stopSweepingLateArrivals() {
  clearTimeout(sweepTimer);
  LATE_ARRIVALS.forEach((type) =>
    core.eventTarget.removeEventListener(type, sweepSoon),
  );
}

// Each decoding worker keeps its decoders in memory for as long as it lives.
function stopWorkers() {
  const workers = core.getWebWorkerManager();
  Object.keys(workers.workerRegistry).forEach((name) =>
    workers.terminate(name),
  );
  emptyTaskQueue(workers);
}

// A task a worker was running when it stopped never settles: the stop drops
// its reply (Comlink). Cornerstone's queue of worker tasks went on counting
// it as running, and lets only five of a volume's slice decodes run at once,
// so a stop in the middle of a load could take every place for good. Every
// Cornerstone load after that waited forever ("Loading...", with the last
// panes' still copy on screen). The new queue counts nothing as running; the
// tasks left in the old one were for images the stop has let go.
function emptyTaskQueue(workers) {
  const old = workers.workerPoolManager;
  const fresh = new old.constructor(old.id);
  Object.entries(old.maxNumRequests).forEach(([type, most]) =>
    fresh.setMaxSimultaneousRequests(type, most),
  );
  old.destroy();
  workers.workerPoolManager = fresh;
}

// Gives every pool of workers its full number back. Left to itself,
// Cornerstone brings stopped workers back only in the first place of a pool
// (it chooses among the workers still alive), so five decoders would become
// one. Registering a pool again makes all of its workers, as at the first
// start.
function restartWorkers() {
  const workers = core.getWebWorkerManager();
  Object.entries(workers.workerRegistry).forEach(([name, pool]) => {
    // One that came back since the stop, for an image that was on its way.
    workers.terminate(name);
    workers.registerWorker(name, pool.workerFn, {
      maxWorkerInstances: pool.instances.length,
      overwrite: true,
      autoTerminateOnIdle: {
        enabled: pool.autoTerminateOnIdle,
        idleTimeThreshold: pool.idleTimeThreshold,
      },
    });
  });
}

// What Cornerstone needs once for as long as the page is open: its own
// start-up, its loaders, and what the app registers with it.
async function setUpOnce() {
  core.volumeLoader.registerUnknownVolumeLoader(
    core.cornerstoneStreamingImageVolumeLoader,
  );
  await core.init({
    // Cornerstone 5 draws a quality badge of its own at the top right of
    // every pane ("42% loaded", "LOD" while the 3D pane is dragged), where
    // Mirabelle's pane buttons are. Left out by the user's choice
    // (2026-12-02): a picture at rest is at full quality either way.
    dangerouslyDisableFidelityIndicator: true,
    rendering: {
      // Fit a picture with the margin Cornerstone 3 left around it; since 4.0
      // it fits edge to edge unless told. The app's zoom sums
      // (lib/viewportView, lib/stackFramePreview) and Mirabelle's own panes
      // (engine/camera) all count on that margin.
      useLegacyCameraFOV: true,
    },
  });
  await tools.init({
    addons: {
      polySeg,
    },
  });
  dicomLoader.init({
    maxWebWorkers: 5,
    startWebWorkersOnDemand: true,
    // Sends DICOM file requests from a queue, so an exam the curator
    // leaves mid-load can pause its download (lib/examDownloads).
    open: openDicomRequest,
    // Read each image's facts from its downloaded file's header, as
    // Cornerstone 3 did. Cornerstone 5 otherwise keeps its own converted copy
    // of every header and never fills the loader's store of files, which
    // file trimming, the memory counts and the PHI check's header rules read.
    useLegacyMetadataProvider: true,
  });
  // Paused exams' waiting frames must not use up Cornerstone's pool of
  // image loads, or the exam on screen can't start (lib/examDownloads).
  uncapImageLoadPool();

  // Size the image cache from the machine's memory (more cached exams on
  // machines that can afford it) — must run before any volume loads.
  configureCacheSize();
  // The Memory panel's switches: files kept as headers once decoded (this
  // replaces the DICOM loader registered above), resting animations.
  installFileTrimming();
  applySavingOptions();

  core.imageLoader.registerImageLoader(
    "nifti",
    niftiLoader.cornerstoneNiftiImageLoader,
  );

  window.cornerstoneTools = tools;
  window.cornerstone = core;
  window.polyseg = polySeg;
  window.cornerstoneDicomImageLoader = dicomLoader;

  // Mirabelle's own 3D presets, where Cornerstone looks presets up.
  core.CONSTANTS.VIEWPORT_PRESETS.unshift(...APP_PRESETS);

  // Viewports repaint around their images when the theme or the
  // "Viewport background" option changes.
  watchViewportBackgrounds();
  warnOfChangedEnums();
}
