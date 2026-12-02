import { cornerstoneTools } from "@/engine/cornerstoneLink";

/**
 * The 3D rotate tool, without its own answer to a pane changing size.
 *
 * Cornerstone's tool watches every pane it is active on and, on each resize,
 * resets the camera and puts back only the zoom, the pan and a "rotation" that
 * a 3D pane always reports as 0. Putting that 0 back points the camera's up
 * direction at the one the pane opened with, so a volume the curator has
 * tilted rolls upright again, and the reset moves the point it turns about
 * back to the volume's centre: the view jumps whenever the pane is resized.
 *
 * The rendering engine's own resize (useRendererResize, resizeKeepingZoom)
 * already keeps the whole camera, so the tool's watcher is simply left out.
 */
function defineSteadyTrackballRotateTool() {
  const { TrackballRotateTool } = cornerstoneTools;

  return class SteadyTrackballRotateTool extends TrackballRotateTool {
    constructor(...args) {
      super(...args);
      // The base class assigns this in its constructor, so replace it here.
      this.onSetToolActive = () => {};
    }
  };
}

let steadyTool = null;

/**
 * The tool's class. It extends one of Cornerstone's, which isn't there until
 * Cornerstone is loaded (engine/cornerstoneLink), so it is made the first
 * time it is asked for: call this once Cornerstone is loaded.
 */
export function steadyTrackballRotateTool() {
  steadyTool ??= defineSteadyTrackballRotateTool();
  return steadyTool;
}
