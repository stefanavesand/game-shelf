// Goal-conditioned candidate features derived solely from the seat projection
// and the Standard planner's selected goal for that projection.
import {encode} from './features.js';
import {COSTS, RESOURCES} from '../../play/catan/rules/economy.js';
import {edgeKey, vertexKey} from '../../play/catan/rules/geometry.js';

export const GOAL_FEATURE_SCHEMA = 'economic-goal-candidates-v2';
const kinds = ['settlement', 'city', 'development'];
const buildCosts = [COSTS.road, COSTS.settlement, COSTS.city, COSTS.development];
const costForAction = {BUILD_ROAD: COSTS.road, BUILD_SETTLEMENT: COSTS.settlement, BUILD_CITY: COSTS.city};
const deficits = (hand, cost) => RESOURCES.map(resource => Math.max(0, (cost[resource] ?? 0) - hand[resource]));
const total = values => values.reduce((sum, value) => sum + value, 0);

export function encodeGoal(view, actions, goal) {
  const {obs, features} = encode(view, actions);
  const own = view.state.players.players.find(player => player.id === view.you).resources;
  const route = (goal?.route ?? []).map(edgeKey);
  const target = goal?.vertex ? vertexKey(goal.vertex) : null;
  const goalCost = goal?.cost ?? {};
  const before = deficits(own, goalCost);
  const base = [...kinds.map(kind => Number(goal?.kind === kind)), route.length / 15,
    ...RESOURCES.map(resource => (goalCost[resource] ?? 0) / 19), ...before.map(count => count / 19)];
  const buildDeficitsBefore = buildCosts.map(cost => total(deficits(own, cost)) / 19);

  return {obs, features: actions.map((action, index) => {
    const hand = {...own};
    const edge = action.edge ? edgeKey(action.edge) : null;
    const advancesRoad = route.includes(edge);
    const completesGoal = target !== null && action.vertex && target === vertexKey(action.vertex)
      && ((goal.kind === 'city' && action.type === 'BUILD_CITY')
        || (goal.kind === 'settlement' && action.type === 'BUILD_SETTLEMENT'));
    const payment = costForAction[action.type] ?? {};
    const remaining = {...goalCost};
    for (const resource of RESOURCES) {
      hand[resource] -= payment[resource] ?? 0;
      if (advancesRoad || completesGoal) remaining[resource] = Math.max(0, (remaining[resource] ?? 0) - (payment[resource] ?? 0));
    }
    if (action.type === 'BANK_TRADE') {
      hand[action.give.resource] -= action.give.amount;
      hand[action.receive.resource] += action.receive.amount;
    }
    const after = deficits(hand, remaining);
    return [...features[index], ...base, ...after.map(count => count / 19),
      (total(before) - total(after)) / 19,
      Number(advancesRoad), Number(edge !== null && edge === route[0]), Number(!!completesGoal),
      ...buildDeficitsBefore, ...buildCosts.map(cost => total(deficits(hand, cost)) / 19)];
  })};
}
