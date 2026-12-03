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

/**
 * Cornerstone's start-up. Called once, by engine/cornerstoneLink, after it
 * has made `cornerstonePackages` reachable: the app's own files called from
 * here already reach Cornerstone through it.
 */
export async function startCornerstone() {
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

  new core.RenderingEngine("re1");
  // Viewports repaint around their images when the theme or the
  // "Viewport background" option changes.
  watchViewportBackgrounds();
  warnOfChangedEnums();
}
