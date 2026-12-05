import {canonical} from '../../relay/protocol.js';
import {bankRate} from '../../catan/rules/board.js';

export const EXPERIMENTAL_SOLO = 'experimental-solo-v1';
export const MIXED_SOLO_MODEL = 'experimental-solo-v2';
export const CONTINUED_SOLO_MODEL = 'experimental-solo-v3';
export const GOAL_RANKER_MODEL = 'experimental-goal-ranker-v1';
const modelLabels = new Map([
  [EXPERIMENTAL_SOLO, 'Model v1'],
  [MIXED_SOLO_MODEL, 'Model v2'],
  [CONTINUED_SOLO_MODEL, 'Model v3'],
  [GOAL_RANKER_MODEL, 'Goal Ranker']
]);
const soloModels = new Map([
  ['experimental', EXPERIMENTAL_SOLO],
  ['mixed', MIXED_SOLO_MODEL],
  ['mixed-v3', CONTINUED_SOLO_MODEL],
  ['mixed-goal', GOAL_RANKER_MODEL]
]);
export const botModelLabel = model => modelLabels.get(model) ?? null;
export const soloModelForLevel = level => soloModels.get(level) ?? null;
const economic = new Set(['BUILD_ROAD', 'BUILD_SETTLEMENT', 'BUILD_CITY', 'BANK_TRADE', 'END_TURN']);

export async function experimentalAction(view, standard, validateProposal, {model, goal, goalChoices, goalTrial} = {}) {
  if (view.state.game.phase !== 'main' || view.offer) return standard;
  try {
    if (model === CONTINUED_SOLO_MODEL || model === GOAL_RANKER_MODEL) {
      const {winningBuild} = await import('./winning-action.js');
      const win = winningBuild(view);
      if (win) return win;
    }
    if (!economic.has(standard.type)) return standard;
    const candidates = view.choices.filter(action => economic.has(action.type) &&
      (action.type !== 'BANK_TRADE' || action.give.amount === bankRate(view.state, view.you, action.give.resource)));
    if (!candidates.some(action => canonical(action) === canonical(standard))) {
      // The planner can propose a batched bank trade beyond the unit choices.
      validateProposal(standard);
      candidates.push(standard);
    }
    if (goalTrial?.remaining > 0) {
      goal = goalChoices?.[0] ?? goal;
      goalTrial.remaining--;
    } else if (goalTrial && !goalTrial.used && candidates.length > 1 && goalChoices?.length > 1) {
      const {selectRankedGoal} = await import('./goal-ranking.js');
      goal = await selectRankedGoal(view, candidates, goalChoices).catch(() => goalChoices[0]);
      goalTrial.used = true;
      goalTrial.key = goal.key;
      goalTrial.remaining = goal.key === goalChoices[0].key ? 0 : 2;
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
