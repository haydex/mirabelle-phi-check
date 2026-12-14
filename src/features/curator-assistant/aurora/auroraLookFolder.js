/**
 * The folder Aurora look files are exported to and imported from.
 *
 * A web page never learns a file's full path. With Chrome's folder picker
 * (File System Access API) the curator picks a folder once; the page keeps
 * its handle in IndexedDB (a handle can't go in localStorage) and shows its
 * name. Without a picked folder, or in a browser without the picker, exports
 * are ordinary downloads into the browser's Downloads folder.
 */

import { useSyncExternalStore } from "react";

const DB_NAME = "mirabelle-aurora";
const STORE = "folders";
const FOLDER_KEY = "looks";
const PICKER_ID = "mirabelle-aurora-looks";

export const folderPickerSupported =
  typeof window !== "undefined" && "showDirectoryPicker" in window;

const listeners = new Set();
let folder = null;
let loading = null;

function emit() {
  listeners.forEach((listener) => listener());
}

function subscribe(listener) {
  listeners.add(listener);
  loadFolder();
  return () => listeners.delete(listener);
}

// ————— IndexedDB: one store, one key —————

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore(mode, act) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const request = act(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

function loadFolder() {
  if (!folderPickerSupported) return Promise.resolve(null);
  loading ??= withStore("readonly", (store) => store.get(FOLDER_KEY))
    .then((handle) => {
      folder = handle ?? null;
      emit();
      return folder;
    })
    .catch((error) => {
      console.warn("[auroraLookFolder] couldn't read the folder:", error);
      return null;
    });
  return loading;
}

/** The picked folder's name, or null for the browser's Downloads folder. */
export function useLookFolderName() {
  return useSyncExternalStore(subscribe, () => folder?.name ?? null);
}

/**
 * Asks for a folder. Returns its name, or null when the picker was closed.
 * Must run from a click.
 */
export async function chooseLookFolder() {
  let handle;
  try {
    handle = await window.showDirectoryPicker({
      id: PICKER_ID,
      mode: "readwrite",
      startIn: folder ?? "downloads",
    });
  } catch (error) {
    if (error.name === "AbortError") return null;
    throw error;
  }
  folder = handle;
  loading = Promise.resolve(handle);
  emit();
  await withStore("readwrite", (store) => store.put(handle, FOLDER_KEY));
  return handle.name;
}

/** Back to the browser's Downloads folder. */
export async function forgetLookFolder() {
  folder = null;
  loading = Promise.resolve(null);
  emit();
  await withStore("readwrite", (store) => store.delete(FOLDER_KEY));
}

/** Chrome asks again after a reload; only a click may ask. */
async function mayWrite(handle) {
  const mode = { mode: "readwrite" };
  if ((await handle.queryPermission(mode)) === "granted") return true;
  return (await handle.requestPermission(mode)) === "granted";
}

const lookKey = (lookId) => `look:${lookId}`;

/**
 * Writes `text` as `fileName` into the picked folder. Returns the folder's
 * name, or null when there is no folder (or no leave to write in it), so
 * the caller downloads the file instead. With `lookId`, the folder is
 * remembered for that saved look, so its row can open it later.
 */
export async function writeToLookFolder(fileName, text, lookId) {
  const handle = await loadFolder();
  if (!handle) return null;
  try {
    if (!(await mayWrite(handle))) return null;
    const fileHandle = await handle.getFileHandle(fileName, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(text);
    await writable.close();
    if (lookId) await rememberLookFileFolder(lookId, handle);
    return handle.name;
  } catch (error) {
    console.warn("[auroraLookFolder] couldn't write there:", error);
    return null;
  }
}

async function rememberLookFileFolder(lookId, handle) {
  try {
    await withStore("readwrite", (store) => store.put(handle, lookKey(lookId)));
  } catch (error) {
    console.warn(
      "[auroraLookFolder] couldn't remember the look's folder:",
      error,
    );
  }
}

/** Drops the folder remembered for a deleted look. */
export async function forgetLookFileFolder(lookId) {
  if (!folderPickerSupported) return;
  await withStore("readwrite", (store) => store.delete(lookKey(lookId)));
}

export const filePickerSupported =
  typeof window !== "undefined" && "showOpenFilePicker" in window;

/**
 * Opens the file picker in the folder a saved look's file went to (else
 * Downloads), showing what is in it. Returns the
 * File picked, null when closed, or undefined without the picker.
 */
export async function openLookFileFolder(lookId) {
  if (!filePickerSupported) return undefined;
  const handle = await withStore("readonly", (store) =>
    store.get(lookKey(lookId)),
  ).catch((error) => {
    console.warn("[auroraLookFolder] couldn't read the look's folder:", error);
    return undefined;
  });
  // A look downloaded, or written before folders were remembered.
  return pickLookFile(handle ?? "downloads");
}

/**
 * Opens the file picker in `startIn` (default: the picked folder, else
 * Downloads). Returns the File, null when closed, or undefined in a browser
 * without the picker.
 */
export async function pickLookFile(startIn) {
  if (!filePickerSupported) return undefined;
  const handle = startIn ?? (await loadFolder());
  try {
    const [fileHandle] = await window.showOpenFilePicker({
      id: PICKER_ID,
      startIn: handle ?? "downloads",
      types: [
        {
          description: "Aurora look",
          accept: { "application/json": [".json"] },
        },
      ],
    });
    return await fileHandle.getFile();
  } catch (error) {
    if (error.name === "AbortError") return null;
    throw error;
  }
}
