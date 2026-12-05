import {encode} from './features.js';
import {encodeGoal} from './goal-features.js';
import {CONTINUED_SOLO_MODEL, EXPERIMENTAL_SOLO, MIXED_SOLO_MODEL, GOAL_RANKER_MODEL, ROAD_PLAN_MODEL} from './policy.js';

const models = {
  [EXPERIMENTAL_SOLO]: {file: './solo-v1.bin', encode, features: 153,
    sha256: '743ddd59d00aa535c78d3480edbe3eb3920f5f2a94f647d6c305e92a563bc3a8'},
  [MIXED_SOLO_MODEL]: {file: './solo-v2.bin', encode: encodeGoal, features: 184, tradeHead: true,
    sha256: 'f4f233e0f68a336be339969d7c16b4062dbe5768fbdf2ae72b38d173a8781737'},
  [CONTINUED_SOLO_MODEL]: {file: './solo-v3.bin', encode: encodeGoal, features: 184, tradeHead: true,
    sha256: 'e180b85a391df345f0cc72d26ecdff8e7858f2094a087a30106da6b0d8aed70f'},
  [GOAL_RANKER_MODEL]: {file: './solo-v3-original.bin', encode: encodeGoal, features: 184, tradeHead: true,
    sha256: '89e623f33016eb53af9ee20f4fa2966726dc0d89b81d0a513433c9c720d02cc9'}
};

function readLayers(bytes, shapes) {
  const view = new DataView(bytes);
  const count = shapes.reduce((total, [inputs, outputs]) => total + (inputs + 1) * outputs, 0);
  if (view.byteLength !== count * 4) throw Error('Invalid Experimental bot weight size.');
  let offset = 0;
  const read = length => Float32Array.from({length}, () => {
    const value = view.getFloat32(offset, true);
    offset += 4;
    return value;
  });
  return shapes.map(([inputs, outputs]) => ({weights: read(inputs * outputs), bias: read(outputs)}));
}

function dense(input, {weights, bias}, activation = Math.tanh) {
  return Float32Array.from(bias, (initial, row) => {
    let value = initial;
    const start = row * input.length;
    for (let i = 0; i < input.length; i++) value += input[i] * weights[start + i];
    return activation(value);
  });
}

const cachedWeights = new Map();
async function loadWeights(model) {
  const scorer = [[128 + model.features, 128], [128, 1]];
  const shapes = [[945, 128], [128, 128], ...scorer, ...(model.tradeHead ? scorer : [])];
  return loadLayers(model, shapes);
}

async function loadLayers(model, shapes) {
  const response = await fetch(new URL(model.file, import.meta.url), {signal: AbortSignal.timeout(2500)});
  if (!response.ok) throw Error('Experimental bot weights are unavailable.');
  const bytes = await response.arrayBuffer();
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
    byte => byte.toString(16).padStart(2, '0')).join('');
  if (hash !== model.sha256) throw Error('Invalid Experimental bot weight hash.');
  return readLayers(bytes, shapes);
}

const score = (input, first, last) => dense(dense(input, first), last, value => value)[0];

export async function rankEconomics(view, actions, {model = EXPERIMENTAL_SOLO, goal} = {}) {
  if (model === ROAD_PLAN_MODEL) model = GOAL_RANKER_MODEL;
  const config = models[model];
  if (!config) throw Error('Unknown Experimental bot model.');
  const {obs, features} = config.encode(view, actions, goal);
  if (obs.length !== 945 || features.some(row => row.length !== config.features)) throw Error('Unsupported Experimental bot features.');
  // Retry a failed load on the next browser session.
  const [encoderInput, encoderOutput, actorInput, actorOutput, tradeInput, tradeOutput] = await modelWeights(model);
  const context = dense(dense(Float32Array.from(obs), encoderInput), encoderOutput);
  const input = new Float32Array(128 + config.features);
  input.set(context);
  return features.map((row, index) => {
    input.set(row, context.length);
    const base = score(input, actorInput, actorOutput);
    return tradeInput && actions[index].type === 'BANK_TRADE' ? base + score(input, tradeInput, tradeOutput) : base;
  });
}


function modelWeights(model) {
  if (!cachedWeights.has(model)) cachedWeights.set(model, loadWeights(models[model]));
  return cachedWeights.get(model);
}

let goalHead;
export async function rankGoals(observation, goalFeatures) {
  goalHead ??= loadLayers({file: './goal-ranker.bin',
    sha256: '6f5e707a76d1af3765fd56b5fd4ed26bf71c2d513dbdb017a4987477ec1a28f0'}, [[147, 32], [32, 1]]);
  const [[encoderIn, encoderOut], [first, last]] = await Promise.all([modelWeights(GOAL_RANKER_MODEL), goalHead]);
  const context = dense(dense(Float32Array.from(observation), encoderIn), encoderOut);
  const input = new Float32Array(147);
  input.set(context);
  return goalFeatures.map(row => {
    input.set(row, context.length);
    return score(input, first, last);
  });
}
