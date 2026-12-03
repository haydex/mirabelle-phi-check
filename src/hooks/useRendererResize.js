import { useEffect } from "react";

import { Enums } from "@/engine/enums";

// Cornerstone gives each canvas clientWidth x devicePixelRatio pixels. Setting
// a canvas's size clears it, even to the same size, so skip resizes that
// would change nothing.
const canvasNeedsResize = ({ canvas }) => {
  const ratio = window.devicePixelRatio || 1;
  return (
    canvas.width !== Math.trunc(canvas.clientWidth * ratio) ||
    canvas.height !== Math.trunc(canvas.clientHeight * ratio)
  );
};

export default function useRendererResize(renderingEngine) {
  useEffect(() => {
    if (!renderingEngine) return;
    let timer;

    const onResize = () => {
      if (renderingEngine.hasBeenDestroyed) return;
      if (!renderingEngine.getViewports().some(canvasNeedsResize)) return;
      // Cornerstone 4 dropped getStackViewports: the kinds are told apart here.
      const stacks = renderingEngine
        .getViewports()
        .filter((viewport) => viewport.type === Enums.ViewportType.STACK)
        .filter((viewport) => viewport.getCornerstoneImage());
      const zooms = stacks.map((viewport) => viewport.getZoom());

      // first arg = force rerender, second = preserve aspect/FOV
      renderingEngine.resize(true, true);

      // Preserving the camera keeps the image's size on screen, which crops it
      // once the pane is narrower than the image. A stack keeps its zoom
      // relative to the pane's new fit instead.
      stacks.forEach((viewport, index) => {
        viewport.setZoom(zooms[index]);
        viewport.render();
      });
    };

    // resize() clears the canvases and Cornerstone redraws them in its next
    // animation frame. Started from the window's resize event or from a task,
    // that redraw comes before the browser paints. Started from inside an
    // animation frame or a ResizeObserver callback, it comes a frame late, and
    // the blank canvas is painted first: the viewports flicker black.
    //
    // Filters, sidebars and the saved interface size resize a viewport without
    // resizing the browser window. The observer reports those, and window
    // resizes again, so it hands off to a task, and onResize skips a size the
    // window handler has already applied.
    const onElementResize = () => {
      clearTimeout(timer);
      timer = setTimeout(onResize);
    };
    const observer = new ResizeObserver(onElementResize);
    document
      .querySelectorAll("#volume-view, #stack-view, .viewport")
      .forEach((element) => observer.observe(element));

    window.addEventListener("resize", onResize);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
      window.removeEventListener("resize", onResize);
    };
  }, [renderingEngine]);
}
