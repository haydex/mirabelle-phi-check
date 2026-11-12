/**
 * One tooltip for the whole app: the name of the control under the pointer
 * (or under keyboard focus) and the key that works it.
 *
 * A control gets one from `data-tip`, or from the `title` it already has, or,
 * for a button that is only an icon, from its `aria-label`. The title is set
 * aside while the tooltip shows, so the browser's own slow, plain one doesn't
 * come up beside it, and put back afterwards. A control with a shortcut
 * (data-shortcut, see shortcuts.js) shows its keys after the name.
 *
 * Only controls are taken over, never text or pictures, and nothing in the
 * lists that show exam content (explorer tiles, thumbnails, details rows, PHI
 * flags): their titles can hold a series description or a flagged value, and
 * stay the browser's. No tooltip shows while a safe screenshot is open.
 */
import { shortcutKeys } from "./shortcuts";

// What can carry a tooltip.
const CONTROL =
  "button, a[href], summary, select, input, label, [role='button'], [role='tab'], [role='slider'], [role='separator'], [data-tip], .phi-chip, .dock-height-handle, .dock-width-handle";
// Where titles stay with the browser.
const EXAM_CONTENT =
  ".iec-tile, .slice-thumbnail, .detail-item, .phi-card, [data-native-title]";

// A first tooltip waits for the pointer to settle; the next ones, moving along
// a row of buttons, come at once.
const SHOW_DELAY = 420;
const WARM_DELAY = 60;
const WARM_FOR = 700;
const GAP = 8;
const EDGE = 6;

const HELD_TITLE = "data-tip-title";
// A rail icon whose panel is open needs no name: the panel is right beside
// it, under its own title, and a tooltip there would lie over it.
const OPEN_PART = "[data-part-icon][aria-expanded='true']";

function isFrozen() {
  return document.documentElement.dataset.safeShot !== undefined;
}

/** The control to describe for an element under the pointer or focus. */
function controlFor(element) {
  if (!(element instanceof Element)) return null;
  const control = element.closest(CONTROL);
  if (!control || control.closest(EXAM_CONTENT)) return null;
  if (control.matches(OPEN_PART)) return null;
  const text = textOf(control);
  return text ? control : null;
}

function textOf(control) {
  const text =
    control.getAttribute("data-tip") ??
    control.getAttribute(HELD_TITLE) ??
    control.getAttribute("title") ??
    // A button that is only an icon says its name; one with words already has.
    (isIconOnly(control) ? control.getAttribute("aria-label") : null);
  return (text ?? "").trim();
}

const ICON = ".material-symbols-rounded, .material-symbols-outlined";

/** Whether a button shows no words: only an icon (whose name is its text). */
function isIconOnly(control) {
  if (!control.matches("button, a[href], [role='button']")) return false;
  const texts = document.createTreeWalker(control, NodeFilter.SHOW_TEXT);
  for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    if (node.textContent.trim() && !node.parentElement.closest(ICON)) {
      return false;
    }
  }
  return true;
}

function holdTitle(control) {
  const title = control.getAttribute("title");
  if (title === null) return;
  control.setAttribute(HELD_TITLE, title);
  control.removeAttribute("title");
}

function restoreTitle(control) {
  const title = control.getAttribute(HELD_TITLE);
  if (title === null) return;
  control.removeAttribute(HELD_TITLE);
  // A re-render may have given it a newer title meanwhile.
  if (!control.hasAttribute("title")) control.setAttribute("title", title);
}

function fill(tip, control) {
  const label = document.createElement("span");
  label.className = "app-tooltip-label";
  label.textContent = textOf(control);
  const keys = shortcutKeys(control.getAttribute("data-shortcut"));
  const caps = keys.flatMap((key, index) => {
    const cap = document.createElement("kbd");
    cap.textContent = key;
    return index === 0 ? [cap] : [document.createTextNode("or"), cap];
  });
  if (caps.length === 0) {
    tip.replaceChildren(label);
    return;
  }
  const keyRow = document.createElement("span");
  keyRow.className = "app-tooltip-keys";
  keyRow.append(...caps);
  tip.replaceChildren(label, keyRow);
}

