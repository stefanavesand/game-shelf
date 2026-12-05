import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {test, expect} from './account-fixture.js';

const root = '/game-shelf/play/';
const fixtures = JSON.parse(gunzipSync(readFileSync(new URL('../fixtures/experimental-solo-v1-parity.json.gz', import.meta.url))));

test('Experimental bot matches desktop ONNX logits and falls back when weights are unavailable', async ({browser}) => {
  for (const available of [true, false]) {
    const context = await browser.newContext({serviceWorkers: 'block'});
    try {
      let blockedWeights = 0;
      if (!available) await context.route('**/solo-v1.bin', route => {
        blockedWeights++;
        return route.abort();
      });
      const page = await context.newPage();
      await page.goto(root + '#home');
      if (available) {
        const results = await page.evaluate(async fixtures => {
          const {rankEconomics} = await import('./bots/experimental/inference.js');
          return Promise.all(fixtures.map(fixture => rankEconomics(fixture.view, fixture.actions)));
        }, fixtures);
        for (const [i, scores] of results.entries()) {
          const expected = fixtures[i].logits;
          expect(scores).toHaveLength(expected.length);
          for (const [j, value] of scores.entries()) {
            expect(Math.abs(value - expected[j])).toBeLessThanOrEqual(0.0002 * (1 + Math.abs(expected[j])));
          }
          expect(scores.indexOf(Math.max(...scores))).toBe(expected.indexOf(Math.max(...expected)));
        }
      } else {
        const fixture = fixtures.find(f => f.actions.length > 1);
        const result = await page.evaluate(async ({view, actions, teacher}) => {
          const {experimentalAction} = await import('./bots/experimental/policy.js');
          return experimentalAction(view, actions[teacher], () => {});
        }, fixture);
        expect(blockedWeights).toBe(1);
        expect(result).toEqual(fixture.actions[fixture.teacher]);
      }
    } finally {
      await context.close();
    }
  }
});

for (const version of ['v2', 'v3']) {
  test(`Model ${version} matches ONNX scores for goal-conditioned positions`, async ({browser}) => {
    const fixtures = JSON.parse(gunzipSync(readFileSync(new URL(`../fixtures/experimental-solo-${version}-parity.json.gz`, import.meta.url))));
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      await page.goto(root + '#home');
      const actual = await page.evaluate(async ({rows, model}) => {
        const {rankEconomics} = await import('./bots/experimental/inference.js');
        return Promise.all(rows.map(({view, actions, goal}) =>
          rankEconomics(view, actions, {model, goal})));
      }, {rows: fixtures, model: `experimental-solo-${version}`});
      expect(fixtures.some(f => f.goal && f.actions.some(action => action.type === 'BANK_TRADE'))).toBe(true);
      for (const [i, scores] of actual.entries()) {
        const expected = fixtures[i].logits;
        expect(scores).toHaveLength(expected.length);
        for (const [j, value] of scores.entries()) {
          expect(Math.abs(value - expected[j])).toBeLessThanOrEqual(0.0002 * (1 + Math.abs(expected[j])));
        }
        expect(scores.indexOf(Math.max(...scores))).toBe(expected.indexOf(Math.max(...expected)));
      }
    } finally {
      await context.close();
    }
  });
}

