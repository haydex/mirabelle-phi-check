/**
 * How much memory the exam cache may use, and the curator's choice of it.
 *
 * The limit covers what cached exams really hold (lib/examMemory): decoded
 * pixels, the files they came from, and 3D textures. It decides how many
 * exams stay cached for a quick return. The exam on screen always loads, even
 * when it is larger than the limit by itself (makeRoom in utilities.js).
 *
 * The default is the lowest level, Low: the least memory, so a curator's
 * low-spec computer copes without anyone changing a setting.
 *
 * Auto goes by the computer's memory. Browsers don't expose true available
 * memory. The only broad signal is navigator.deviceMemory (Chrome/Edge only):
 * the approximate *total* device RAM in GiB, rounded down and capped by the
 * browser. So Auto is deliberately conservative: a quarter of the reported
 * RAM, between 1 and 8 GB, and 2 GB where the API is missing (Firefox/Safari).
 *
 * The choice is saved in localStorage["mirabelle.cacheGB"]: a number of GB,
 * or "auto". Nothing saved means the default: the default setup's choice
 * (defaultSetup.json), or Low when it has none. Curators set it in the
 * header's Memory panel (components/CachePanel).
 */

import { cornerstonePackagesIfLoaded } from "@/engine/cornerstoneLink";

import { DEFAULT_SETUP_VALUES } from "@/features/settings/defaultSetup";
import { describeError } from "@/lib/describeError";

const ONE_GB = 1024 ** 3;
const STORAGE_KEY = "mirabelle.cacheGB";
const MIN_GB = 0.5;
const MAX_GB = 32;
const AUTO_MIN_GB = 1;
const AUTO_MAX_GB = 8;
const AUTO_UNKNOWN_GB = 2;
// Cornerstone refuses decoded pixels past its own maximum. That stays a last
// guard against an exam the computer can't hold: half the reported RAM, in
// this range, or Cornerstone's own 3 GB where the RAM isn't reported.
const PIXEL_CEILING_MIN_GB = 0.5;
const PIXEL_CEILING_MAX_GB = 4;
const PIXEL_CEILING_UNKNOWN_GB = 3;

/**
 * The most bytes of pixels and files the cached exams may hold in the page,
 * whatever the limit. Chrome gives one tab at most 16 GB of buffers, however
 * much memory the computer has, and rounds each one up: CT slices (0.5 MB)
 * ran out at 12 GB and 2 MB images at 8 GB (measured, Chrome 159, 64 GB Mac).
 * Past that, images fail to load. 3D textures are outside it, so they count
 * against the limit only. This is why no level goes past 16 GB.
 */
export const PAGE_CEILING_BYTES = 7 * ONE_GB;

/** The choice that goes by the computer's memory. */
export const AUTO_LIMIT = "auto";

/**
 * The limits offered in the Memory panel, besides Auto. The first, the least
 * memory, is the default when the default setup names none.
 */
export const MEMORY_LEVELS = Object.freeze([
  Object.freeze({ id: "low", label: "Low", gb: 1 }),
  Object.freeze({ id: "medium", label: "Medium", gb: 2 }),
  Object.freeze({ id: "high", label: "High", gb: 4 }),
  Object.freeze({ id: "extra", label: "Extra", gb: 8 }),
  Object.freeze({ id: "max", label: "Max", gb: 16 }),
]);

const listeners = new Set();
// Replaced only when the choice changes, so useSyncExternalStore's snapshot
// stays the same object between changes.
let snapshot = null;

const clamp = (value, low, high) => Math.min(Math.max(value, low), high);

function isValidLimitGb(gb) {
  return Number.isFinite(gb) && gb >= MIN_GB && gb <= MAX_GB;
}

function isValidChoice(choice) {
  return choice === AUTO_LIMIT || isValidLimitGb(choice);
}

// "auto" or a number of GB, from the text it is stored as; null for none.
function choiceFrom(raw) {
  if (!raw) return null;
  if (raw === AUTO_LIMIT) return AUTO_LIMIT;
  const gb = Number.parseFloat(raw);
  if (!isValidLimitGb(gb)) {
    console.warn(`[cacheSizing] ignoring invalid ${STORAGE_KEY}:`, raw);
    return null;
  }
  return gb;
}

// The limit while nothing is saved, and what "Reset to defaults" goes back to.
const DEFAULT_CHOICE =
  choiceFrom(DEFAULT_SETUP_VALUES[STORAGE_KEY]) ?? MEMORY_LEVELS[0].gb;

