/**
 * Lets Settings work the same buttons as the row under the assistant
 * (AssistantLauncher.jsx): the launcher publishes whether it is hidden and its
 * size, and runs the commands sent here. Nothing is saved here; the launcher
 * keeps saving as it always has.
 */
import { useSyncExternalStore } from "react";

let state = { mounted: false, stowed: false, size: 0, min: 0, max: 0 };
const listeners = new Set();
let handler = null;

function notify() {
  listeners.forEach((listener) => listener());
}

/** Called by the launcher on each change; `null` when it unmounts. */
export function publishAssistantState(next) {
  state = next ? { mounted: true, ...next } : { ...state, mounted: false };
  notify();
}

/** The launcher's command runner, or null when it unmounts. */
export function setAssistantCommandHandler(next) {
  handler = next;
}

/** "reset" | "toggleStowed" | "turn" | "size" (with a value in px). */
export function sendAssistantCommand(command, value) {
  if (!handler) {
    console.warn(`[assistant] no assistant on the page for "${command}"`);
    return;
  }
  handler(command, value);
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useAssistantState() {
  return useSyncExternalStore(subscribe, () => state);
}
