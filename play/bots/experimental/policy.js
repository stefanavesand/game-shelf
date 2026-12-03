import {canonical} from '../../relay/protocol.js';
import {bankRate} from '../../catan/rules/board.js';

export const EXPERIMENTAL_SOLO = 'experimental-solo-v1';
export const MIXED_SOLO_MODEL = 'experimental-solo-v2';
export const botModelLabel = model => model === MIXED_SOLO_MODEL ? 'Model v2' : model === EXPERIMENTAL_SOLO ? 'Model v1' : null;
const economic = new Set(['BUILD_ROAD', 'BUILD_SETTLEMENT', 'BUILD_CITY', 'BANK_TRADE', 'END_TURN']);

export async function experimentalAction(view, standard, validateProposal, {model, goal} = {}) {
  if (view.state.game.phase !== 'main' || view.offer || !economic.has(standard.type)) return standard;
  try {
    const candidates = view.choices.filter(action => economic.has(action.type) &&
      (action.type !== 'BANK_TRADE' || action.give.amount === bankRate(view.state, view.you, action.give.resource)));
    if (!candidates.some(action => canonical(action) === canonical(standard))) {
      // The planner can propose a batched bank trade beyond the unit choices.
      validateProposal(standard);
      candidates.push(standard);
    }
    if (candidates.length === 1) return candidates[0];
    const {rankEconomics} = await import('./inference.js');
    const logits = await rankEconomics(view, candidates, {model, goal});
    if (logits.length !== candidates.length || !logits.every(Number.isFinite)) return standard;
    return candidates[logits.reduce((best, score, i) => score > logits[best] ? i : best, 0)];
  } catch {
    return standard;
  }
}