// "auto", a number of GB, or null for nothing saved.
function readSavedChoice() {
  let raw;
  try {
    raw = window.localStorage?.getItem(STORAGE_KEY);
  } catch (error) {
    // Storage can be unavailable (e.g. privacy mode); fall back to the default.
    console.warn(
      "[cacheSizing] localStorage unavailable:",
      describeError(error),
    );
    return null;
  }
  return choiceFrom(raw);
}

function saveChoice(choice) {
  try {
    if (choice === null) window.localStorage?.removeItem(STORAGE_KEY);
    else window.localStorage?.setItem(STORAGE_KEY, String(choice));
  } catch (error) {
    // The choice still applies to this tab.
    console.warn(
      "[cacheSizing] couldn't save the memory limit:",
      describeError(error),
    );
  }
}

function autoLimitGb() {
  const deviceMemoryGb = navigator.deviceMemory;
  if (!deviceMemoryGb) return AUTO_UNKNOWN_GB;
  return clamp(deviceMemoryGb / 4, AUTO_MIN_GB, AUTO_MAX_GB);
}

function pixelCeilingGb(limitGb) {
  const deviceMemoryGb = navigator.deviceMemory;
  const deviceCeilingGb = deviceMemoryGb
    ? clamp(deviceMemoryGb / 2, PIXEL_CEILING_MIN_GB, PIXEL_CEILING_MAX_GB)
    : PIXEL_CEILING_UNKNOWN_GB;
  return Math.max(deviceCeilingGb, limitGb);
}

function buildSnapshot(savedChoice) {
  const autoGb = autoLimitGb();
  const choice = savedChoice ?? DEFAULT_CHOICE;
  const limitGb = choice === AUTO_LIMIT ? autoGb : choice;
  return Object.freeze({
    // "auto" or a number of GB: the curator's choice, or the default's.
    choice,
    // Whether the default is in force: nothing saved, or the same choice.
    isDefault: choice === DEFAULT_CHOICE,
    autoGb,
    // Whether Auto could go by the computer's memory (see autoLimitGb).
    autoKnowsMemory: Boolean(navigator.deviceMemory),
    limitGb,
    limitBytes: limitGb * ONE_GB,
  });
}

/**
 * The memory limit in force.
 *
 * @returns {{ choice: "auto" | number, isDefault: boolean, autoGb: number, autoKnowsMemory: boolean, limitGb: number, limitBytes: number }}
 */
export function getMemoryLimit() {
  snapshot ??= buildSnapshot(readSavedChoice());
  return snapshot;
}

/**
 * The most bytes of pixels one exam may hold: what Cornerstone's image cache
 * is sized to, and what the Native renderer's NIfTI loader refuses a volume
 * past.
 */
export function pixelCeilingBytes() {
  return pixelCeilingGb(getMemoryLimit().limitGb) * ONE_GB;
}

/** Subscribe to changes of the limit; returns an unsubscribe. */
export function subscribeMemoryLimit(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Cornerstone's own ceiling, when Cornerstone is in the page. Its start-up
// sets it too (configureCacheSize), so a limit chosen before then isn't lost.
function applyPixelCeiling() {
  const { limitGb } = getMemoryLimit();
  cornerstonePackagesIfLoaded()?.core.cache.setMaxCacheSize(
    pixelCeilingGb(limitGb) * ONE_GB,
  );
}

/**
 * Choose the memory limit, and save the choice for this browser.
 *
 * @param {"auto" | number | null} choice Auto, a number of GB, or null for
 *   the default
 */
export function setMemoryLimit(choice) {
  if (choice !== null && !isValidChoice(choice)) {
    throw new RangeError(
      `A memory limit is "${AUTO_LIMIT}" or ${MIN_GB} to ${MAX_GB} GB, not ${choice}`,
    );
  }
  saveChoice(choice);
  snapshot = buildSnapshot(choice);
  applyPixelCeiling();
  listeners.forEach((listener) => listener());
}

/** Apply the saved limit. Call once at startup, before any volume loads. */
export function configureCacheSize() {
  applyPixelCeiling();
  const { choice, isDefault, limitGb } = getMemoryLimit();
  const source =
    choice === AUTO_LIMIT ? "auto" : isDefault ? "default" : "chosen";
  console.log(
    `[cacheSizing] exam memory limit ${limitGb} GB (${source}); device reports ${
      navigator.deviceMemory ?? "no"
    } GB RAM`,
  );
}

export default configureCacheSize;
