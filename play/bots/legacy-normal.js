import {botDecision} from './policies/baselines/heuristic-1.1.0.js';

export const LEGACY_NORMAL_BOT = 'heuristic-1.1.0';

export function legacyNormalAction(view) {
  return botDecision(view, 'standard');
}