test('Experimental is offered only for offline Solo and survives offline reload', async ({browser}) => {
  const context = await browser.newContext();
  try {
    await context.route(/^https:\/\//, route => route.abort());
    const page = await context.newPage();
    await page.goto(root + '#home');
    await expect(page.locator('#offline-status')).toHaveText('Ready for offline', {timeout: 30000});
    await page.getByRole('button', {name: 'New game', exact: true}).click();
    const mode = page.getByLabel('Play mode', {exact: true});
    const level = page.getByLabel('Bot level', {exact: true});
    await expect(level).toHaveValue('standard');
    await expect(level.locator('option[value=experimental]')).toHaveCount(0);
    await mode.selectOption('solo');
    await level.selectOption('experimental');
    await mode.selectOption('solo-relay');
    await expect(level.locator('option[value=experimental]')).toHaveCount(0);
    await expect(level).toHaveValue('standard');
    await context.setOffline(true);
    await mode.selectOption('solo');
    await level.selectOption('experimental');
    await page.getByRole('button', {name: 'Start solo game', exact: true}).click();
    await expect(page.locator('#connection')).toHaveText('Local · saved');
    const before = await page.evaluate(async () => (await (await import('./session.js')).client.inspect()).packet);
    expect(before.experimentalBot).toBe('experimental-solo-v1');
    const fixture = fixtures.find(f => f.actions.length > 1);
    const scores = await page.evaluate(async ({view, actions}) => {
      const {rankEconomics} = await import('./bots/experimental/inference.js');
      return rankEconomics(view, actions);
    }, fixture);
    expect(scores.every(Number.isFinite)).toBe(true);
    await page.reload();
    await expect(page.locator('#connection')).toHaveText('Local · saved');
    const after = await page.evaluate(async () => (await (await import('./session.js')).client.inspect()).packet);
    expect(after.roomId).toBe(before.roomId);
    expect(after.experimentalBot).toBe(before.experimentalBot);
  } finally {
    await context.close();
  }
});

for (const [level, label, model] of [['mixed', 'Model v2', 'experimental-solo-v2'], ['mixed-v3', 'Model v3', 'experimental-solo-v3'], ['mixed-goal', 'Goal Ranker', 'experimental-goal-ranker-v1'], ['mixed-road', 'Road Plan', 'experimental-road-plan-v1']]) {
  test(`mixed Solo saves and displays one ${label} bot alongside Standard bots`, async ({browser}) => {
    const context = await browser.newContext();
    try {
      await context.route(/^https:\/\//, route => route.abort());
      const page = await context.newPage();
      await page.goto(root + '#home');
      await page.getByRole('button', {name: 'New game', exact: true}).click();
      await expect(page.getByLabel('Bot level').locator(`option[value=${level}]`)).toHaveCount(0);
      await page.getByLabel('Play mode').selectOption('solo');
      await page.getByLabel('Game size').selectOption('4');
      await page.getByLabel('Bot level').selectOption(level);
      await page.getByRole('button', {name: 'Start solo game', exact: true}).click();
      const roster = page.locator('.game-screen .players');
      await expect(roster.getByText(label, {exact: true})).toHaveCount(1);
      await expect(roster.getByText('Standard', {exact: true})).toHaveCount(2);
      const inspect = () => page.evaluate(async () => (await (await import('./session.js')).client.inspect()).packet);
      const before = await inspect();
      expect(before.experimentalBot).toBe(model);
      expect(before.experimentalSeats).toHaveLength(1);
      expect(before.members.filter(member => member.kind === 'bot')).toHaveLength(3);
      await page.reload();
      await expect(roster.getByText(label, {exact: true})).toHaveCount(1);
      const after = await inspect();
      expect(after.roomId).toBe(before.roomId);
      expect(after.experimentalSeats).toEqual(before.experimentalSeats);
      await page.evaluate(async () => {
        const {createLocalStorage} = await import('./local/client.js');
        await navigator.locks.request('game-shelf-local-solo', async () => {
          const storage = createLocalStorage({owner: () => 'alice'});
          const library = await storage.load();
          library.games[library.current].experimentalBot = 'experimental-solo-v1';
          await storage.save(library);
        });
      });
      await page.reload();
      await expect(roster.getByText('Model v1', {exact: true})).toHaveCount(1);
      await expect(roster.getByText('Standard', {exact: true})).toHaveCount(2);
      expect((await inspect()).experimentalSeats).toEqual(before.experimentalSeats);
    } finally {
      await context.close();
    }
  });
}

for (const [label, model, weights, level] of [
  ['Model v3', 'experimental-solo-v3', 'solo-v3.bin', 'mixed-v3'],
  ['Goal Ranker', 'experimental-goal-ranker-v1', 'solo-v3-original.bin', 'mixed-goal'],
  ['Road Plan', 'experimental-road-plan-v1', 'solo-v3-original.bin', 'mixed-road']
]) {
  test(`a mixed ${label} Solo game completes offline with the saved bot assignment`, async ({browser}) => {
    test.setTimeout(120000);
    const context = await browser.newContext();
    try {
      await context.route(/^https:\/\//, route => route.abort());
      const page = await context.newPage();
      await page.goto(root + '#home');
      await expect(page.locator('#offline-status')).toHaveText('Ready for offline', {timeout: 30000});
      await context.setOffline(true);
      const result = await page.evaluate(async ({model, weights, level}) => {
        const {createLocalClient, createLocalStorage} = await import('./local/client.js');
        const {botDecision} = await import('./catan/rules/index.js');
        const {createEntropy} = await import('./catan/entropy.js');
        const options = {
          storage: createLocalStorage({owner: () => 'experimental-test'}),
          seed: () => 37,
          id: () => 'experimental-browser-test',
          effects(state, command) {
            if (command.action.type !== 'ROLL_DICE') return {};
            const seed = (state.entropy.rngState ^ Math.imul(state.snapshot.revision + 1, 0x9e3779b1)) >>> 0 || 1;
            const rng = createEntropy({rngState: seed, idCounter: 0}, state.snapshot.id, state.snapshot.revision);
            return {dice: [rng.randomInt(6) + 1, rng.randomInt(6) + 1]};
          }
        };
        let client = createLocalClient(options);
        let packet = await client.execute('create', {name: 'Human', botLevel: level});
        const experimentalSeats = packet.experimentalSeats;
        let resumed = false;
        for (let step = 0; step < 1000 && packet.status !== 'ended'; step++) {
          if (packet.view.choices.length) {
            packet = await client.execute('command', {
              roomId: packet.roomId,
              expectedRevision: packet.revision,
              action: botDecision(packet.view, 'standard')
            });
            if (!packet.ok) throw Error(JSON.stringify(packet.error));
          } else {
            packet = await client.refresh();
          }
          if (!resumed && packet.revision > 50) {
            client = createLocalClient(options);
            packet = await client.resume(packet.roomId, {botBudget: 0});
            resumed = packet.experimentalBot === model && experimentalSeats.length === 1 && packet.experimentalSeats.join() === experimentalSeats.join();
          }
        }
        const modelFetches = performance.getEntriesByType('resource').filter(entry => entry.name.endsWith('/' + weights)).length;
        return {status: packet.status, resumed, modelFetches};
      }, {model, weights, level});
      expect(result).toEqual({status: 'ended', resumed: true, modelFetches: 1});
    } finally {
      await context.close();
    }
  });
}


test('the browser goal ranker reproduces the archived ONNX logits', async ({browser}) => {
  const fixtures = JSON.parse(readFileSync(new URL('../../training/catan/models/goal-ranker/parity-fixtures.json', import.meta.url)));
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(root + '#home');
    const scores = await page.evaluate(async rows => {
      const {rankGoals} = await import('./bots/experimental/inference.js');
      return Promise.all(rows.map(({observation, goals}) =>
        Promise.all(observation.map((features, index) => rankGoals(features, goals[index])))));
    }, fixtures);
    for (const [i, batch] of scores.entries()) {
      for (const [j, row] of batch.entries()) {
        const expected = fixtures[i].logits[j];
        expect(row).toHaveLength(expected.length);
        for (const [k, score] of row.entries()) {
          expect(Math.abs(score - expected[k])).toBeLessThanOrEqual(0.0002 * (1 + Math.abs(expected[k])));
        }
        expect(row.indexOf(Math.max(...row))).toBe(expected.indexOf(Math.max(...expected)));
      }
    }
  } finally {
    await context.close();
  }
});


test('the ranked bot uses its one goal choice at an eligible late-game position', async ({browser}) => {
  const fixtures = JSON.parse(gunzipSync(readFileSync(new URL('../fixtures/experimental-solo-v3-parity.json.gz', import.meta.url))));
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(root + '#home');
    const result = await page.evaluate(async rows => {
      const {createPlannerRunner} = await import('./bots/client.js');
      const {GOAL_RANKER_MODEL, experimentalAction} = await import('./bots/experimental/policy.js');
      const planner = createPlannerRunner();
      for (const {view} of rows) {
        const seat = view.state.players.players.find(player => player.id === view.you);
        seat.victoryPoints = 6;
        const proposal = await planner.decide(view, null, undefined, {key: null});
        const trial = {used: false, remaining: 0};
        const action = await experimentalAction(view, proposal.action, () => {}, {
          model: GOAL_RANKER_MODEL, goal: proposal.goal, goalChoices: proposal.goalChoices, goalTrial: trial
        });
        if (trial.used) return {legal: view.choices.some(candidate => JSON.stringify(candidate) === JSON.stringify(action)),
          remaining: trial.remaining};
      }
      return null;
    }, fixtures.filter(fixture => fixture.actions.length > 1));
    expect(result?.legal).toBe(true);
    expect([0, 2]).toContain(result.remaining);
  } finally {
    await context.close();
  }
});
