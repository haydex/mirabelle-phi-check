/**
 * Which assistant floats on the page: the curator's 3D plum (MirabellePlum)
 * or the Aurora fruit of light (aurora/AuroraFruit). Kept for this browser in
 * localStorage["mirabelle.assistant.look"]; Aurora until another is chosen
 * (the curator's choice of 2026-12-21).
 */

import { useSyncExternalStore } from "react";

import {
  defaultChoice,
  isOneOf,
  readSavedChoice,
  saveChoice,
} from "@/lib/savedChoice";

export const ASSISTANT_LOOK_KEY = "mirabelle.assistant.look";

export const ASSISTANT_LOOKS = Object.freeze([
  Object.freeze({ value: "plum", label: "3D plum", icon: "view_in_ar" }),
  Object.freeze({ value: "aurora", label: "Aurora", icon: "auto_awesome" }),
]);

const isAssistantLook = isOneOf(ASSISTANT_LOOKS.map(({ value }) => value));

const DEFAULT_LOOK = "aurora";

const listeners = new Set();
let current = null;

export function getAssistantLook() {
  current ??= readSavedChoice(
    ASSISTANT_LOOK_KEY,
    DEFAULT_LOOK,
    isAssistantLook,
  );
  return current;
}

/** Mirabelle's default look: the default setup's, else Aurora. */
export function defaultAssistantLook() {
  return defaultChoice(ASSISTANT_LOOK_KEY, DEFAULT_LOOK, isAssistantLook);
}

/** @param {"plum" | "aurora"} look */
export function setAssistantLook(look) {
  if (!isAssistantLook(look)) {
    throw new RangeError(`No assistant look is called ${look}`);
  }
  if (look === getAssistantLook()) return;
  current = look;
  saveChoice(ASSISTANT_LOOK_KEY, look);
  listeners.forEach((listener) => listener());
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The assistant's look, kept up to date. */
export function useAssistantLook() {
  return useSyncExternalStore(subscribe, getAssistantLook);
}
