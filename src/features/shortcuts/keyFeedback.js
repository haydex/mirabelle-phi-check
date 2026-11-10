/**
 * Shows the curator what a key press did, so working from the keyboard is as
 * legible as clicking.
 *
 * - The button a shortcut stands for flashes when its key is pressed (any
 *   element carrying that shortcut's data-shortcut), whoever bound the key.
 * - When that button isn't on screen (its panel is folded away, or the
 *   shortcut has none), a short note says what happened instead.
 *
 * Nothing here runs a shortcut: it only watches the same key presses.
 */
import { SHORTCUTS, matchesKeyEvent } from "./shortcuts";

// react-hotkeys-hook leaves these alone, so the shortcut won't have run.
const FORM_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);
const FORM_ROLES = new Set([
  "searchbox",
  "slider",
  "spinbutton",
  "menuitem",
  "menuitemcheckbox",
  "menuitemradio",
  "option",
  "radio",
  "textbox",
]);
const NOTE_MS = 1100;

export function takesTyping(element) {
  if (!(element instanceof Element)) return false;
  return (
    FORM_TAGS.has(element.tagName) ||
    FORM_ROLES.has(element.getAttribute("role")) ||
    element.isContentEditable
  );
}

function motionScale() {
  const value = getComputedStyle(document.documentElement).getPropertyValue(
    "--motion-scale",
  );
  return value.trim() === "0" ? 0 : 1;
}

function isOnScreen(element) {
  if (element.getClientRects().length === 0) return false;
  return getComputedStyle(element).visibility !== "hidden";
}

/** A ring that spreads from the button and fades, and a small press. */
function flash(element) {
  const moving = motionScale() === 1;
  element.animate(
    [
      {
        boxShadow:
          "0 0 0 0 color-mix(in srgb, var(--ui-accent) 80%, transparent)",
        scale: moving ? 0.94 : 1,
      },
      {
        boxShadow:
          "0 0 0 7px color-mix(in srgb, var(--ui-accent) 0%, transparent)",
        scale: 1,
      },
    ],
    { duration: moving ? 320 : 160, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
  );
}

/**
 * Flashes the buttons that stand for a shortcut. Returns whether any was on
 * screen to flash.
 */
export function flashShortcut(id) {
  let flashed = false;
  for (const button of document.querySelectorAll(`[data-shortcut="${id}"]`)) {
    if (button.disabled || !isOnScreen(button)) continue;
    flash(button);
    flashed = true;
  }
  return flashed;
}

// ————— The note —————

let noteElement = null;
let noteTimer = 0;

function noteHost() {
  if (!noteElement) {
    noteElement = document.createElement("div");
    noteElement.className = "key-note";
    noteElement.setAttribute("role", "status");
    noteElement.setAttribute("aria-live", "polite");
    document.body.append(noteElement);
  }
  return noteElement;
}

/** Says, briefly and out of the way, what a key press did. */
export function showKeyNote(text, keys = []) {
  const host = noteHost();
  host.replaceChildren(
    ...keys.map((key) => {
      const cap = document.createElement("kbd");
      cap.textContent = key;
      return cap;
    }),
    document.createTextNode(text),
  );
  // Restart the entrance for a second press in a row.
  host.removeAttribute("data-shown");
  void host.offsetWidth;
  host.setAttribute("data-shown", "");
  clearTimeout(noteTimer);
  noteTimer = setTimeout(() => host.removeAttribute("data-shown"), NOTE_MS);
}

/**
 * Watches key presses for the shortcuts the review pages bind themselves, and
 * flashes their buttons. (useShortcut gives its own shortcuts their feedback,
 * since it knows what they did.) Returns the function that stops.
 */
export function watchKeyPresses() {
  const onKeyDown = (event) => {
    if (event.repeat || takesTyping(event.target)) return;
    if (document.documentElement.dataset.safeShot !== undefined) return;
    for (const [id, shortcut] of Object.entries(SHORTCUTS)) {
      if (shortcut.external && matchesKeyEvent(shortcut, event)) {
        flashShortcut(id);
      }
    }
  };
  // On document, in the bubble phase, where react-hotkeys-hook listens: a
  // part of the page that keeps its keys to itself (the assistant, the
  // shortcut sheet) stops them reaching either.
  document.addEventListener("keydown", onKeyDown);
  return () => document.removeEventListener("keydown", onKeyDown);
}
