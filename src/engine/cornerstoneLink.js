/**
 * The one door to Cornerstone.
 *
 * Nothing in the app imports Cornerstone's packages except
 * cornerstone/startCornerstone.js, which webpack keeps in a file of its own.
 * That file is fetched only when something asks for Cornerstone here
 * (needCornerstone). So with the Mirabelle engine chosen, and a page that
 * Mirabelle's own engine shows, none of Cornerstone is downloaded or run.
 *
 * Code written against Cornerstone keeps its shape: it takes `cornerstone`,
 * `cornerstoneTools` and the rest from here instead of from the packages.
 * Until Cornerstone is loaded those are stand-ins. A stand-in can be passed
 * around and taken apart (`const { cache } = cornerstone`), and it turns into
 * the real thing at the moment it is used. Used before Cornerstone is
 * loaded, it throws CornerstoneNotLoadedError, which names what was asked for.
 *
 * Two things a stand-in can't do, and what to do instead:
 *  - compare equal to a value (`type === Enums.ViewportType.STACK`): take
 *    Cornerstone's enums from engine/enums.js, which holds them as values;
 *  - be extended as a class when a file is first read: make such a class in a
 *    function that is called once Cornerstone is loaded.
 */

// Cornerstone's packages, once fetched: { core, tools, dicomLoader,
// niftiLoader, adapters, polySeg, vtk }.
let packages = null;
// Whether its own start-up has finished (loaders, tools, cache size).
let started = false;
let starting = null;
// Why it was asked for, in order: shown on the version line.
const reasons = [];
const loadListeners = new Set();
const startListeners = new Set();
const changeListeners = new Set();

/** Something of Cornerstone's was used before Cornerstone was loaded. */
export class CornerstoneNotLoadedError extends Error {
  constructor(path) {
    super(
      `Cornerstone isn't loaded, and ${path.join(".")} was used. ` +
        "Ask for it first with needCornerstone().",
    );
    this.name = "CornerstoneNotLoadedError";
  }
}

