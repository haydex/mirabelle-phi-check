/**
 * How much the decorative and preview 3D pictures may ask of the graphics
 * card: the home page's figure, the Explorer's 3D preview and turning cards,
 * and the Aurora assistant. The exam viewer's own panes are not changed.
 *
 * "auto" picks Light on a small or old computer and Balanced on others.
 * Each picture reads the profile when it starts and follows changes live.
 */

import { useSyncExternalStore } from "react";

import { isOneOf, readSavedChoice, saveChoice } from "@/lib/savedChoice";

export const GRAPHICS_STORAGE_KEY = "mirabelle.graphicsQuality";

export const GRAPHICS_CHOICES = Object.freeze([
  { value: "auto", label: "Auto", icon: "auto_mode" },
  { value: "light", label: "Light", icon: "eco" },
  { value: "balanced", label: "Balanced", icon: "balance" },
  { value: "sharp", label: "Sharp", icon: "high_quality" },
]);

const isChoice = isOneOf(GRAPHICS_CHOICES.map(({ value }) => value));

/**
 * pixelRatio: most canvas pixels per screen point, at rest.
 * movingRatio: while the picture turns or is dragged (sharpens on rest).
 * volumeDetail: ray-march steps per voxel side (the shader's 1.6 at Sharp).
 * volumeVoxels: the longest side the steps are counted for.
 * glow, samples: the home figure's bloom and multisampling.
 * fps: most frames a second for a picture that turns by itself (the home
 *   figure, the Explorer's preview). The Aurora assistant sets her own
 *   (aurora/auroraDrawing): she takes her pixels from here, and the light
 *   drawing when Light is chosen.
 */
const PROFILES = Object.freeze({
  light: Object.freeze({
    pixelRatio: 1,
    movingRatio: 0.5,
    volumeDetail: 0.8,
    volumeVoxels: 128,
    glow: false,
    samples: 0,
    fps: 20,
  }),
  balanced: Object.freeze({
    pixelRatio: 1.25,
    movingRatio: 0.75,
    volumeDetail: 1.2,
    volumeVoxels: 160,
    glow: true,
    samples: 2,
    fps: 30,
  }),
  sharp: Object.freeze({
    pixelRatio: 2,
    movingRatio: 2,
    volumeDetail: 1.6,
    volumeVoxels: 200,
    glow: true,
    samples: 4,
    fps: 60,
  }),
});

function looksLikeSmallComputer() {
  const cores = navigator.hardwareConcurrency || 4;
  const memory = navigator.deviceMemory || 8;
  return cores <= 4 || memory <= 4;
}

let choice = readSavedChoice(GRAPHICS_STORAGE_KEY, "auto", isChoice);
const listeners = new Set();

export function getGraphicsChoice() {
  return choice;
}

export function setGraphicsChoice(next) {
  if (!isChoice(next) || next === choice) return;
  choice = next;
  saveChoice(GRAPHICS_STORAGE_KEY, next);
  listeners.forEach((listener) => listener());
}

/** The quality in force, by name: Auto resolved to "light" or "balanced". */
export function getGraphicsLevel() {
  if (choice !== "auto") return choice;
  return looksLikeSmallComputer() ? "light" : "balanced";
}

/** The profile in force: Auto resolved to Light or Balanced. */
export function getGraphicsProfile() {
  return PROFILES[getGraphicsLevel()];
}

/** Calls `listener` whenever the choice changes; returns the unsubscribe. */
export function subscribeGraphics(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useGraphicsChoice() {
  return useSyncExternalStore(subscribeGraphics, getGraphicsChoice);
}

/** The screen's pixel ratio, capped by `cap`. */
export function cappedPixelRatio(cap) {
  return Math.min(window.devicePixelRatio || 1, cap);
}
