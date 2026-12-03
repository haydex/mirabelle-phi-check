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
 *
 * Cornerstone can also be shut down again (releaseCornerstoneWhenUnused, for
 * when the curator picks the Native renderer). A browser can't take a script
 * out of an open page, so its code stays and the stand-ins keep working, but
 * everything it held is let go and it counts as not started: nothing asks it
 * for an exam, and the memory counts leave it out. needCornerstone starts it
 * again without a download.
 */

// Cornerstone's packages, once fetched: { core, tools, dicomLoader,
// niftiLoader, adapters, polySeg, vtk }. They stay for as long as the page
// is open, through a shutdown too.
let packages = null;
// Its own start and stop (cornerstone/startCornerstone.js), fetched with it.
let lifecycle = null;
// Whether it is running: its start-up has finished (loaders, tools, cache
// size) and it hasn't been shut down since.
let started = false;
let starting = null;
// Whether it has ever run. What a file registers with it is registered once:
// a registration outlives a shutdown.
let hasStarted = false;
// Whether it has been shut down and not asked for since.
let shutDown = false;
// Why it was asked for since it last started, in order: shown on the version
// line.
const reasons = [];
// Counts the calls of needCornerstone, so a shutdown that is waiting for the
// page to settle can tell that Cornerstone was asked for meanwhile.
let needCount = 0;
const loadListeners = new Set();
const startListeners = new Set();
const stopListeners = new Set();
const changeListeners = new Set();

// How long the page is given to settle before a shutdown: an exam that opens
// again with the Native renderer closes its Cornerstone panes over a few
// draws, and a load the page has left stops at its next step.
const SETTLE_MS = 300;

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
  needCount += 1;
  shutDown = false;
  if (reason && !reasons.includes(reason)) {
    reasons.push(reason);
    tell(changeListeners);
  }
  starting ??= fetchAndStart();
  return starting;
}

// Fetches Cornerstone the first time, and starts it: for the first time, or
// again after a shutdown.
async function fetchAndStart() {
  const file = await import(
    /* webpackChunkName: "cornerstone" */ "@/cornerstone/startCornerstone"
  );
  if (!packages) {
    packages = file.cornerstonePackages;
    lifecycle = file;
    tell(loadListeners);
  }
  await lifecycle.startCornerstone();
  started = true;
  if (!hasStarted) {
    hasStarted = true;
    tell(startListeners);
  }
  tell(changeListeners);
}

// Shuts Cornerstone down and lets go of what it holds: its cached exams, its
// graphics context, its workers. Its packages stay reachable, so something
// that finishes late (a load the curator has left) still finds them, and
// does no harm.
function shutCornerstoneDown() {
  lifecycle.stopCornerstone();
  started = false;
  starting = null;
  shutDown = true;
  reasons.length = 0;
  tell(stopListeners);
  tell(changeListeners);
}

const hasOpenPanes = () =>
  packages.core
    .getRenderingEngines()
    .some((engine) => engine.getViewports().length > 0);

/**
 * Shut Cornerstone down as soon as nothing on the page uses it: none of its
 * panes is open, and nothing has asked for it since this call. For when the
 * curator picks the Native renderer: the page opens its exam again with it,
 * and its Cornerstone panes close a moment later.
 *
 * It lets go of the exams Cornerstone has cached, its graphics context and
 * its workers. Its code stays in the page, and needCornerstone starts it
 * again without a download.
 *
 * @returns {() => void} Calls the shutdown off, if it hasn't happened yet.
 */
export function releaseCornerstoneWhenUnused() {
  if (!starting) return () => {};
  const needsBefore = needCount;
  let calledOff = false;
  let timer = null;
  let stopListening = () => {};

  const callOff = () => {
    calledOff = true;
    clearTimeout(timer);
    stopListening();
  };
  const shutDownIfUnused = () => {
    // Asked for again meanwhile (an exam opened with Cornerstone): in use.
    if (needCount !== needsBefore || !started) {
      callOff();
      return;
    }
    // The last pane to close asks again.
    if (hasOpenPanes()) return;
    callOff();
    shutCornerstoneDown();
  };
  const shutDownSoon = () => {
    clearTimeout(timer);
    timer = setTimeout(shutDownIfUnused, SETTLE_MS);
  };
  const watchPanes = () => {
    if (calledOff) return;
    const { eventTarget, Enums } = packages.core;
    const paneClosed = Enums.Events.ELEMENT_DISABLED;
    eventTarget.addEventListener(paneClosed, shutDownSoon);
    stopListening = () =>
      eventTarget.removeEventListener(paneClosed, shutDownSoon);
    shutDownSoon();
  };

  // A start still under way is waited for. One that fails leaves nothing to
  // shut down, and whoever asked for it hears of the failure.
  starting.then(watchPanes, () => {});
  return callOff;
}

/** Whether Cornerstone's packages are in the page. */
export const isCornerstoneLoaded = () => Boolean(packages);

/** Whether Cornerstone is running: started, and not shut down since. */
export const isCornerstoneStarted = () => started;

/**
 * Whether Cornerstone was running and has been shut down
 * (releaseCornerstoneWhenUnused), with nothing asking for it since.
 */
export const isCornerstoneShutDown = () => shutDown;

/** Cornerstone's packages, or null while it isn't loaded. */
export const cornerstonePackagesIfLoaded = () => packages;

/**
 * Cornerstone's packages ({ core, tools, dicomLoader, ... }) while it is
 * running, else null. For code that runs whether or not Cornerstone is there:
 * `cornerstoneIfStarted()?.core.cache.getVolumes() ?? []`.
 */
export const cornerstoneIfStarted = () => (started ? packages : null);

/**
 * Why Cornerstone was asked for since it last started, in order. Empty if it
 * wasn't.
 */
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
 * Run `listener` once Cornerstone is ready to use for the first time: at
 * once if it has been. For what a file used to do with Cornerstone as it
 * was first read, such as registering a loader with it: a registration
 * outlives a shutdown, so it is made once.
 */
export function whenCornerstoneStarts(listener) {
  if (hasStarted) listener();
  else startListeners.add(listener);
}

/**
 * Run `listener` each time Cornerstone has been shut down, for what the app
 * keeps about the exams Cornerstone held.
 */
export function whenCornerstoneStops(listener) {
  stopListeners.add(listener);
}

/**
 * Run `listener` whenever Cornerstone is asked for, or becomes ready.
 * @returns {() => void} Stops.
 */
export function watchCornerstone(listener) {
  changeListeners.add(listener);
  return () => changeListeners.delete(listener);
}
