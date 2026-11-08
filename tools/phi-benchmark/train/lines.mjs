// The detector's line stage for the training scripts, with a model read from JSON.
export * from "../.build/detector.mjs";

// Extra inputs after the grid: how wide, how tall, how full, cut from a wider shape,
// and very small.
export const EXTRAS = 5;

export function loadModel(json) {
  const f = (a) => (a ? Float32Array.from(a) : null);
  return {
    hidden: json.hidden,
    inputs: json.inputs,
    w1: f(json.w1),
    b1: f(json.b1),
    w2: f(json.w2),
    b2: f(json.b2),
    input: new Float32Array(json.inputs),
  };
}
