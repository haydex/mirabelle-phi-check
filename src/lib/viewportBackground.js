import { cornerstone } from "@/engine/cornerstoneLink";

import { subscribeAppearance } from "@/lib/appearance";

// Cornerstone's own, reached through engine/cornerstoneLink: stand-ins until
// it is loaded.
const { getRenderingEngines } = cornerstone;

/**
 * Gives each Cornerstone viewport the background its element has in CSS.
 *
 * The Appearance option "Viewport background" sets the CSS token
 * --ui-viewport-bg (index.css) to black or to the page background. Cornerstone
 * paints its canvas over that CSS, so the colour has to reach Cornerstone too:
 * when a viewport is created (getViewportBackground, passed as
 * defaultOptions.background) and on every later appearance change
 * (watchViewportBackgrounds). Cornerstone fills with it only where no image is
 * drawn, so the image's own pixels never change.
 */

const BLACK = [0, 0, 0];
// Browsers report a plain colour as rgb(…) and a color-mix() as color(srgb …).
const RGB_COLOR = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/;
const SRGB_COLOR = /^color\(srgb\s+([\d.e+-]+)\s+([\d.e+-]+)\s+([\d.e+-]+)/;

let watching = false;

function toUnitRange(value) {
  return Math.min(1, Math.max(0, value));
}

/** A computed CSS colour as Cornerstone's [r, g, b] in 0–1, or null. */
export function parseCssColor(value) {
  const rgb = RGB_COLOR.exec(value);
  if (rgb) {
    return rgb.slice(1, 4).map((channel) => toUnitRange(Number(channel) / 255));
  }
  const srgb = SRGB_COLOR.exec(value);
  if (srgb) {
    return srgb.slice(1, 4).map((channel) => toUnitRange(Number(channel)));
  }
  return null;
}

/** The background a viewport element shows in CSS, for Cornerstone. */
export function getViewportBackground(element) {
  const value = getComputedStyle(element).backgroundColor;
  const color = parseCssColor(value);
  if (color) return color;
  console.warn(
    `[viewportBackground] Unreadable viewport background "${value}"; using black.`,
  );
  return BLACK;
}

function isSameColor(first, second) {
  return (
    first?.length === second.length &&
    first.every((channel, index) => channel === second[index])
  );
}

function applyViewportBackground(viewport) {
  const background = getViewportBackground(viewport.element);
  if (isSameColor(viewport.options.background, background)) return;
  // Cornerstone paints from options, and viewport.reset() restores
  // defaultOptions, so both need the new colour.
  viewport.options.background = background;
  viewport.defaultOptions.background = background;
  // The CPU fallback has no vtk renderer; it fills from options when it draws.
  if (!viewport.useCPURendering) {
    viewport.getRenderer()?.setBackground(background);
  }
  viewport.render();
}

/** Repaints every viewport on screen in its element's current background. */
export function syncViewportBackgrounds() {
  for (const renderingEngine of getRenderingEngines()) {
    for (const viewport of renderingEngine.getViewports()) {
      if (viewport.element?.isConnected) applyViewportBackground(viewport);
    }
  }
}

/** Follows the theme and the option from now on. Safe to call again. */
export function watchViewportBackgrounds() {
  if (watching) return;
  watching = true;
  subscribeAppearance(syncViewportBackgrounds);
}