const isClass = (value) =>
  typeof value === "function" &&
  /^class[\s{]/.test(Function.prototype.toString.call(value));

// An object made by a class keeps state its methods reach through `this`.
function isInstance(value) {
  if (value === null || typeof value !== "object") return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype !== null && prototype !== Object.prototype;
}

function realAt(path) {
  let value = packages;
  for (const key of path) {
    value = value?.[key];
  }
  return value;
}

// owner -> name -> { method, bound }: one bound copy a method, so the same
// function comes back each time it is asked for.
const boundMethods = new WeakMap();

// What `owner[key]` is, with a method of an instance tied to that instance:
// it was reached through a stand-in, and would otherwise run with the
// stand-in as `this`.
function partOf(owner, key) {
  const value = owner[key];
  const isMethod = typeof value === "function" && !isClass(value);
  if (!isMethod || !isInstance(owner)) return value;
  let methods = boundMethods.get(owner);
  if (!methods) {
    methods = new Map();
    boundMethods.set(owner, methods);
  }
  const kept = methods.get(key);
  if (kept?.method === value) return kept.bound;
  const bound = value.bind(owner);
  methods.set(key, { method: value, bound });
  return bound;
}

function standInFor(path) {
  const parts = new Map();
  const refuse = () => {
    throw new CornerstoneNotLoadedError(path);
  };
  // A function underneath, so the stand-in can be called and built with `new`.
  const underneath = function cornerstonePart() {};
  return new Proxy(underneath, {
    get(target, key) {
      if (packages) return partOf(realAt(path), key);
      // Awaiting a stand-in must not take it for a promise.
      if (key === "then") return undefined;
      // Turning one into text or a number means its value is needed now.
      if (key === Symbol.toPrimitive) return refuse;
      if (typeof key === "symbol") return undefined;
      if (!parts.has(key)) parts.set(key, standInFor([...path, key]));
      return parts.get(key);
    },
    set(target, key, value) {
      if (!packages) refuse();
      realAt(path)[key] = value;
      return true;
    },
    has(target, key) {
      return packages ? key in realAt(path) : false;
    },
    apply(target, thisArgument, parameters) {
      if (!packages) refuse();
      const owner = realAt(path.slice(0, -1));
      return Reflect.apply(realAt(path), owner, parameters);
    },
    construct(target, parameters, builtAs) {
      if (!packages) refuse();
      // `builtAs` is the class being built: a subclass, when a class that
      // extends this one calls `super`.
      return Reflect.construct(realAt(path), parameters, builtAs);
    },
    ownKeys(target) {
      const own = Reflect.ownKeys(target);
      if (!packages) return own;
      return [...new Set([...Reflect.ownKeys(realAt(path)), ...own])];
    },
    getOwnPropertyDescriptor(target, key) {
      const real = packages
        ? Reflect.getOwnPropertyDescriptor(realAt(path), key)
        : undefined;
      // The rules of a stand-in: what the function underneath doesn't have
      // must be reported as changeable.
      if (real) return { ...real, configurable: true };
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
}

/** "@cornerstonejs/core" */
export const cornerstone = standInFor(["core"]);
/** "@cornerstonejs/tools" */
export const cornerstoneTools = standInFor(["tools"]);
/** "@cornerstonejs/dicom-image-loader" */
export const dicomImageLoader = standInFor(["dicomLoader"]);
/** "@cornerstonejs/nifti-volume-loader" */
export const niftiVolumeLoader = standInFor(["niftiLoader"]);
/** "@cornerstonejs/adapters" */
export const cornerstoneAdapters = standInFor(["adapters"]);
/** "@cornerstonejs/polymorphic-segmentation" */
export const polySeg = standInFor(["polySeg"]);
/** The parts of vtk.js the app's Cornerstone code builds with. */
export const vtk = standInFor(["vtk"]);

const tell = (listeners) => listeners.forEach((listener) => listener());

/**
 * Fetch Cornerstone and start it, once. Everything that uses Cornerstone
 * waits for this first.
 *
 * @param {string} reason What needs it, in a few words for the curator: the
 *   version line lists the reasons.
 * @returns {Promise<void>} Settles when Cornerstone is ready to use.
 */
export function needCornerstone(reason) {
  if (reason && !reasons.includes(reason)) {
    reasons.push(reason);
    tell(changeListeners);
  }
  starting ??= import(
    /* webpackChunkName: "cornerstone" */ "@/cornerstone/startCornerstone"
  ).then(async ({ cornerstonePackages, startCornerstone }) => {
    packages = cornerstonePackages;
    tell(loadListeners);
    await startCornerstone();
    started = true;
    tell(startListeners);
    tell(changeListeners);
  });
  return starting;
}

/** Whether Cornerstone's packages are in the page. */
export const isCornerstoneLoaded = () => Boolean(packages);

/** Whether Cornerstone is ready to use: loaded, and its start-up finished. */
export const isCornerstoneStarted = () => started;

/** Cornerstone's packages, or null while it isn't loaded. */
export const cornerstonePackagesIfLoaded = () => packages;

/**
 * Cornerstone's packages ({ core, tools, dicomLoader, ... }) once it is ready
 * to use, else null. For code that runs whether or not Cornerstone is there:
 * `cornerstoneIfStarted()?.core.cache.getVolumes() ?? []`.
 */
export const cornerstoneIfStarted = () => (started ? packages : null);

/** Why Cornerstone was asked for on this page, in order. Empty if it wasn't. */
export const cornerstoneReasons = () => [...reasons];

/**
 * Run `listener` once Cornerstone's packages are in the page, before its
 * start-up runs: at once if they already are.
 */
export function whenCornerstoneLoads(listener) {
  if (packages) listener();
  else loadListeners.add(listener);
}

/**
 * Run `listener` once Cornerstone is ready to use: at once if it already is.
 * For what a file used to do with Cornerstone as it was first read.
 */
export function whenCornerstoneStarts(listener) {
  if (started) listener();
  else startListeners.add(listener);
}

/**
 * Run `listener` whenever Cornerstone is asked for, or becomes ready.
 * @returns {() => void} Stops.
 */
export function watchCornerstone(listener) {
  changeListeners.add(listener);
  return () => changeListeners.delete(listener);
}
