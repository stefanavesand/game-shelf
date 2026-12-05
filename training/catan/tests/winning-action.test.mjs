import assert from 'node:assert/strict';
import test from 'node:test';
import {newCatan, catanView} from '../../../play/catan/rules/index.js';
import {createEntropy} from '../../../play/catan/entropy.js';
import {edgeKey, getHexEdges, getHexVertices} from '../../../play/catan/rules/geometry.js';
import {updateScores} from '../../../play/catan/rules/scoring.js';
import {winningBuild} from '../winning-action.js';
import {longestRoadGoal, remainingRoadGoal} from '../road-goal.mjs';
import {CONTINUED_SOLO_MODEL, MIXED_SOLO_MODEL, ROAD_PLAN_MODEL, experimentalAction} from '../../../play/bots/experimental/policy.js';

function setup() {
  const id = 'winning-economics-fixture';
  const seats = ['a', 'b', 'c'].map(id => ({id, name: id, kind: 'human', level: 'standard'}));
  const game = newCatan(id, seats, createEntropy({rngState: 42, idCounter: 0}, id, 0));
  const state = game.state;
  const [player] = state.players.players;
  Object.assign(state.game, {phase: 'main', currentPlayerId: 'a', lastRoll: {total: 8}});
  Object.assign(player.resources, {brick: 1, lumber: 1, ore: 3, grain: 2, wool: 1});
  return game;
}

test('a legal road can guarantee victory by claiming Longest Road', async () => {
  const game = setup();
  const state = game.state;
  const ring = getHexEdges({q: 0, r: 0});
  state.board.roads = ring.slice(0, 4).map(edge => ({edge, playerId: 'a'}));
  state.board.buildings = getHexVertices({q: 0, r: 0}).slice(0, 4).map(vertex => ({vertex, playerId: 'a', type: 'city'}));
  updateScores(state);
  assert.equal(state.game.longestRoad, null);
  const view = catanView(game, 'a');
  const action = winningBuild(view);
  assert.equal(action?.type, 'BUILD_ROAD');
  assert.ok(view.choices.some(candidate => candidate.type === 'BUILD_ROAD' && edgeKey(candidate.edge) === edgeKey(action.edge)));
  const standard = {type: 'BUY_DEVELOPMENT_CARD'};
  const validate = () => assert.fail('winning build must come from the legal choices');
  assert.deepEqual(await experimentalAction(view, standard, validate, {model: CONTINUED_SOLO_MODEL}), action);
  assert.deepEqual(await experimentalAction(view, standard, validate, {model: MIXED_SOLO_MODEL}), standard);
  assert.equal(state.game.phase, 'main');
  assert.equal(state.board.roads.length, 4);
});

test('the guard takes a winning city or settlement and ignores nonwinning builds', () => {
  const city = setup();
  const [vertex] = getHexVertices({q: 0, r: 0});
  city.state.board.buildings = [{vertex, playerId: 'a', type: 'settlement'}];
  assert.equal(winningBuild(catanView(city, 'a')), null);
  city.state.game.settings.victoryPoints = 2;
  assert.equal(winningBuild(catanView(city, 'a'))?.type, 'BUILD_CITY');

  const settlement = setup();
  settlement.state.game.settings.victoryPoints = 1;
  settlement.state.board.roads = [{edge: getHexEdges({q: 0, r: 0})[0], playerId: 'a'}];
  assert.equal(winningBuild(catanView(settlement, 'a'))?.type, 'BUILD_SETTLEMENT');
});

test('a Longest Road goal uses a legal route and stops after completion', () => {
  const game = setup();
  const ring = getHexEdges({q: 0, r: 0});
  game.state.board.roads = ring.slice(0, 4).map(edge => ({edge, playerId: 'a'}));
  updateScores(game.state);
  const view = catanView(game, 'a');
  const goal = longestRoadGoal(view);
  assert.equal(goal.mode, 'claim');
  assert.equal(goal.targetLength, 5);
  assert.equal(goal.route.length, 1);
  assert.equal(goal.cost.brick, 1);
  assert.ok(view.choices.some(action => action.type === 'BUILD_ROAD' && edgeKey(action.edge) === edgeKey(goal.route[0])));
  assert.equal(remainingRoadGoal(view, goal, 1), null);
  view.state.board.roads.push({edge: goal.route[0], playerId: 'b'});
  assert.equal(remainingRoadGoal(view, goal, 0), null);
});

test('the browser Road Plan uses the same legal claim and commits only once', async () => {
  const game = setup();
  const ring = getHexEdges({q: 0, r: 0});
  game.state.board.roads = ring.slice(0, 4).map(edge => ({edge, playerId: 'a'}));
  game.state.board.buildings = getHexVertices({q: 0, r: 0}).slice(0, 3)
    .map(vertex => ({vertex, playerId: 'a', type: 'city'}));
  updateScores(game.state);
  const view = catanView(game, 'a');
  const expected = longestRoadGoal(view);
  const roadTrial = {used: false, remaining: 0, roadsBuilt: 0};
  const action = await experimentalAction(view, {type: 'END_TURN'}, () => assert.fail('Road must be legal'),
    {model: ROAD_PLAN_MODEL, goal: {kind: 'development'}, roadTrial});
  assert.equal(action.type, 'BUILD_ROAD');
  assert.equal(edgeKey(action.edge), edgeKey(expected.route[0]));
  assert.deepEqual(roadTrial, {used: true, remaining: 2, roadsBuilt: 1, plan: expected});
});
