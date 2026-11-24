import { useLayoutEffect } from "react";

/**
 * A pop-up a control opens (the Memory panel, say) floats over the page and
 * takes no room in the bar, so where it ends says nothing about the fit.
 */
function takesRoomInBar(child) {
  const { position } = getComputedStyle(child);
  return position !== "fixed" && position !== "absolute";
}

/** True when one of the bar's own children ends past the bar's inner edge. */
export function childrenStickOut(bar) {
  const style = getComputedStyle(bar);
  const innerRight =
    bar.getBoundingClientRect().right -
    parseFloat(style.paddingRight) -
    parseFloat(style.borderRightWidth);
  return [...bar.children]
    .filter(takesRoomInBar)
    .some((child) => child.getBoundingClientRect().right > innerRight + 0.5);
}

function writeLevel(bar, level) {
  if (level === 0) {
    bar.removeAttribute("data-fit");
    return;
  }
  // "1 2 3" for level 3, so a rule for `[data-fit~="2"]` holds from level 2 up.
  bar.setAttribute(
    "data-fit",
    Array.from({ length: level }, (_, index) => index + 1).join(" "),
  );
}

/**
 * Lets a bar give up room in steps instead of wrapping or running off the
 * screen. It starts with everything shown and, while `isCramped` says the bar
 * is too full, moves up one level at a time, to `maxLevel` at most. The bar's
 * stylesheet says what each level gives up (`[data-fit~="1"]`, `~="2"`, ...).
 *
 * Measured, not set by window width, because what a bar holds changes with
 * the page, the PHI findings, the interface size and the columns' widths.
 * The levels are tried before the browser paints, so no in-between state
 * shows. It runs again when the bar's size or its contents change.
 *
 * `minLevel` is where the bar starts instead of with everything shown: Full
 * screen's Dock style keeps its bars as icons however much room there is.
 */
export default function useFitLevel(
  ref,
  maxLevel,
  isCramped = childrenStickOut,
  minLevel = 0,
) {
  useLayoutEffect(() => {
    const bar = ref.current;
    if (!bar) return undefined;

    const fit = () => {
      // A width that is easing to its new value would be measured at its old
      // one, so nothing eases while the levels are tried (see index.css).
      bar.setAttribute("data-fitting", "");
      let level = Math.min(minLevel, maxLevel);
      writeLevel(bar, level);
      while (level < maxLevel && isCramped(bar)) {
        level += 1;
        writeLevel(bar, level);
      }
      bar.removeAttribute("data-fitting");
    };

    fit();
    // The children are watched as well as the bar: an icon font that arrives
    // late, or a new interface size, changes their widths and not the bar's.
    // Trying the levels ends with the children at the sizes last reported,
    // so a fit doesn't call for another.
    const sizeObserver = new ResizeObserver(fit);
    const watched = new WeakSet();
    const watchChildren = () => {
      for (const child of bar.children) {
        if (watched.has(child)) continue;
        watched.add(child);
        sizeObserver.observe(child);
      }
    };
    sizeObserver.observe(bar);
    watchChildren();
    // Attributes are left out: the levels are attributes of the bar itself.
    const contentObserver = new MutationObserver(() => {
      watchChildren();
      fit();
    });
    contentObserver.observe(bar, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    return () => {
      sizeObserver.disconnect();
      contentObserver.disconnect();
    };
  }, [ref, maxLevel, isCramped, minLevel]);
}
