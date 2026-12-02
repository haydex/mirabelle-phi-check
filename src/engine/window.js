/**
 * A window (centre and width, as DICOM gives it) and the range of values it
 * shows from black to white, converted the way Cornerstone converts them, so
 * a window reads the same in either engine.
 */

/** The window that shows values from `low` to `high`. */
export function rangeAsWindow(low, high) {
  return {
    windowWidth: Math.abs(high - low) + 1,
    windowCenter: (low + high + 1) / 2,
  };
}

/** The values a window shows as black (`lower`) and as white (`upper`). */
export function windowAsRange(windowWidth, windowCenter) {
  return {
    lower: windowCenter - 0.5 - (windowWidth - 1) / 2,
    upper: windowCenter - 0.5 + (windowWidth - 1) / 2,
  };
}