/** Beside the control: below it unless told otherwise, flipped where there's no room. */
function place(tip, control) {
  const box = control.getBoundingClientRect();
  const { width, height } = tip.getBoundingClientRect();
  const room = {
    top: box.top,
    bottom: window.innerHeight - box.bottom,
    left: box.left,
    right: window.innerWidth - box.right,
  };
  const opposite = {
    top: "bottom",
    bottom: "top",
    left: "right",
    right: "left",
  };
  const needs = (side) =>
    (side === "top" || side === "bottom" ? height : width) + GAP + EDGE;
  let side = control.getAttribute("data-tip-side") ?? "bottom";
  if (room[side] < needs(side) && room[opposite[side]] >= needs(side)) {
    side = opposite[side];
  }
  const centreX = box.left + box.width / 2 - width / 2;
  const centreY = box.top + box.height / 2 - height / 2;
  const spot = {
    top: [centreX, box.top - GAP - height],
    bottom: [centreX, box.bottom + GAP],
    left: [box.left - GAP - width, centreY],
    right: [box.right + GAP, centreY],
  }[side];
  const clamp = (value, max) => Math.max(EDGE, Math.min(value, max - EDGE));
  tip.style.left = `${Math.round(clamp(spot[0], window.innerWidth - width))}px`;
  tip.style.top = `${Math.round(clamp(spot[1], window.innerHeight - height))}px`;
  tip.dataset.side = side;
}

/** Starts the app's tooltips. Returns the function that stops them. */
export function startTooltips() {
  const tip = document.createElement("div");
  tip.className = "app-tooltip";
  tip.setAttribute("role", "tooltip");
  tip.id = "app-tooltip";
  document.body.append(tip);

  let current = null;
  let pending = null;
  let timer = 0;
  let lastShown = -Infinity;
  let keyboard = false;

  // A control whose words change while its tooltip is up (the PHI chip
  // counts as it scans) gets its title back from React. It is set aside
  // again, and the tooltip says the new words.
  const retitled = new MutationObserver(() => {
    if (!current) return;
    if (current.matches(OPEN_PART)) {
      hide();
      return;
    }
    holdTitle(current);
    fill(tip, current);
    place(tip, current);
  });

  const hide = () => {
    clearTimeout(timer);
    pending = null;
    if (!current) return;
    retitled.disconnect();
    restoreTitle(current);
    current = null;
    lastShown = performance.now();
    tip.removeAttribute("data-shown");
  };

  const show = (control) => {
    pending = null;
    // Its panel may have opened, or the page changed, while it waited.
    if (isFrozen() || !control.isConnected || control.matches(OPEN_PART)) {
      restoreTitle(control);
      return;
    }
    current = control;
    holdTitle(control);
    fill(tip, control);
    tip.setAttribute("data-shown", "");
    place(tip, control);
    retitled.observe(control, {
      attributeFilter: ["title", "data-tip", "aria-expanded"],
    });
  };

  const ask = (control) => {
    if (control === current || control === pending) return;
    clearTimeout(timer);
    const warm = current || performance.now() - lastShown < WARM_FOR;
    if (pending) restoreTitle(pending);
    if (current) hide();
    pending = control;
    // The browser's tooltip would win a race with ours, so the title is set
    // aside from the start.
    holdTitle(control);
    timer = setTimeout(() => show(control), warm ? WARM_DELAY : SHOW_DELAY);
  };

  const cancel = () => {
    if (pending) restoreTitle(pending);
    hide();
  };

  const onPointerOver = (event) => {
    if (event.pointerType === "touch") return;
    const control = controlFor(event.target);
    if (control) ask(control);
    else cancel();
  };
  const onPointerOut = (event) => {
    if (!event.relatedTarget) cancel();
  };
  // A press is the answer to "what does this do", and a scroll moves things.
  const onPress = () => {
    keyboard = false;
    cancel();
  };
  const onKeyDown = (event) => {
    keyboard = event.key === "Tab";
    cancel();
  };
  const onFocusIn = (event) => {
    if (!keyboard) return;
    const control = controlFor(event.target);
    if (control) ask(control);
  };
  const onFocusOut = () => {
    if (keyboard) cancel();
  };

  const listeners = [
    ["pointerover", onPointerOver],
    ["pointerout", onPointerOut],
    ["pointerdown", onPress],
    ["wheel", onPress],
    ["scroll", onPress],
    ["keydown", onKeyDown],
    ["focusin", onFocusIn],
    ["focusout", onFocusOut],
  ];
  for (const [type, handler] of listeners) {
    window.addEventListener(type, handler, { capture: true, passive: true });
  }

  return () => {
    cancel();
    for (const [type, handler] of listeners) {
      window.removeEventListener(type, handler, { capture: true });
    }
    tip.remove();
  };
}
