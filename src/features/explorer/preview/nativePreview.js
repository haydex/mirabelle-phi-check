/**
 * The Explorer's 3D preview drawn by the Native renderer: Mirabelle's own 3D
 * pane (engine/volume3d/volumePane.js), the one the viewer's 3D pane is with
 * the Native renderer chosen. No Cornerstone is loaded or used for it.
 *
 * It answers to the same calls as cornerstonePreview.js, so the preview
 * (ExamPreview) and the cards (CardHover3D) don't need to know which
 * renderer draws them.
 */
import { RENDERERS } from "@/components/RendererTag";
import {
  SECONDARY_DRAGS,
  attachPaneControls,
} from "@/engine/volume3d/paneControls";
import { createVolumePane } from "@/engine/volume3d/volumePane";
import {
  isMovingLight,
  leastMovingShare,
  subscribeSettings,
} from "@/features/settings/settingsStore";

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
  sliceValues,
  startTurning,
  turnedView,
} from "./previewScene";

// The pane's canvas, which it makes and puts in the element itself.
const CANVAS_CLASS = "exam-preview__gl";
// A copy whose values reach past this needs the volume texture of full
// floats: a half float holds up to 65,504.
const HALF_FLOAT_REACH = 60000;
// The segments' surfaces, lit as the viewer's 3D pane lights a SEG's shapes.
const SURFACE_SHADING = Object.freeze({
  ambient: 0.25,
  diffuse: 0.8,
  specular: 0.15,
  specularPower: 18,
});
// The previews share the size their moving views are drawn at, apart from
// the viewer's 3D pane, which is another size (the engine's movingSize.js).
const MOVING_SIZE_KIND = "explorer-preview";

let panesMade = 0;

const needsWideValues = ({ range: [low, high] }) =>
  Math.max(Math.abs(low), Math.abs(high)) > HALF_FLOAT_REACH;

// While the preview's view turns or is moved, it is drawn light, or with
// fewer pixels where the graphics card can't keep up with it in full, as the
// viewer's 3D pane is and by the same settings (Settings > 3D > Fastest
// possible renderer, and 3D view while it moves with that off). Not a
// card's: it is small, and softness shows most on a small picture.
function followMovingSize(pane) {
  const apply = () =>
    pane.setLeastMovingShare(leastMovingShare(), MOVING_SIZE_KIND, {
      light: isMovingLight(),
    });
  apply();
  return subscribeSettings(apply);
}

/**
 * Start drawing in `element`, which must already have its size.
 *
 * @param {HTMLElement} element
 * @param {object} [options]
 * @param {(edges: object) => void} [options.onOrientation] told which
 *   patient direction each edge of the picture faces, whenever that changes
 * @param {boolean} [options.zoom] false for a card: it only turns
 * @throws {NativeRendererError} when the browser has no WebGL 2
 */
