import {PLANNER_POLICY} from './contract.js';
import {ROAD_PLAN_MODEL, experimentalAction} from './experimental/policy.js';

export async function decideRoadPlan(planner, view, memory, progress, validateProposal) {
  // Road Plan was evaluated with the Standard planner for goals and fallback actions.
  const standardView = {...view, seats: view.seats.map(seat => seat.id === view.you ? {...seat, level: 'standard'} : seat)};
  const result = await planner.decide(standardView, memory, PLANNER_POLICY, true);
  const roadTrial = {used: false, remaining: 0, roadsBuilt: 0, ...progress};
  const action = await experimentalAction(view, result.action, validateProposal, {
    model: ROAD_PLAN_MODEL, goal: result.goal, roadTrial
  });
  const changed = roadTrial.used && (!progress || roadTrial.remaining !== progress.remaining ||
    roadTrial.roadsBuilt !== progress.roadsBuilt);
  return {action, memory: result.memory, ...(changed ? {roadTrial} : {})};
}
