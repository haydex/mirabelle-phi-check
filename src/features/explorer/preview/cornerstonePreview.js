/**
 * The Explorer's 3D preview drawn by Cornerstone, for when Settings >
 * Viewing > Viewer is Cornerstone: a Cornerstone 3D viewport of its own, on
 * the viewer's rendering engine, showing the preview copy as a volume made
 * in memory (nothing more is downloaded for it).
 *
 * It answers to the same calls as nativePreview.js, and draws the same
 * look: previewScene.js makes it, as a preset of Cornerstone's own kind.
 */
import { RENDERERS } from "@/components/RendererTag";
import {
  cornerstone,
  cornerstoneTools,
  needCornerstone,
  vtk,
} from "@/engine/cornerstoneLink";
import { Enums, ToolsEnums } from "@/engine/enums";
import { describeError } from "@/lib/describeError";
import { steadyTrackballRotateTool } from "@/lib/steadyTrackballRotate";

import {
  START_VIEW,
  createGuideLayer,
  followOrientation,
  followPresses,
  geometryKey,
  geometryOf,
  keepToTurning,
  lookOf,
  segmentSurfacesOf,
  sliceSources,
  startTurning,
  turnedView,
} from "./previewScene";

// The viewer's rendering engine (startCornerstone, VolumeView): one engine,
// so the Explorer doesn't take another graphics context of its own.
const RENDERING_ENGINE_ID = "re1";
// vtk.js's blend modes, set on the volume's mapper: Cornerstone's 3D
// viewport leaves its own setBlendMode empty.
const VTK_BLEND = Object.freeze({ composite: 0, maximum: 1 });
// The viewport's own element, inside the one the preview draws in.
const SURFACE_CLASS = "exam-preview__cornerstone";
const { MouseBindings } = ToolsEnums;
// The segments' surfaces, lit as the viewer's 3D pane lights a SEG's shapes.
const SURFACE_SHADING = Object.freeze({
  ambient: 0.25,
  diffuse: 0.8,
  specular: 0.15,
  specularPower: 18,
});

let previewsMade = 0;

// The copy's values with every slice filled: one not yet arrived shows the
// nearest that has, as in the flat views.
function fillValues(copy, target) {
  const length = copy.size[0] * copy.size[1];
  sliceSources(copy).forEach((source, slice) => {
    const at = slice * length;
    if (source < 0) {
      target.fill(copy.range[0], at, at + length);
      return;
    }
    target.set(
      copy.values.subarray(source * length, (source + 1) * length),
      at,
    );
  });
}

// What Cornerstone keeps with a volume. None of it comes from the exam's
// files: the copy has no patient details to carry.
function metadataOf(copy) {
  return {
    BitsAllocated: 32,
    BitsStored: 32,
    HighBit: 31,
    SamplesPerPixel: 1,
    PhotometricInterpretation: "MONOCHROME2",
    PixelRepresentation: 1,
    Modality: copy.modality ?? "OT",
    FrameOfReferenceUID: "explorer-preview",
    ImageOrientationPatient: [...copy.axes[0], ...copy.axes[1]],
    PixelSpacing: [copy.spacing[1], copy.spacing[0]],
    Rows: copy.size[1],
    Columns: copy.size[0],
    voiLut: [],
  };
}

function makeVolume(volumeId, copy) {
  const values = new Float32Array(copy.values.length);
  fillValues(copy, values);
  // The volume's slices are views of `values`: writing into it changes
  // them, and `modified()` sends them to the graphics card again.
  const volume = cornerstone.volumeLoader.createLocalVolume(volumeId, {
    scalarData: values,
    metadata: metadataOf(copy),
    ...geometryOf(copy),
  });
  return { volume, values };
}

function forgetVolume(volumeId) {
  const { cache } = cornerstone;
  const volume = cache.getVolume(volumeId);
  if (!volume) return;
  const imageIds = volume.imageIds ?? [];
  cache.removeVolumeLoadObject(volumeId);
  imageIds.forEach((imageId) => {
    if (cache.getImage(imageId)) {
      cache.removeImageLoadObject(imageId, { force: true });
    }
  });
}