export function createNativePreview(
  element,
  { onOrientation, zoom = true } = {},
) {
  panesMade += 1;
  const pane = createVolumePane({
    element,
    id: `explorer-preview-${panesMade}`,
    canvasClassName: CANVAS_CLASS,
  });
  const guides = createGuideLayer(element, (world) =>
    pane.worldToCanvas(world),
  );
  const stopKeepingToTurning = zoom ? () => {} : keepToTurning(element);
  const stopFollowingMovingSize = zoom ? followMovingSize(pane) : () => {};
  const stopControls = attachPaneControls(pane, {
    getSecondaryDrag: () => SECONDARY_DRAGS.pan,
  });
  const presses = followPresses(element);
  const stopOrientation = followOrientation(
    element,
    () => pane.getCamera(),
    onOrientation,
  );

  // The copy on show: its grid's key, its range when the look was made, and
  // the slice each of its slices showed the values of.
  let shown = null;
  let style = null;
  let segments = null;
  let surfaceKeys = [];
  let guidesAsked = { cuts: [], boxes: [] };
  let stopTurning = null;
  let showPicture = null;
  let disposed = false;

  function applyLook() {
    if (!style || !shown) return;
    const look = lookOf(style, shown.copy.range, Boolean(segments));
    shown.rangeKey = shown.copy.range.join(" ");
    pane.setAppearance({
      preset: look.preset,
      opacityCurve: look.opacityCurve,
      blend: look.blend,
    });
  }

  function viewNow() {
    const camera = pane.getCamera();
    if (!camera) return null;
    return {
      viewPlaneNormal: camera.viewPlaneNormal,
      viewUp: camera.viewUp,
      zoom: pane.getZoom(),
    };
  }

  function lookFrom({ viewPlaneNormal, viewUp, zoom: zoomed = 1 }) {
    pane.setCamera({ viewPlaneNormal, viewUp });
    pane.resetCamera();
    if (zoomed !== 1) pane.setZoom(zoomed);
  }

  // Every slice whose values have changed since it was last sent: one that
  // has arrived, or whose stand-in is now a nearer slice.
  function sendSlices() {
    const { copy } = shown;
    const sources = sliceSources(copy);
    sources.forEach((source, slice) => {
      if (source < 0 || source === shown.sources[slice]) return;
      pane.addSlice(slice, sliceValues(copy, source));
    });
    shown.sources = sources;
  }

  return {
    engine: RENDERERS.NATIVE,

    /**
     * Show a preview copy, or show it again with more of its slices in. The
     * view is kept unless the copy is a different scan's; `sameScan` says a
     * copy of another size is still the scan on screen (its sharper copy).
     */
    setVolume(copy, { sameScan = false } = {}) {
      if (disposed) return;
      showPicture?.();
      showPicture = null;
      const key = geometryKey(copy);
      if (shown?.copy !== copy || shown.key !== key) {
        const isSameScan = shown && (shown.copy === copy || sameScan);
        const view = isSameScan ? viewNow() : null;
        pane.setVolume({
          ...geometryOf(copy),
          wideValues: needsWideValues(copy),
        });
        shown = { copy, key, sources: new Int32Array(copy.size[2]).fill(-2) };
        lookFrom(view ?? START_VIEW);
        applyLook();
        guides.set(copy, guidesAsked);
      } else if (shown.rangeKey !== copy.range.join(" ")) {
        applyLook();
      }
      sendSlices();
    },

    /** Empty the picture (no exam chosen yet, or one with no 3D). */
    clear() {
      if (disposed) return;
      showPicture ??= pane.holdPicture();
      guides.set(null);
    },

    /**
     * Lines over the picture: each flat view's cut (`cuts`: its voxel axis,
     * the share it is at, and its colour) and the boxes it outlines
     * (`boxes`: `min`, `max` as shares of each voxel axis, and `color`).
     */
    setGuides(asked) {
      if (disposed) return;
      guidesAsked = asked;
      guides.set(shown?.copy ?? null, asked);
    },

    /**
     * A SEG's segments on the copy shown (previewSegments' segLabelsFor:
     * `labels`, `colors` and the copy), or null for none. The body is drawn
     * as a thin shell over them.
     */
    setSegments(next) {
      if (disposed || next === segments) return;
      segments = next;
      surfaceKeys.forEach((key) => pane.removeSurface(key));
      surfaceKeys = [];
      applyLook();
      if (!next) return;
      segmentSurfacesOf(next).then((surfaces) => {
        if (disposed || segments !== next) return;
        for (const surface of surfaces) {
          pane.setSurface(surface.key, {
            points: surface.points,
            normals: surface.normals,
            triangles: surface.triangles,
            colour: surface.colour,
            shading: SURFACE_SHADING,
          });
          surfaceKeys.push(surface.key);
        }
      });
    },

    /**
     * @param {object} next
     * @param {"surface" | "mip"} next.mode
     * @param {number} next.threshold 0 to 1 across the copy's range
     * @param {number} next.brightness 0 to 1: how soon the projection whitens
     * @param {string} next.palette one of previewScene's PALETTES
     */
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
        const camera = pane.getCamera();
        if (camera) pane.setCamera(turnedView(camera, radians));
      }, presses.isHeld);
    },

    resetView() {
      if (disposed || !shown) return;
      lookFrom(START_VIEW);
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      stopTurning?.();
      presses.stop();
      stopOrientation();
      stopControls();
      stopKeepingToTurning();
      stopFollowingMovingSize();
      guides.dispose();
      // Its canvas goes with its renderer to the next pane, which may be the
      // viewer's: the shapes and the volume are let go of on the way.
      pane.dispose();
    },
  };
}
