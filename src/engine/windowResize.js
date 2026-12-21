/**
 * A pane's answer to the window being resized: a change of screen or of
 * browser zoom changes the pixels per CSS pixel, which its ResizeObserver
 * doesn't report.
 *
 * The pane measures itself a frame later, not at once. Exam pages send a
 * resize of their own as they open, while their layout is still settling,
 * and a pane measured then can read a size it only has for that instant
 * (0 tall). Its ResizeObserver never sees that size, so nothing would put
 * it right: a pane kept from the last page (HeldViewer) stayed 1 pixel tall
 * and drew nothing.
 *
 * @param {() => void} fit Measures the pane and sizes its canvas.
 * @returns {() => void} Stops listening.
 */
export function fitAfterWindowResize(fit) {
  let frame = 0;
  const fitNextFrame = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      frame = 0;
      fit();
    });
  };
  window.addEventListener("resize", fitNextFrame);
  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener("resize", fitNextFrame);
  };
}
