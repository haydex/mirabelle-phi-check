import { transferableAbortController } from "node:util";
import { expect } from "vitest";

global.expect = expect;

// jsdom has no layout, so it leaves ResizeObserver out. Components that watch
// their own size (the title bar's fit levels, the viewports) would stop at
// `new ResizeObserver` before a test reached what it is checking. This one
// never reports a size; a test that needs a report stubs its own.
if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

// The jsdom environment replaces AbortController with jsdom's, while fetch and
// Request stay Node's. From Node 24 those refuse a signal that isn't Node's
// own, and React Router makes such a Request for every navigation, so a test
// that changes route failed in CI (Node 24) and passed on Node 22. Tests get
// Node's own pair back. jsdom would in turn refuse these in addEventListener's
// `signal` option, which the app doesn't use.
const nodeAbortController = transferableAbortController();
globalThis.AbortController = nodeAbortController.constructor;
globalThis.AbortSignal = nodeAbortController.signal.constructor;
