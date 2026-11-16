import { useEffect, useRef } from "react";
import { useHotkeys } from "react-hotkeys-hook";

import { flashShortcut, showKeyNote } from "./keyFeedback";
import { registerShortcut } from "./shortcutRegistry";
import { SHORTCUTS, shortcutKeys } from "./shortcuts";

/**
 * Binds a shortcut from the catalog (shortcuts.js) to what it does here, for
 * as long as the component is mounted and `enabled`.
 *
 * The key press flashes the shortcut's button, or says what happened in a
 * short note when the button isn't on screen. `handler` can return the words
 * for that note ("Selection hidden"); otherwise the note is the shortcut's
 * name. Returning false says nothing happened, and shows nothing.
 *
 * The shortcut sheet can run the same handler (shortcutRegistry).
 */
export default function useShortcut(id, handler, { enabled = true } = {}) {
  const shortcut = SHORTCUTS[id];
  // useHotkeys keeps the callback from its first render, so the handler of
  // the latest render is reached through a ref.
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  const run = useRef(() => {
    const result = handlerRef.current();
    if (result === false) return result;
    const flashed = flashShortcut(id);
    const says = typeof result === "string";
    if (says || !flashed) {
      showKeyNote(says ? result : shortcut.label, shortcutKeys(id).slice(0, 1));
    }
    return result;
  }).current;

  useHotkeys(shortcut.keys, () => run(), {
    enabled,
    useKey: shortcut.useKey,
    preventDefault: shortcut.preventDefault,
    // A chord that can't be typed (⌘K) may work while the cursor is in a field.
    enableOnFormTags: shortcut.inFields ?? false,
    // Holding a key is one press, except where stepping is the point.
    ignoreEventWhen: shortcut.repeats ? undefined : (event) => event.repeat,
  });

  useEffect(
    () => (enabled ? registerShortcut(id, run) : undefined),
    [id, enabled, run],
  );
}

/**
 * The same binding as a component, for a list of shortcuts whose length
 * changes (hooks can't be called in a loop).
 */
export function ShortcutBinding({ id, onTrigger, enabled = true }) {
  useShortcut(id, onTrigger, { enabled });
  return null;
}
