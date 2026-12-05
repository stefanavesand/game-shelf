import {validRoads} from '../../play/catan/rules/board.js';
import {edgeKey} from '../../play/catan/rules/geometry.js';
import {roadLength} from '../../play/catan/rules/scoring.js';
import {COSTS, RESOURCES} from '../../play/catan/rules/economy.js';

const keyOrder = (a, b) => a < b ? -1 : a > b ? 1 : 0;

export function longestRoadGoal(view) {
  const {state, you} = view;
  const own = state.players.players.find(player => player.id === you);
  const rival = Math.max(...state.players.players.filter(player => player.id !== you)
    .map(player => player.longestRoadLength));
  const holder = state.game.longestRoad?.playerId;
  const defend = holder === you;
  if (defend && own.longestRoadLength > rival + 1) return null;
  const targetLength = defend ? Math.max(own.longestRoadLength + 1, rival + 2) : Math.max(5, rival + 1);
  const depth = Math.min(2, own.roadsRemaining);
  if (state.board.roads.filter(road => road.playerId === you).length + depth < targetLength) return null;
  const roadOptions = board => validRoads({...state, board}, you)
    .sort((a, b) => keyOrder(edgeKey(a), edgeKey(b)));
  const withRoad = (board, edge) => ({...board, roads: [...board.roads, {edge, playerId: you}]});
  let frontier = [{board: state.board, route: []}];
  for (let length = 1; length <= depth; length++) {
    const next = [];
    for (const {board, route} of frontier) {
      for (const edge of roadOptions(board)) {
        const updated = withRoad(board, edge), path = [...route, edge];
        if (roadLength({...state, board: updated}, you) >= targetLength) {
          const cost = Object.fromEntries(RESOURCES.map(resource => [resource, length * (COSTS.road[resource] ?? 0)]));
          const missing = Object.fromEntries(RESOURCES.map(resource => [resource, Math.max(0, cost[resource] - own.resources[resource])]));
          return {key: 'longest-road', kind: 'longest-road', mode: defend ? 'defend' : 'claim',
            targetLength, route: path, cost, missing};
        }
        next.push({board: updated, route: path});
      }
    }
    frontier = next;
  }
  return null;
}

export function remainingRoadGoal(view, plan, index) {
  const route = plan.route.slice(index);
  if (!route.length || !validRoads(view.state, view.you).some(edge => edgeKey(edge) === edgeKey(route[0]))) return null;
  const cost = Object.fromEntries(RESOURCES.map(resource => [resource, route.length * (COSTS.road[resource] ?? 0)]));
  return {...plan, route, cost};
}
