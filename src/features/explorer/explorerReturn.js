/**
 * Where the viewer's close button goes back to: the Explorer page an exam
 * was opened from.
 *
 * Kept in sessionStorage, so it belongs to this tab and outlasts a reload of
 * the viewer. It holds two addresses and nothing else. The button shows on
 * the exam opened from the Explorer and, for a review, on every other exam
 * of that review the curator moves on to with Next or Previous.
 */
import { describeError } from "@/lib/describeError";
import { viewerPathOf } from "./explorerPlaces";

const STORAGE_KEY = "mirabelle.explorer.return";

function readReturn() {
  try {
    const stored = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "null");
    const valid =
      typeof stored?.explorerPath === "string" &&
      typeof stored?.viewerPath === "string";
    return valid ? stored : null;
  } catch (error) {
    console.warn(
      "[explorerReturn] couldn't read where to go back to:",
      describeError(error),
    );
    return null;
  }
}

/**
 * Remember that `place` is being opened from the Explorer page at
 * `explorerPath`, so its viewer can close back to it.
 *
 * @param {object} place a place of explorerPlaces.js
 * @param {string} explorerPath
 */
export function rememberExplorerReturn(place, explorerPath) {
  // An exam seen in a review opens in it: close back from any of its exams.
  const viewerPath = viewerPathOf(
    place.vr ? { ...place, scope: "vr", id: place.vr } : place,
  );
  if (!viewerPath) return;
  try {
    sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ explorerPath, viewerPath }),
    );
  } catch (error) {
    // Private mode or a full quota: the viewer just has no close button.
    console.warn(
      "[explorerReturn] couldn't save where to go back to:",
      describeError(error),
    );
  }
}

/**
 * The Explorer page to close back to from the viewer page at `pathname`, or
 * null if that page wasn't reached from the Explorer.
 *
 * @param {string} pathname without the app's base ("/mira")
 * @returns {string | null}
 */
export function explorerReturnFor(pathname) {
  const stored = readReturn();
  if (!stored) return null;
  const { explorerPath, viewerPath } = stored;
  const within =
    pathname === viewerPath || pathname.startsWith(`${viewerPath}/`);
  return within ? explorerPath : null;
}
