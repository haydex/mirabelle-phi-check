/**
 * Reload from Full screen. A reload always takes the browser out of full
 * screen, and a page may only ask for it back from a click. So the reload
 * leaves a one-time note in sessionStorage. The next page reads it, opens
 * Full screen in the window and asks the browser again on the first click.
 */
const RESUME_KEY = "mirabelle.focusResume";

export function reloadKeepingFullScreen() {
  try {
    sessionStorage.setItem(RESUME_KEY, "1");
  } catch (error) {
    console.warn(
      "[FocusMode] Couldn't note Full screen for the reload.",
      error,
    );
  }
  window.location.reload();
}

// Read once per page load: the note is removed as it is read.
export function takeFullScreenResume() {
  try {
    const resume = sessionStorage.getItem(RESUME_KEY) === "1";
    sessionStorage.removeItem(RESUME_KEY);
    return resume;
  } catch (error) {
    console.warn("[FocusMode] Couldn't read the Full screen note.", error);
    return false;
  }
}

/**
 * Asks for browser full screen at the next click anywhere except the Full
 * screen button itself (that click leaves Full screen). Returns a cleanup.
 */
export function enterFullScreenOnNextClick(enterFullScreen) {
  const onPointerDown = (event) => {
    if (event.target.closest?.(".focus-mode-toggle")) return;
    document.removeEventListener("pointerdown", onPointerDown, true);
    enterFullScreen();
  };
  document.addEventListener("pointerdown", onPointerDown, true);
  return () => document.removeEventListener("pointerdown", onPointerDown, true);
}
