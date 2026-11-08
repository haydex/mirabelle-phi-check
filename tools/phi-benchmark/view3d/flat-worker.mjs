// One worker: evaluates series with a detector. Numbers only.
import { parentPort, workerData } from "node:worker_threads";
import { pathToFileURL } from "node:url";
import { evaluateSeries } from "./flat-core.mjs";

const { detector, base, recall } = workerData;
const { detectBurnedInText } = await import(pathToFileURL(detector).href);
parentPort.on("message", ({ id, series }) => {
  let out = { series, mod: series.split("-")[0] };
  try {
    out = evaluateSeries(base, series, detectBurnedInText, recall);
  } catch (e) {
    out.error = e.constructor.name;
  }
  parentPort.postMessage({ id, ...out });
});