// A surface as vtk.js draws it: its triangles as polygons of three.
function actorOfSurface({ points, normals, triangles, colour }) {
  const { vtkActor, vtkCellArray, vtkDataArray, vtkMapper, vtkPolyData } = vtk;
  const polys = new Uint32Array((triangles.length / 3) * 4);
  for (let triangle = 0; triangle < triangles.length / 3; triangle += 1) {
    polys[triangle * 4] = 3;
    polys.set(
      triangles.subarray(triangle * 3, triangle * 3 + 3),
      triangle * 4 + 1,
    );
  }
  const polyData = vtkPolyData.newInstance();
  polyData.getPoints().setData(points, 3);
  polyData.setPolys(vtkCellArray.newInstance({ values: polys }));
  polyData.getPointData().setNormals(
    vtkDataArray.newInstance({
      name: "Normals",
      numberOfComponents: 3,
      values: normals,
    }),
  );
  const mapper = vtkMapper.newInstance({ scalarVisibility: false });
  mapper.setInputData(polyData);
  const actor = vtkActor.newInstance();
  actor.setMapper(mapper);
  const property = actor.getProperty();
  property.setColor(...colour);
  property.setAmbient(SURFACE_SHADING.ambient);
  property.setDiffuse(SURFACE_SHADING.diffuse);
  property.setSpecular(SURFACE_SHADING.specular);
  property.setSpecularPower(SURFACE_SHADING.specularPower);
  return actor;
}

// Turn with the left button (or one finger), as the viewer's 3D pane does;
// in the preview, pan with the right or middle button and zoom with the
// wheel or two fingers. A card only turns.
function makeToolGroup(toolGroupId, canZoom) {
  const { PanTool, ZoomTool, ToolGroupManager, addTool } = cornerstoneTools;
  const rotate = steadyTrackballRotateTool();
  [rotate, PanTool, ZoomTool].forEach((tool) => addTool(tool));
  const toolGroup = ToolGroupManager.createToolGroup(toolGroupId);
  toolGroup.addTool(rotate.toolName);
  toolGroup.setToolActive(rotate.toolName, {
    bindings: [{ mouseButton: MouseBindings.Primary }, { numTouchPoints: 1 }],
  });
  if (canZoom) {
    toolGroup.addTool(PanTool.toolName);
    toolGroup.setToolActive(PanTool.toolName, {
      bindings: [
        { mouseButton: MouseBindings.Secondary },
        { mouseButton: MouseBindings.Auxiliary },
      ],
    });
    toolGroup.addTool(ZoomTool.toolName);
    toolGroup.setToolActive(ZoomTool.toolName, {
      bindings: [{ mouseButton: MouseBindings.Wheel }, { numTouchPoints: 2 }],
    });
  }
  return toolGroup;
}

/**
 * Start drawing in `element`, which must already have its size. Loads
 * Cornerstone first if it isn't running.
 *
 * @param {HTMLElement} element
 * @param {object} [options]
 * @param {(edges: object) => void} [options.onOrientation] told which
 *   patient direction each edge of the picture faces, whenever that changes
 * @param {boolean} [options.zoom] false for a card: it only turns
 * @returns {Promise<object>} the preview, with the calls nativePreview has
 */
