// A one-hidden-layer network (or a linear model, with hidden = 0), trained with Adam. No libraries.
export function newModel(inputs, hidden, r) {
  const model = { inputs, hidden };
  if (hidden > 0) {
    model.w1 = new Float32Array(inputs * hidden);
    for (let i = 0; i < model.w1.length; i += 1) model.w1[i] = (r() - 0.5) * 2 * Math.sqrt(3 / inputs);
    model.b1 = new Float32Array(hidden);
    model.w2 = new Float32Array(hidden);
    for (let i = 0; i < hidden; i += 1) model.w2[i] = (r() - 0.5) * 2 * Math.sqrt(3 / hidden);
    model.b2 = new Float32Array(1);
  } else {
    model.w2 = new Float32Array(inputs);
    model.b2 = new Float32Array(1);
  }
  return model;
}

export function logit(model, input, activations) {
  const { hidden, inputs, w1, b1, w2, b2 } = model;
  let out = b2[0];
  if (hidden === 0) {
    for (let i = 0; i < inputs; i += 1) out += w2[i] * input[i];
    return out;
  }
  for (let j = 0; j < hidden; j += 1) {
    let a = b1[j];
    const offset = j * inputs;
    for (let i = 0; i < inputs; i += 1) a += w1[offset + i] * input[i];
    a = a > 0 ? a : 0;
    activations[j] = a;
    out += w2[j] * a;
  }
  return out;
}

export function trainer(model, { lr = 1e-3, l2 = 1e-5 } = {}) {
  const params = model.hidden > 0 ? ["w1", "b1", "w2", "b2"] : ["w2", "b2"];
  const state = {};
  for (const p of params) state[p] = { m: new Float32Array(model[p].length), v: new Float32Array(model[p].length), g: new Float32Array(model[p].length) };
  const activations = new Float32Array(model.hidden);
  let t = 0;
  const beta1 = 0.9, beta2 = 0.999, eps = 1e-8;
  return {
    setLr(value) { lr = value; },
    addSample(input, y, weight) {
      const o = logit(model, input, activations);
      const p = 1 / (1 + Math.exp(-o));
      const grad = (p - y) * weight;
      state.b2.g[0] += grad;
      if (model.hidden === 0) {
        const g = state.w2.g;
        for (let i = 0; i < model.inputs; i += 1) g[i] += grad * input[i];
      } else {
        const gw1 = state.w1.g, gb1 = state.b1.g, gw2 = state.w2.g;
        for (let j = 0; j < model.hidden; j += 1) {
          const a = activations[j];
          gw2[j] += grad * a;
          if (a <= 0) continue;
          const gj = grad * model.w2[j];
          gb1[j] += gj;
          const offset = j * model.inputs;
          for (let i = 0; i < model.inputs; i += 1) gw1[offset + i] += gj * input[i];
        }
      }
      return -(y * Math.log(p + 1e-9) + (1 - y) * Math.log(1 - p + 1e-9));
    },
    step(batchSize) {
      t += 1;
      const correction1 = 1 - beta1 ** t, correction2 = 1 - beta2 ** t;
      for (const name of params) {
        const { m, v, g } = state[name];
        const w = model[name];
        const decay = name === "w1" || name === "w2" ? l2 : 0;
        for (let i = 0; i < w.length; i += 1) {
          const gi = g[i] / batchSize + decay * w[i];
          g[i] = 0;
          m[i] = beta1 * m[i] + (1 - beta1) * gi;
          v[i] = beta2 * v[i] + (1 - beta2) * gi * gi;
          w[i] -= (lr * (m[i] / correction1)) / (Math.sqrt(v[i] / correction2) + eps);
        }
      }
    },
  };
}

export function scoreAll(model, data, inputOf) {
  const input = new Float32Array(model.inputs);
  const activations = new Float32Array(model.hidden);
  const out = new Float32Array(data.n);
  for (let i = 0; i < data.n; i += 1) {
    inputOf(data, i, input);
    out[i] = logit(model, input, activations);
  }
  return out;
}
