/**
 * The Aurora looks the curator saved by name in the Studio's Saved page, and
 * the .json files they go out and come back in as.
 *
 * Kept for this browser in localStorage["mirabelle.assistant.auroraLooks"]
 * (in Saved setups' settings too). A file holds one look and the view it was
 * seen from, nothing else; every look is checked key by key when read
 * (cleanLook), so a hand-edited file can't break the fruit.
 */

import { useSyncExternalStore } from "react";

import { readSavedChoice, saveChoice } from "@/lib/savedChoice";

import { cleanLook, isLookObject } from "./auroraLook";
import { forgetLookFileFolder, writeToLookFolder } from "./auroraLookFolder";
import { defaultAuroraLook, getAuroraLook } from "./auroraStore";

export const AURORA_LOOKS_KEY = "mirabelle.assistant.auroraLooks";

const FILE_KIND = "mirabelle-aurora-look";
const FILE_VERSION = 1;
const MAX_FILE_BYTES = 256 * 1024;
const MAX_LOOKS = 60;
export const LOOK_NAME_LIMIT = 40;

/** A file the Studio can't take, with words the curator can read. */
export class AuroraLookFileError extends Error {
  name = "AuroraLookFileError";
}

const listeners = new Set();
let looks;

function emit() {
  listeners.forEach((listener) => listener());
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function cleanLookName(value) {
  return typeof value === "string"
    ? value.replace(/\s+/g, " ").trim().slice(0, LOOK_NAME_LIMIT)
    : "";
}

const finiteOr = (value, fallback) =>
  Number.isFinite(value) ? value : fallback;

function cleanView(value) {
  const view = isLookObject(value) ? value : {};
  return Object.freeze({
    pitch: finiteOr(view.pitch, 0),
    yaw: finiteOr(view.yaw, 0),
    zoom: finiteOr(view.zoom, 1),
  });
}

function validDate(value) {
  return typeof value === "string" && !Number.isNaN(Date.parse(value))
    ? value
    : new Date().toISOString();
}

/**
 * Where a look last went out as, or came in from, a file: its name, the
 * folder's name (null = the browser's Downloads folder, undefined = not
 * known, as for an import) and when.
 */
function cleanFile(value) {
  if (!isLookObject(value) || typeof value.name !== "string") return undefined;
  return Object.freeze({
    name: value.name.slice(0, 200),
    folder: typeof value.folder === "string" ? value.folder : null,
    folderKnown: value.folderKnown !== false,
    imported: value.imported === true,
    at: validDate(value.at),
  });
}

function cleanSaved(value) {
  if (!isLookObject(value) || !isLookObject(value.look)) return null;
  const name = cleanLookName(value.name);
  if (!name) return null;
  return Object.freeze({
    id: typeof value.id === "string" && value.id ? value.id : newId(),
    name,
    savedAt: validDate(value.savedAt),
    look: cleanLook(value.look, defaultAuroraLook()),
    view: cleanView(value.view),
    file: cleanFile(value.file),
  });
}

const newId = () =>
  globalThis.crypto?.randomUUID?.() ??
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

export function getAuroraLooks() {
  looks ??= Object.freeze(
    readSavedChoice(AURORA_LOOKS_KEY, [], Array.isArray)
      .map(cleanSaved)
      .filter(Boolean)
      .slice(0, MAX_LOOKS),
  );
  return looks;
}

function writeLooks(next) {
  looks = Object.freeze(next.slice(0, MAX_LOOKS));
  saveChoice(AURORA_LOOKS_KEY, looks);
  emit();
}

/** `name`, or `name (2)`, `name (3)`… when another look has it. */
function unusedName(name, exceptId) {
  const taken = new Set(
    getAuroraLooks()
      .filter((saved) => saved.id !== exceptId)
      .map((saved) => saved.name.toLowerCase()),
  );
  if (!taken.has(name.toLowerCase())) return name;
  for (let count = 2; ; count += 1) {
    const suffix = ` (${count})`;
    const candidate = `${name.slice(0, LOOK_NAME_LIMIT - suffix.length)}${suffix}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

/** A name for the next look: "Look 1", "Look 2"… */
export function nextLookName() {
  return unusedName(`Look ${getAuroraLooks().length + 1}`);
}

/**
 * Saves the look as it is now, seen from `view`, first in the list. Returns
 * the saved look.
 */
export function saveCurrentLook(name, view) {
  const saved = cleanSaved({
    id: newId(),
    name: unusedName(cleanLookName(name) || nextLookName()),
    savedAt: new Date().toISOString(),
    look: getAuroraLook(),
    view,
  });
  writeLooks([saved, ...getAuroraLooks()]);
  return saved;
}

/** Writes the look as it is now over the saved look `id`, keeping its name. */
export function overwriteLook(id, view) {
  writeLooks(
    getAuroraLooks().map((saved) =>
      saved.id === id
        ? cleanSaved({
            ...saved,
            savedAt: new Date().toISOString(),
            look: getAuroraLook(),
            view,
          })
        : saved,
    ),
  );
}

/** Returns the name it got, which differs when another look has `name`. */
export function renameLook(id, name) {
  const clean = cleanLookName(name);
  const saved = getAuroraLooks().find((each) => each.id === id);
  if (!clean || !saved) return saved?.name;
  const unused = unusedName(clean, id);
  writeLooks(
    getAuroraLooks().map((each) =>
      each.id === id ? Object.freeze({ ...each, name: unused }) : each,
    ),
  );
  return unused;
}

export function deleteLook(id) {
  writeLooks(getAuroraLooks().filter((saved) => saved.id !== id));
  forgetLookFileFolder(id).catch((error) =>
    console.warn("[auroraLooks] couldn't forget a look's folder:", error),
  );
}

function rememberFile(id, file) {
  writeLooks(
    getAuroraLooks().map((saved) =>
      saved.id === id
        ? Object.freeze({ ...saved, file: cleanFile(file) })
        : saved,
    ),
  );
}

export function useAuroraLooks() {
  return useSyncExternalStore(subscribe, getAuroraLooks);
}

// ————— Files —————

function fileNameFor(name, savedAt) {
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "look";
  // The curator's own calendar day ("en-CA" writes it as YYYY-MM-DD).
  const day = new Date(savedAt).toLocaleDateString("en-CA");
  return `mirabelle-aurora-${slug}-${day}.json`;
}

function download(fileName, text) {
  const url = URL.createObjectURL(
    new Blob([text], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  // The download has its own copy once it starts.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Writes a saved look as a .json file into the picked folder, else downloads
 * it. Returns { fileName, folderName }; folderName is null for Downloads.
 */
export async function exportLook({ id, name, savedAt, look, view }) {
  const file = {
    kind: FILE_KIND,
    version: FILE_VERSION,
    name,
    savedAt,
    look,
    view,
  };
  const fileName = fileNameFor(name, savedAt);
  const text = `${JSON.stringify(file, null, 2)}\n`;
  const folderName = await writeToLookFolder(fileName, text, id);
  if (!folderName) download(fileName, text);
  if (id) {
    rememberFile(id, {
      name: fileName,
      folder: folderName,
      at: new Date().toISOString(),
    });
  }
  return { fileName, folderName };
}

/** Exports the look on screen now, seen from `view`, without saving it. */
export function exportCurrentLook(name, view) {
  return exportLook({
    name: cleanLookName(name) || "Aurora look",
    savedAt: new Date().toISOString(),
    look: getAuroraLook(),
    view: cleanView(view),
  });
}

function nameFromFile(fileName) {
  return cleanLookName(
    fileName
      .replace(/\.json$/i, "")
      .replace(/^mirabelle-aurora-/, "")
      .replace(/-\d{4}-\d{2}-\d{2}$/, "")
      .replace(/[-_]+/g, " "),
  );
}

async function readLookFile(file) {
  if (file.size > MAX_FILE_BYTES) {
    throw new AuroraLookFileError(
      "This file is too large to be an Aurora look.",
    );
  }
  try {
    return JSON.parse(await file.text());
  } catch (error) {
    throw new AuroraLookFileError("This file isn't an Aurora look.", {
      cause: error,
    });
  }
}

/**
 * Adds the look in `file` (a File from a file picker) to the saved looks,
 * first, under a name no other look has. Returns it; it is not applied.
 */
export async function importLookFile(file) {
  const data = await readLookFile(file);
  if (!isLookObject(data) || data.kind !== FILE_KIND) {
    throw new AuroraLookFileError("This file isn't an Aurora look.");
  }
  if (!Number.isInteger(data.version) || data.version > FILE_VERSION) {
    throw new AuroraLookFileError(
      "This look comes from a newer Mirabelle. Update this one, then import it again.",
    );
  }
  const name =
    cleanLookName(data.name) || nameFromFile(file.name) || "Imported look";
  const saved = cleanSaved({
    ...data,
    id: newId(),
    name: unusedName(name),
    file: {
      name: file.name,
      folderKnown: false,
      imported: true,
      at: new Date().toISOString(),
    },
  });
  if (!saved) throw new AuroraLookFileError("This file holds no look.");
  writeLooks([saved, ...getAuroraLooks()]);
  return saved;
}
