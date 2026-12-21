/**
 * What the curator does to the fruit on the Aurora Studio's stage, passed on
 * to the floating assistant as it happens, so it turns with the stage's fruit.
 *
 * The look itself (spin, the move, the colours) already reaches it through
 * auroraStore; this carries what isn't part of the look: a press, a drag, the
 * release, a view reset and the energy pulse. With no floating Aurora on the
 * page nobody listens, and telling does nothing.
 */

const listeners = new Set();

/**
 * @param {{ kind: "press" | "release" | "reset" | "pulse" }
 *   | { kind: "drag", dx: number, dy: number }} action - A drag is in CSS
 *   pixels, as auroraScene's dragBy takes it.
 */
export function tellFloatingFruit(action) {
  listeners.forEach((listener) => listener(action));
}

/** Calls `listener` with each action; returns the function that stops it. */
export function onStageAction(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
