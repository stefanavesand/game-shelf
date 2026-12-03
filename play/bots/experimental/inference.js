import {encode} from './features.js';

const weightHash = '743ddd59d00aa535c78d3480edbe3eb3920f5f2a94f647d6c305e92a563bc3a8';
const shapes = [[945, 128], [128, 128], [281, 128], [128, 1]];

function readLayers(bytes) {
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

let weights;
async function loadWeights() {
  const response = await fetch(new URL('./solo-v1.bin', import.meta.url), {signal: AbortSignal.timeout(2500)});
  if (!response.ok) throw Error('Experimental bot weights are unavailable.');
  const bytes = await response.arrayBuffer();
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
    byte => byte.toString(16).padStart(2, '0')).join('');
  if (hash !== weightHash) throw Error('Invalid Experimental bot weight hash.');
  return readLayers(bytes);
}

export async function rankEconomics(view, actions) {
  const {obs, features} = encode(view, actions);
  if (obs.length !== 945 || features.some(row => row.length !== 153)) throw Error('Unsupported Experimental bot features.');
  // Retry a failed load on the next browser session.
  const [encoderInput, encoderOutput, actorInput, actorOutput] = await (weights ??= loadWeights());
  const context = dense(dense(Float32Array.from(obs), encoderInput), encoderOutput);
  const input = new Float32Array(281);
  input.set(context);
  return features.map(row => {
    input.set(row, context.length);
    return dense(dense(input, actorInput), actorOutput, value => value)[0];
  });
}
