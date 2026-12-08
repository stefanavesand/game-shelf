# Catan bot handoff

New [Catan](https://stefanavesand.github.io/game-shelf/play/) games offer **Easy**, **Normal**, and **Hard** in offline Solo and online lobbies.

| Difficulty | Policy |
|---|---|
| Easy | The existing Easy strategic profile |
| Normal | The existing Standard strategic profile |
| Hard | Road Plan, with the original v3 actor |

The selected difficulty applies to every bot in a new game. Release 0.15.16
puts Road Plan under Hard. Existing games, including older heuristic Hard and
mixed Road Plan games, retain their original assignments.

Island Voyage uses separate policies. Easy and Normal use the island heuristic,
and Hard uses the island route planner. See the [Island Voyage evaluation](ISLAND_VOYAGE.md#hard-route-planner).

## Runtime

- [Local Solo client](../play/local/client.js) commits each Hard bot's action, planner memory, and road-plan progress together. New games pin `experimental-road-plan-v1`. The [online host](../play/relay/game-client.js) uses the same policy and attaches any changed progress to the confirmed command's resulting state hash. Guests replay the host's commands through the existing relay.
- [Policy adapter](../play/bots/experimental/policy.js) takes an immediately winning build when available. It then uses the original v3 actor to rank legal economic actions, with the established Standard planner handling the other phases and actions.
- [Road search](../training/catan/road-goal.mjs) finds a legal route of up to two edges that would claim Longest Road. At the first eligible economic decision at six or more victory points, Road Plan commits for up to three economic decisions. It builds the next planned edge when legal and affordable. A completed or obstructed route ends the intervention. The browser build copies this module into the packaged runtime.
- [Browser inference](../play/bots/experimental/inference.js) verifies the byte hash of the float32 actor and uses the learner's projected observation and legal choices. Standard is the fallback if the model fails to load or score. The bot uses its own hand and visible board information. Opponent holdings and the future deck or dice stay outside the model inputs.

The actor has a 945-feature observation, a 128-unit encoder, a 184-feature candidate representation, and a residual bank-trade head. The browser asset is `play/bots/experimental/solo-v3-original.bin`. It comes from the original outcome-only v3 ONNX export at `cddcc56`. The current lab candidate serves a separate research role.

## Evidence and how to reproduce it

The full-game comparison rotated all three seats across 48 Random Island boards. All 576 games finished. Road Plan won 55/144 versus 45/144 for original v3 against two Standard bots, and 71/144 versus 58/144 against two shipped-v2 bots. The combined paired gain was 8.0 percentage points, with a board-bootstrap 95% interval of +4.2 to +12.2. Classic, four-player strength, and defense of an existing Longest Road award remain open.

Install Node 22 or later and the locked npm dependencies. For the Python lab, use the repository virtual environment with [the supported dependency ranges](../training/catan/requirements.txt).
Historical model manifests record the exact runtime versions used for their exports.

```sh
npm ci
npx playwright install chromium
npm run build
npm run check
npm run test:package
GAME_SHELF_STATIC_ROOT=dist npm run test:browser -- --project=play tests/play/experimental-bot.spec.js
```

On a fresh checkout, create the Python 3.11 or 3.12 virtual environment before
recovering the exact browser weights and rerunning the matchups.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r training/catan/requirements.txt

git show cddcc56:training/catan/models/candidate/model.onnx > /tmp/catan-original-v3.onnx
.venv/bin/python -m training.catan.export_browser_weights /tmp/catan-original-v3.onnx \
  /tmp/catan-original-v3.bin --version v3-original
cmp /tmp/catan-original-v3.bin play/bots/experimental/solo-v3-original.bin

.venv/bin/python -m training.catan.road_arena --run-dir training/catan/runs/road-arena-handoff \
  --seed-start 3003000 --seed-count 48 --workers 12
```

The benchmark command retrieves both frozen ONNX policies from Git, checks their hashes, and records the simulator source plus per-game outcomes. The original run used commit `69df88e`. Use a separate run directory when changing the simulator or board range.

## Continue from here

1. Start comparisons from Road Plan and original v3 on fresh board blocks. Keep the economic actor fixed when testing different strategic goals. Report the two opponent lineups separately and keep the seat rotations together when estimating uncertainty.
2. Use the [training guide](../training/catan/README.md) to generate and reuse matched rollout labels. The cache keeps projected positions, outcomes, and simulator-only worlds separate. Reuse the frozen v3 encoder for heads with the same input contract, or fit a new encoder to the projected positions.
3. Keep checkpoints and raw simulations under ignored `training/catan/runs/`. Each published experimental bundle includes exact model and source hashes, evaluation, and parity fixtures. A clean checkout can recover pinned actors from Git. It needs to regenerate the caches or obtain them from the maintainer to resume dataset work.
4. Keep model exports separate from browser promotion. When shipping a policy, update the version and run the [gated Pages checks](CI_DEPLOYMENT.md). Use the stable follow-up IDs BOT-VALIDATION-01 and BOT-14 in the [release backlog](MIGRATION_MVP_TODO.md) for broader gameplay and device validation.

The [experiment record](EXPERIMENTAL_SOLO_BOT.md) covers imitation, self-play, reward shaping, opponent diversity, the learned goal head, and the explicit Road Plan. Its mode names record what each historical release offered.
