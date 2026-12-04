import {preview} from '../../scripts/bots/planner-policy.mjs';
import {score} from '../../play/catan/rules/scoring.js';

const builds = new Set(['BUILD_ROAD', 'BUILD_SETTLEMENT', 'BUILD_CITY']);

export function winningBuild(view) {
  const {state, you} = view;
  const target = state.game.settings.victoryPoints;
  if (state.game.phase !== 'main' || view.offer || score(state, you, true) + 3 < target) return null;
  return view.choices.find(action => builds.has(action.type) &&
    score(preview(state, you, action), you, true) >= target) ?? null;
}
