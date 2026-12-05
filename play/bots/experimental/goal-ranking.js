import {encode} from './features.js';
import {rankGoals} from './inference.js';

const kinds = ['city', 'settlement', 'development'];
const resources = ['brick', 'lumber', 'wool', 'grain', 'ore'];

export function goalFeatures(goal, baseline) {
  const {eta} = goal;
  return [...kinds.map(kind => Number(goal.kind === kind)), Number(baseline),
    goal.route.length / 15, ...resources.map(resource => (goal.cost[resource] ?? 0) / 19),
    ...resources.map(resource => (goal.missing[resource] ?? 0) / 19),
    Math.tanh(goal.gain / 4), Math.tanh(goal.value / 4),
    eta == null ? 1 : Math.min(1, eta / 40), Number(eta == null)];
}

export async function selectRankedGoal(view, actions, choices) {
  const logits = await rankGoals(encode(view, actions).obs, choices.map(goalFeaturesForChoice));
  if (!logits.every(Number.isFinite)) return choices[0];
  return choices[logits.reduce((best, value, i) => value > logits[best] ? i : best, 0)];
}

function goalFeaturesForChoice(goal, index) {
  return goalFeatures(goal, index === 0);
}
