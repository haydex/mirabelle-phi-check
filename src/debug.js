let DEBUG = false;

// webpack writes the build's mode in here: "development" on the dev server.
// eslint-disable-next-line no-undef
if (process.env.NODE_ENV === "development") {
  DEBUG = true;
}

export function log(...args) {
  if (DEBUG) {
    console.log(...args);
  }
}

export default DEBUG;
