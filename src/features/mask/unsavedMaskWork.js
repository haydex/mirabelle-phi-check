/**
 * Ask before the tab is closed or reloaded while mask work is unsaved.
 *
 * Mask drafts (lib/maskDrafts) and auto-mask boxes (autoMaskStore) live only in
 * this tab's memory: they survive moving between exams, but a reload, a closed
 * window or typing another address throws them away. Accept, Skip and Not
 * maskable drop an exam's draft, so the prompt only shows while some exam still
 * holds work that was never sent.
 *
 * Browsers show their own wording ("Changes you made may not be saved") and
 * ignore any text the page supplies, so there is no message to pass here.
 *
 * Install once at startup (see index.js).
 */

import { hasAutoMaskDrafts } from "@/features/auto-mask/autoMaskStore";
import { getMaskDraftIds } from "@/lib/maskDrafts";

let installed = false;

export function hasUnsavedMaskWork() {
  return getMaskDraftIds().size > 0 || hasAutoMaskDrafts();
}

function warnIfUnsaved(event) {
  if (!hasUnsavedMaskWork()) return;
  event.preventDefault();
  // Older Chrome and Safari only ask when returnValue is set.
  event.returnValue = true;
}

export default function installUnsavedWorkWarning() {
  if (installed) return;
  installed = true;
  window.addEventListener("beforeunload", warnIfUnsaved);
}
