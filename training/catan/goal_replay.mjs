// Local goal-labeling simulator. Private world state never crosses into the ranker inputs.
import readline from 'node:readline';
import {readFileSync} from 'node:fs';
import {newCatan, applyCatan, catanView, eligibleActors, RESOURCES, score} from '../../play/catan/rules/index.js';
import {bankRate} from '../../play/catan/rules/board.js';
import {generateScenario} from '../../play/catan/rules/scenarios.js';
import {createEntropy} from '../../play/catan/entropy.js';
import {decideWithMemory, validateProfile, canonical} from '../../scripts/bots/profiles.mjs';
import {generateGoals} from '../../scripts/bots/shared-plan-policy.mjs';
import {ECONOMIC_TYPES} from './features.js';
import {encodeGoal} from './goal-features.js';
import {winningBuild} from './winning-action.js';

const profile = validateProfile(JSON.parse(readFileSync(new URL('../../experiments/bots/strategy-on.json', import.meta.url))));
const economic = new Set(ECONOMIC_TYPES);
const clone = structuredClone;
let episode, pending;

function shuffle(values, rng) {
  for (let i = values.length - 1; i > 0; i--) {
    const j = rng.randomInt(i + 1);
    [values[i], values[j]] = [values[j], values[i]];
  }
}

function projectedPosition(view) {
  const {game, board, players} = view.state;
  const withoutId = ({id, ...rest}) => rest;
  return {
    you: view.you,
    game,
    board: {...board, buildings: board.buildings.map(withoutId), roads: board.roads.map(withoutId)},
    players: {...players, players: players.players.map(player => {
      const {developmentCards, devCardsBoughtThisTurn, sessionToken, ...visible} = player;
      return {...visible, developmentCards: developmentCards.map(withoutId),
        devCardsBoughtThisTurnCount: devCardsBoughtThisTurn.length};
    })}
  };
}

function sampleWorld(session, learner, rng) {
  const others = session.state.players.players.filter(player => player.id !== learner);
  const resources = others.flatMap(player => RESOURCES.flatMap(resource => Array(player.resources[resource]).fill(resource)));
  shuffle(resources, rng);
  for (const player of others) {
    const count = Object.values(player.resources).reduce((sum, value) => sum + value, 0);
    player.resources = Object.fromEntries(RESOURCES.map(resource => [resource, 0]));
    for (let i = 0; i < count; i++) player.resources[resources.pop()]++;
  }
  const slots = others.flatMap(player => player.developmentCards.filter(card => !card.isPlayed));
  const unknown = session.deck.concat(slots.map(card => card.type));
  shuffle(unknown, rng);
  for (const card of slots) card.type = unknown.pop();
  session.deck = unknown;
}

function apply(actor, action) {
  const rng = action.type === 'ROLL_DICE' ? episode.dice : episode.effects;
  episode.session = applyCatan(episode.session, actor, action, rng);
  episode.steps++;
}

function advance() {
  pending = null;
  while (episode.session.state.game.phase !== 'ended' && episode.steps < episode.limit) {
    const actor = eligibleActors(episode.session)[0];
    const view = catanView(episode.session, actor);
    const previous = episode.memory.get(actor) ?? null;
    const standard = decideWithMemory(view, profile, 0, previous);
    episode.memory.set(actor, standard.memory);
    if (actor === episode.learner) {
      const winning = winningBuild(view);
      if (winning) {
        apply(actor, winning);
        continue;
      }
    }
    if (actor !== episode.learner || view.state.game.phase !== 'main' || view.offer || !economic.has(standard.action.type)) {
      apply(actor, standard.action);
      continue;
    }
    const actions = view.choices.filter(action => economic.has(action.type) &&
      (action.type !== 'BANK_TRADE' || action.give.amount === bankRate(view.state, actor, action.give.resource)));
    if (!actions.some(action => canonical(action) === canonical(standard.action))) actions.push(standard.action);
    let goal = standard.diagnostics?.plan ?? null;
    if (episode.remaining > 0) {
      goal = generateGoals(view, profile.parameters).goals.find(candidate => candidate.key === episode.goal) ?? goal;
    }
    pending = {actor, view, actions, previous, standard: standard.diagnostics?.plan ?? null};
    return encodeGoal(view, actions, goal);
  }
  const state = episode.session.state;
  const ended = state.game.phase === 'ended';
  return {done: true, ended, win: ended && state.game.winnerId === episode.learner,
    score: score(state, episode.learner, true)};
}

