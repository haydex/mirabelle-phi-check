/**
 * Refraction for the floating bars (Appearance > Floating bars): near its
 * edge, a bar shows the image behind it pulled inwards, as the rounded rim of
 * a piece of glass does.
 *
 * An SVG displacement filter does the bending. It needs a picture that says,
 * for each point of the bar, which way to look and how far, so each bar gets a
 * filter of its own, drawn again when the bar changes size. focusDock.css adds
 * the filter to the bar's backdrop through --dock-lens. Only Chromium can use
 * an SVG filter on a backdrop; elsewhere the bars have no refraction.
 */
import { useEffect, useSyncExternalStore } from "react";

import { getAppearance, subscribeAppearance } from "@/lib/appearance";

const SVG = "http://www.w3.org/2000/svg";
const BARS = [
  "#header",
  "#left-panel > .panel-rail",
  "#right-panel > .panel-rail",
  "#operations-panel",
];
// How wide the rim is, and how far it moves the image at 100%, in px.
const RIM = 18;
const REACH = 26;

const canRefract = () =>
  Boolean(
    navigator.userAgentData?.brands.some(({ brand }) => brand === "Chromium"),
  );

function svgElement(name, attributes) {
  const element = document.createElementNS(SVG, name);
  Object.entries(attributes).forEach(([key, value]) =>
    element.setAttribute(key, value),
  );
  return element;
}

/**
 * Where (x, y) is in a rounded box: how deep inside its edge, and the
 * direction of the nearest edge.
 */
function edgeAt(x, y, width, height, radius) {
  const fromX = x - width / 2;
  const fromY = y - height / 2;
  const cornerX = Math.abs(fromX) - (width / 2 - radius);
  const cornerY = Math.abs(fromY) - (height / 2 - radius);
  if (cornerX > 0 && cornerY > 0) {
    const length = Math.hypot(cornerX, cornerY);
    return {
      depth: radius - length,
      towardsX: (Math.sign(fromX) * cornerX) / length,
      towardsY: (Math.sign(fromY) * cornerY) / length,
    };
  }
  const nearSide = cornerX > cornerY;
  return {
    depth: radius - Math.max(cornerX, cornerY),
    towardsX: nearSide ? Math.sign(fromX) : 0,
    towardsY: nearSide ? 0 : Math.sign(fromY),
  };
}

/** The displacement picture: red is sideways, green is up and down. */
function drawMap(width, height, radius) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  const image = context.createImageData(width, height);
  const rim = Math.min(RIM, width / 2, height / 2);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const edge = edgeAt(x + 0.5, y + 0.5, width, height, radius);
      const slope = Math.min(1, Math.max(0, 1 - edge.depth / rim)) ** 2;
      const at = (y * width + x) * 4;
      image.data[at] = 127.5 - 127.5 * slope * edge.towardsX;
      image.data[at + 1] = 127.5 - 127.5 * slope * edge.towardsY;
      image.data[at + 2] = 127;
      image.data[at + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  return canvas.toDataURL();
}

function makeFilter(id, width, height, radius, strength) {
  const size = { x: 0, y: 0, width, height };
  const filter = svgElement("filter", {
    id,
    ...size,
    filterUnits: "userSpaceOnUse",
    "color-interpolation-filters": "sRGB",
  });
  filter.append(
    svgElement("feImage", {
      ...size,
      href: drawMap(width, height, radius),
      preserveAspectRatio: "none",
      result: "map",
    }),
    svgElement("feDisplacementMap", {
      in: "SourceGraphic",
      in2: "map",
      scale: 2 * REACH * strength,
      xChannelSelector: "R",
      yChannelSelector: "G",
    }),
  );
  return filter;
}

/** Puts a lens on every bar, for as long as it is wanted. Returns the stop. */
function followBars(strength) {
  const host = svgElement("svg", { width: 0, height: 0, "aria-hidden": true });
  host.style.position = "absolute";
  document.body.append(host);
  const lenses = new Map();
  let made = 0;
  let frame = 0;

  const drop = (bar) => {
    lenses.get(bar)?.filter.remove();
    lenses.delete(bar);
    bar.style.removeProperty("--dock-lens");
  };
  const fit = (bar) => {
    const width = bar.offsetWidth;
    const height = bar.offsetHeight;
    if (!width || !height) {
      drop(bar);
      return;
    }
    const corner = parseFloat(getComputedStyle(bar).borderTopLeftRadius) || 0;
    const radius = Math.min(corner, width / 2, height / 2);
    const shape = [width, height, radius].join();
    if (lenses.get(bar)?.shape === shape) return;
    drop(bar);
    // A new name each time: Chrome keeps the old picture under an old one.
    made += 1;
    const filter = makeFilter(
      `dock-lens-${made}`,
      width,
      height,
      radius,
      strength,
    );
    host.append(filter);
    lenses.set(bar, { shape, filter });
    bar.style.setProperty("--dock-lens", `url(#${filter.id})`);
  };

  const sizes = new ResizeObserver(schedule);
  function schedule() {
    frame ||= requestAnimationFrame(() => {
      frame = 0;
      const bars = document.querySelectorAll(BARS.join());
      [...lenses.keys()].filter((bar) => !bar.isConnected).forEach(drop);
      bars.forEach((bar) => {
        sizes.observe(bar);
        fit(bar);
      });
    });
  }
  // The review actions and the rails come with the page.
  const changes = new MutationObserver(schedule);
  changes.observe(document.getElementById("app"), {
    childList: true,
    subtree: true,
  });
  schedule();

  return () => {
    cancelAnimationFrame(frame);
    sizes.disconnect();
    changes.disconnect();
    [...lenses.keys()].forEach(drop);
    host.remove();
  };
}

/** The lens on the floating bars, while there are any and it isn't at 0. */
export default function useDockLens(hasDocks) {
  const refraction = useSyncExternalStore(
    subscribeAppearance,
    () => getAppearance().dockRefraction,
  );
  const strength = hasDocks && canRefract() ? refraction / 100 : 0;
  useEffect(
    () => (strength > 0 ? followBars(strength) : undefined),
    [strength],
  );
}