export async function createCornerstonePreview(
  element,
  { onOrientation, zoom = true } = {},
) {
  await needCornerstone("the Explorer's 3D preview");
  previewsMade += 1;
  const viewportId = `explorer-preview-${previewsMade}`;
  const toolGroupId = `explorer-preview-tools-${previewsMade}`;
  const renderingEngine =
    cornerstone.getRenderingEngine(RENDERING_ENGINE_ID) ??
    new cornerstone.RenderingEngine(RENDERING_ENGINE_ID);
  // The viewport's own element, filling `element`: Cornerstone leaves what
  // it put in an element, and its marks on it, when the viewport closes, so
  // each preview takes its away whole and another starts clean.
  const surface = document.createElement("div");
  surface.className = SURFACE_CLASS;
  element.append(surface);
  renderingEngine.enableElement({
    viewportId,
    type: Enums.ViewportType.VOLUME_3D,
    element: surface,
    defaultOptions: { background: [0, 0, 0] },
  });
  const viewport = renderingEngine.getViewport(viewportId);
  const toolGroup = makeToolGroup(toolGroupId, zoom);
  toolGroup.addViewport(viewportId, RENDERING_ENGINE_ID);

  const noMenu = (event) => event.preventDefault();
  element.addEventListener("contextmenu", noMenu);
  const stopKeepingToTurning = zoom ? () => {} : keepToTurning(element);
  const guides = createGuideLayer(
    element,
    (world) => viewport.worldToCanvas(world),
    surface,
  );
  const presses = followPresses(element);
  const stopOrientation = followOrientation(
    surface,
    () => viewport.getCamera(),
    onOrientation,
  );

  let volumesMade = 0;
  // The copy on show: its grid's key, its range when the look was made, the
  // volume made of it and that volume's values.
  let shown = null;
  // The volume the viewport has been given (setVolumes is asynchronous).
  let attachedVolumeId = null;
  let style = null;
  let segments = null;
  // The segments' surfaces as actors, given again with each new volume:
  // setVolumes takes every actor the viewport had away.
  let surfaceActors = [];
  let guidesAsked = { cuts: [], boxes: [] };
  let stopTurning = null;
  // A view to fit once the element has a size (it is hidden until the
  // copy's first slices are in).
  let pendingView = null;
  let disposed = false;

  const hasSize = () => element.clientWidth > 0 && element.clientHeight > 0;

  // Rendering engines resize their canvases only when told; the cameras of
  // the other viewports on the engine are kept. Not from inside the observer
  // itself: a canvas sized there is painted blank before Cornerstone draws
  // it again (useRendererResize).
  let resizeTimer = null;
  const sizes = new ResizeObserver(() => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (disposed || renderingEngine.hasBeenDestroyed) return;
      renderingEngine.resize(true, true);
      if (pendingView && hasSize()) {
        const view = pendingView;
        pendingView = null;
        lookFrom(view);
      }
    }, 0);
  });
  sizes.observe(element);

  const volumeActor = () =>
    attachedVolumeId === shown?.volumeId
      ? viewport.getDefaultActor?.()?.actor
      : null;

  function applyLook() {
    const actor = volumeActor();
    if (!style || !actor) return;
    const look = lookOf(style, shown.copy.range, Boolean(segments));
    shown.rangeKey = shown.copy.range.join(" ");
    viewport.setProperties({ preset: look.preset });
    actor.getMapper().setBlendMode(VTK_BLEND[look.blend]);
    viewport.render();
  }

  function lookFrom({ viewPlaneNormal, viewUp, zoom: zoomed = 1 }) {
    viewport.setCamera({ viewPlaneNormal, viewUp });
    viewport.resetCamera();
    if (zoomed !== 1) viewport.setZoom(zoomed);
    viewport.render();
  }

  // Fit the copy to the canvas at its present size: at once if the element
  // has one, otherwise when it gets one.
  function fitFrom(view) {
    if (!hasSize()) {
      pendingView = view;
      return;
    }
    pendingView = null;
    renderingEngine.resize(true, true);
    lookFrom(view);
  }

  function showSurfaces() {
    if (surfaceActors.length > 0) viewport.addActors(surfaceActors);
  }

  function viewNow() {
    if (pendingView) return pendingView;
    if (!attachedVolumeId) return null;
    const { viewPlaneNormal, viewUp } = viewport.getCamera();
    return { viewPlaneNormal, viewUp, zoom: viewport.getZoom() };
  }

  // Gives the viewport one volume at a time, in order: setVolumes takes a
  // moment, and a volume let go of while it is being given would break it.
  // One superseded before its turn is let go of without being shown.
  async function attach(volumeId, view) {
    if (disposed || shown?.volumeId !== volumeId) {
      forgetVolume(volumeId);
      return;
    }
    try {
      await viewport.setVolumes([{ volumeId }]);
    } catch (error) {
      console.warn(
        "[cornerstonePreview] the copy couldn't be shown:",
        describeError(error),
      );
      return;
    }
    if (disposed) return;
    const previous = attachedVolumeId;
    attachedVolumeId = volumeId;
    if (previous && previous !== volumeId) forgetVolume(previous);
    showSurfaces();
    fitFrom(view ?? START_VIEW);
    applyLook();
    guides.set(shown.copy, guidesAsked);
  }

  let attaching = Promise.resolve();
  function showNewCopy(copy, key, view) {
    volumesMade += 1;
    // This preview's own, and with no colon: Cornerstone takes an image id
    // with one (its slices' ids start with this) for a file to load, to find
    // the volume's range.
    const volumeId = `${viewportId}-volume-${volumesMade}`;
    const { values } = makeVolume(volumeId, copy);
    shown = { copy, key, volumeId, values };
    attaching = attaching.then(() => attach(volumeId, view));
  }

  function refreshValues() {
    const volume = cornerstone.cache.getVolume(shown.volumeId);
    if (!volume) return;
    fillValues(shown.copy, shown.values);
    volume.modified();
    if (attachedVolumeId === shown.volumeId) viewport.render();
  }

  function removeSurfaces() {
    const uids = surfaceActors
      .map(({ uid }) => uid)
      .filter((uid) => viewport.getActor(uid));
    if (uids.length > 0) viewport.removeActors(uids);
    surfaceActors = [];
  }

  return {
    engine: RENDERERS.CORNERSTONE,

    /**
     * Show a preview copy, or show it again with more of its slices in. The
     * view is kept unless the copy is a different scan's; `sameScan` says a
     * copy of another size is still the scan on screen (its sharper copy).
     */
    setVolume(copy, { sameScan = false } = {}) {
      if (disposed) return;
      element.classList.remove("is-cleared");
      const key = geometryKey(copy);
      if (shown?.copy !== copy || shown.key !== key) {
        const isSameScan = shown && (shown.copy === copy || sameScan);
        showNewCopy(copy, key, isSameScan ? viewNow() : null);
        return;
      }
      refreshValues();
      if (shown.rangeKey !== copy.range.join(" ")) applyLook();
    },

    /** Empty the picture (no exam chosen yet, or one with no 3D). */
    clear() {
      if (disposed) return;
      // The viewport keeps its volume until the next: the picture is hidden.
      element.classList.add("is-cleared");
      guides.set(null);
    },

    setGuides(asked) {
      if (disposed) return;
      guidesAsked = asked;
      if (attachedVolumeId) guides.set(shown.copy, asked);
    },

    setSegments(next) {
      if (disposed || next === segments) return;
      segments = next;
      removeSurfaces();
      applyLook();
      if (!next) return;
      segmentSurfacesOf(next).then((surfaces) => {
        if (disposed || segments !== next) return;
        surfaceActors = surfaces.map((surface) => ({
          uid: `${viewportId}:${surface.key}`,
          actor: actorOfSurface(surface),
        }));
        // Until the viewport has its volume, attach gives them.
        if (!attachedVolumeId) return;
        showSurfaces();
        viewport.render();
      });
    },

    setStyle(next) {
      if (disposed) return;
      style = next;
      applyLook();
    },

    setAutoRotate(turning) {
      if (disposed) return;
      if (!turning) {
        stopTurning?.();
        stopTurning = null;
        return;
      }
      stopTurning ??= startTurning((radians) => {
        if (!attachedVolumeId) return;
        const { position, focalPoint, viewUp } = turnedView(
          viewport.getCamera(),
          radians,
        );
        viewport.setCamera({ position, focalPoint, viewUp });
        viewport.render();
      }, presses.isHeld);
    },

    resetView() {
      if (disposed || !attachedVolumeId) return;
      fitFrom(START_VIEW);
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      stopTurning?.();
      clearTimeout(resizeTimer);
      sizes.disconnect();
      presses.stop();
      stopOrientation();
      stopKeepingToTurning();
      element.removeEventListener("contextmenu", noMenu);
      guides.dispose();
      // Once a volume being given to the viewport is in: one closed or let
      // go of halfway would break it.
      attaching.then(() => {
        try {
          cornerstoneTools.ToolGroupManager.destroyToolGroup(toolGroupId);
          // Shut down meanwhile (the Native renderer was picked): nothing
          // is left to let go of.
          if (!renderingEngine.hasBeenDestroyed) {
            renderingEngine.disableElement(viewportId);
          }
        } catch (error) {
          console.warn(
            "[cornerstonePreview] the viewport wasn't closed cleanly:",
            describeError(error),
          );
        }
        surface.remove();
        [...new Set([shown?.volumeId, attachedVolumeId])]
          .filter(Boolean)
          .forEach(forgetVolume);
      });
    },
  };
}