function handle(message) {
  switch (message.op) {
    case 'reset': {
      const {seed, seat} = message;
      const id = 'rl-' + seed;
      const rng = createEntropy({rngState: seed, idCounter: 0}, id, 0);
      const scenario = generateScenario('random-island', rng.randomInt);
      const seats = Array.from({length: 3}, (_, i) => ({id: 'p' + i, name: 'Synthetic seat ' + i, kind: 'human', level: 'standard'}));
      episode = {session: newCatan(id, seats, rng, scenario, true), dice: rng, effects: rng,
        learner: 'p' + seat, memory: new Map(), steps: 0, limit: 2500, remaining: 0};
      return advance();
    }
    case 'step': {
      if (!pending || !Number.isInteger(message.index) || !pending.actions[message.index]) throw Error('Invalid candidate index');
      apply(pending.actor, pending.actions[message.index]);
      if (episode.remaining > 0) episode.remaining--;
      return advance();
    }
    case 'capture': {
      if (!pending || score(pending.view.state, pending.actor, true) < 6 ||
          pending.actions.length < 2 || !pending.standard) return null;
      const generated = generateGoals(pending.view, profile.parameters).goals;
      // Preserve the planner's chosen target and offer the best distinct goal types.
      const goals = [pending.standard];
      for (const kind of ['city', 'settlement', 'development']) {
        const alternative = generated.find(goal => goal.kind === kind && goal.kind !== pending.standard.kind);
        if (alternative) goals.push(alternative);
      }
      if (goals.length < 2) return null;
      const memory = new Map(episode.memory);
      memory.set(pending.actor, pending.previous);
      const snapshot = {session: clone(episode.session), memory: [...memory], learner: episode.learner,
        steps: episode.steps, idCounter: episode.effects.snapshot().idCounter};
      const {obs} = encodeGoal(pending.view, pending.actions, pending.standard);
      return {snapshot, observation: obs, projected_state: projectedPosition(pending.view), revision: pending.view.revision,
        goals: goals.map(({key, kind, route, cost, missing, gain, eta, value, vertex}) =>
          ({key, kind, route, cost, missing, gain, eta: Number.isFinite(eta) ? eta : null, value, vertex}))};
    }
    case 'branch': {
      const {snapshot, seed, goal, commitment} = message;
      const session = clone(snapshot.session);
      const rng = (state, counter = 0) => createEntropy({rngState: state, idCounter: counter}, session.id, 0);
      const world = rng(seed);
      const observed = canonical(catanView(session, snapshot.learner));
      sampleWorld(session, snapshot.learner, world);
      if (canonical(catanView(session, snapshot.learner)) !== observed) throw Error('Sample changed the learner observation');
      const nextSeed = () => world.randomInt(0xffffffff) + 1;
      episode = {session, memory: new Map(snapshot.memory), learner: snapshot.learner,
        dice: rng(nextSeed()), effects: rng(nextSeed(), snapshot.idCounter), steps: snapshot.steps,
        limit: 2500, goal, remaining: commitment};
      return advance();
    }
    default:
      throw Error('Unknown goal replay operation');
  }
}

for await (const line of readline.createInterface({input: process.stdin, crlfDelay: Infinity})) {
  try {
    process.stdout.write(JSON.stringify({ok: true, result: handle(JSON.parse(line))}) + '\n');
  } catch (error) {
    process.stdout.write(JSON.stringify({ok: false, error: error.stack}) + '\n');
  }
}
