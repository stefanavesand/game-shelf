# Local Catan model training

For the shipped policy and its exact benchmark, see the [Catan bot handoff](../../docs/CATAN_BOT_HANDOFF.md).

This is the repository version of the owner's first Jupyter experiment: real rules → Standard demonstrations → imitation → PPO → held-out evaluation → ONNX export. The notebook and CLI share Python modules; do not copy code between chat cells.

The original smoke experiment ran successfully on the owner's M4 Mac: 127 training decisions, 40 imitation-validation decisions, four PPO updates and eight completed training games without truncations. In the tiny held-out cohort, imitation/PPO won 0/6 games each (mean scores 2.67/3.0), versus Standard 2/6 and 8.0. **This is experimental tooling, not a stronger or promoted bot.** The recommended next step is more demonstrations and diagnostics before longer PPO runs.

## Setup on your Mac

From the repository root, with native Apple Silicon Python 3.12 (3.11 also supported) and Node.js 22+:

```sh
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -r training/catan/requirements.txt
python -m training.catan.run install-hook
```

The optional hook refuses a push of a missing, stale or uncommitted model when local training checkpoints exist. It does not create commits, train, export or modify another hook. Existing hooks are preserved; to chain manually, add this command to your own hook from the repository root:

```sh
.venv/bin/python -m training.catan.run check-model --committed --if-present
```

The check itself needs only standard-library Python. When an app change advances the rules, the hook can verify a byte-identical upstream bundle against its recorded Git source. Any new or changed bundle must match the current source, and the checkpoint and artifact integrity checks always apply. Use `check-model --committed --runtime` to require current-source compatibility and execute ONNX parity; that requires the installed dependencies.

## Use local Codex

Start Codex in this checkout and ask it to work on `training/catan/`. The scoped [AGENTS.md](AGENTS.md) defines the experiment, commands, source/privacy constraints, evaluation and model handoff. Keep training/encoder/rule changes committed before a long run or publishing: the exported model references their exact hashes.

Local Codex should run experiments, inspect metrics, export and commit the candidate without copying notebook cells from chat. It must report weak results honestly and must not integrate/promote a model into the app as a side effect.

## CLI: initial smoke run

```sh
python -m training.catan.run train --config training/catan/smoke.json --run-dir training/catan/runs/smoke
python -m training.catan.run evaluate --run-dir training/catan/runs/smoke --seed-count 2
```

`train`, `resume`, `import-legacy` and `evaluate` automatically export a **real** ONNX candidate and verify desktop ONNX Runtime parity. Missing export dependencies are detected before training. An export failure is an error; a checkpoint alone is not a successful handoff. Interrupted training retains the latest completed update; export/publish it explicitly before pushing.

`local.json` is a proposed larger starting configuration (100 demonstration games, 20 validation games, 25 imitation epochs, 100 × 128 PPO decisions), not a calibrated optimum:

```sh
python -m training.catan.run train --config training/catan/local.json --run-dir training/catan/runs/local
python -m training.catan.run resume --run-dir training/catan/runs/local --updates 20
python -m training.catan.run evaluate --run-dir training/catan/runs/local --seed-count 20
```

CPU is the default for this small network. `--device mps` uses Apple Metal when available. It does not accelerate the Node simulator. At the owner's observed ~5 learned decisions/second, 10,000 decisions alone take about 33 minutes, plus demonstrations/evaluation/export. Profile before scaling up. Actual throughput varies with reached positions.

## Warm-start imitation from an existing run

`resume` continues PPO using the same settings, model, optimizer and random state. It starts a fresh game after restoring the checkpoint. To run a new imitation experiment with the same encoder and board settings, reuse a trusted local imitation checkpoint and its saved training and validation demonstrations:

```sh
python -m training.catan.run train --config training/catan/runs/parity-imitation/config.json \
  --run-dir training/catan/runs/trade-finetune --reuse-run training/catan/runs/parity-imitation \
  --bank-trade-weight 0.4 --imitation-only
```

Choose the number of imitation epochs and learning rate in the new config. Transfer starts with a fresh optimizer. The extra bank-trade loss ranks legal bank trades when Standard chose one, alongside the full economic-action classification loss. Cached validation rows keep their original split. Evaluate the resulting checkpoint on new game seeds. The export records the input checkpoint and demonstration hashes. Changes to features, rules, the Standard profile, candidate generation or model architecture need an explicit migration before reuse.

## Keep the weights already trained with the standalone notebook

Only load your own trusted `.pt` files: `torch.load(..., weights_only=False)` uses pickle. The exact original notebook's schema/hash, upstream rule/policy bytes, feature contract and dimensions are checked before migration:

```sh
python -m training.catan.run import-legacy --checkpoint /path/to/game-shelf-rl-output/latest.pt --run-dir training/catan/runs/imported
python -m training.catan.run evaluate --run-dir training/catan/runs/imported --seed-count 2
```

The importer keeps model, optimizer and RNG state, starts a new game and exports ONNX. Historical CSVs have no checkpoint hash, so they are not certified as evaluation of the new artifact; run evaluation again. Different notebook versions or changed rules/features require an explicit migration. Checkpoints are not uploaded automatically from your Mac.

## Jupyter

```sh
python -m jupyter lab training/catan/train.ipynb
```

Run cells in order. Change the mode to `resume` or `legacy` to reuse a checkpoint; choose another run directory for a fresh experiment. The notebook calls the same modules and automatically exports at the end. Interruptions require recreating the simulator/loading the last checkpoint. A resume is not exact in-flight game replay.

## Publish the model back to GitHub

```sh
python -m training.catan.run publish --run-dir training/catan/runs/local --push
```

This command:

1. Loads the latest checkpoint and checks source/settings compatibility.
2. Exports `models/candidate/model.onnx`, with dynamic batch/candidate dimensions.
3. Checks ONNX structure and PyTorch/ONNX Runtime agreement on real synthetic projected observations, including a padded batch.
4. Writes a manifest, exact-model evaluation (or explicit `not_evaluated_for_this_checkpoint`) and parity fixtures.
5. Confirms referenced training/rule/encoder sources are already committed.
6. Stages and commits **only the four model bundle files**, preserving unrelated staged work.
7. Checks the committed bundle, then pushes the current branch to `origin` if `--push` was given.

Without `--push`, it stops after committing. Ordinary `git push` does not send uncommitted files; the optional hook catches that mistake. No Git LFS is needed for the small network; exports larger than 20 MiB are rejected for review. Training checkpoints, data, logs and notebook outputs are ignored. ONNX/manifest/metrics/fixtures are intentionally **not ignored** and travel as normal Git files.

After a pull, validate the actual committed handoff:

```sh
python -m training.catan.run check-model --committed --runtime
```

No `.onnx` is fabricated in this initial tooling commit. The first local `publish` supplies actual trained weights. Missing artifacts are not described as an exported model.

## Model contract and app integration

- The browser-safe [features.js](features.js) defines `economic-candidates-v1`: 945 observation values and 153 features per candidate, fixed board slots, relative player ownership and masked padding.
- Standard handles non-economic actions first. The model ranks legal roads/settlements/cities/best-rate bank trades/end-turn when Standard proposes an economic action. Its exact validated multi-card proposal is also included. This gate must be retained for parity.
- Only `catanView` observations enter policies. No opponent card types, deck order, RNG state or hidden future simulations enter model inputs.
- Rewards are win +1/loss −1; capped games bootstrap, are labeled separately and are not losses.
- Opponents are fixed Standard, not a historical-model self-play league yet.
- Manifest: source hashes/commit, config/dimensions, checkpoint hash, runtime versions, action counts, parity backend/tolerances, evaluation status and `experimental_not_promoted`.
- Parity fixtures include synthetic authorized views, candidates, features and expected logits/value for later browser encoder/inference tests.
- Browser inputs: float32 `observation [B,945]`, float32 `candidates [B,C,153]`, bool `mask [B,C]`; outputs `logits [B,C]`, `value [B]`. Choose the highest valid logit for greedy evaluation.
- Training outputs remain outside the PWA packaging allowlist. Offline Solo uses weights pinned independently from candidate publication. Model v1 comes from `87b59e3` and Model v2 comes from `a455393`. See [the runtime and release checks](../../docs/EXPERIMENTAL_SOLO_BOT.md). Publishing a new training candidate does not change the pinned runtime weights.

## Tests and verification limits

```sh
python -m unittest discover -s training/catan/tests -v
```

Standard-library/Node tests cover real IPC, privacy, exact legacy feature/candidate parity, cutoff labeling, invalid action handling, configuration and source/export integrity. Optional PyTorch tests cover masked model gradients and GAE when the dependencies are installed. The authoring Cloud environment lacks PyTorch/ONNX packages, so the refactored training/export/checkpoint path must pass the smoke run on the Mac; the earlier standalone notebook's training was exercised by the owner. Do not equate static checks with executed training or stronger play.

## Goal-conditioned experiments

The optional `economic-goal-candidates-v2` schema keeps the v1 board encoding and appends the Standard planner's selected goal, hand shortfalls before and after each legal action, and whether a road advances the selected route. The PWA imports v1 for its legacy model and v2 for the pinned mixed-Solo model.

Set `"feature_schema": "economic-goal-candidates-v2"` for a new training run. Set `"trade_head": true` to add a residual score that applies only to bank-trade candidates. All legal actions still compete in one softmax. Train the single scorer first, then pass `--demonstrations-from` with that run's `demonstrations.pt` to train the trade head from fresh weights using exactly the same examples and validation split. Compare both on matched fresh boards. V1 feature arrays lack planner goals and require fresh trajectories for these experiments.

## Frozen-opponent PPO

Fork a new PPO run from a trusted local imitation checkpoint using the same model and feature contract:

```sh
python -m training.catan.run fork-self-play --config /path/to/ppo-config.json \
  --checkpoint training/catan/runs/goal-trade-head/imitation.pt \
  --run-dir training/catan/runs/self-play
```

The learner starts from the parent weights with a fresh optimizer. The simulator rotates through zero, one, and up to all opponent seats using a frozen copy of that parent. Every lineup stays fixed for the game. Opponents use greedy scores and each seat sees its own legal projected choices. Standard fills remaining seats and still handles decisions outside the learned gate. Only learner decisions enter PPO updates. Resume preserves the opponent snapshot and starts a fresh game.

Use `--standard-only` for the fixed-Standard control. Pair it with a mixed-opponent run using the same parent checkpoint, RNG seed, `--board-seed-start`, and decision budget. For concurrent forks, use a unique `--bundle-dir` under `training/catan/models/.export-*` per run, then use `publish` to deliver the evaluated candidate.

To compare exploration schedules, keep seeds, budget and parent fixed and vary `entropy_start` and `entropy_end`. Training metrics record action counts, sampled policy entropy, KL from the frozen parent, and completed/capped games. Ordinary `evaluate` measures the parent and updated model using greedy actions against Standard on fresh boards.

For outcome-only v3 runs, append `--opponents fixed-v2` or `--opponents snapshot-pool` to `fork-self-play`. Both enable the versioned immediate-win gate. The snapshot pool saves frozen learner weights every four updates and alternates older and recent snapshots against the learner. Shipped v2 opponents retain the original gate. See the [v3 training and evaluation plan](../../docs/EXPERIMENTAL_SOLO_BOT.md#v3-outcome-only-training-plan).

## Parallel CPU evaluation

Split a held-out evaluation across independent CPU workers. Each worker uses one
PyTorch thread and plays every seat rotation on the boards assigned to it.

```sh
python -m training.catan.parallel_evaluate \
  --run-dir training/catan/runs/local \
  --seed-start 3001700 --seed-count 24 --workers 8
```

The command writes the standard `evaluation.json` report for the exact checkpoint
after all workers finish. Use `--output` to save a comparison separately. Use
`--opponents v2` on v3 runs to evaluate against the frozen imitation parent, and
`--include-guarded-parent` to add the immediate-win guard control. Set
`--player-count 4`, `--random-board` or `--no-random-board` to override the run
settings. Publish the report and candidate with the existing `publish` command.

On the 16-core M4 Max, evaluating the v3 candidate against Standard on eight
Random Island boards (seeds 3001620–3001627, 72 games including all controls and
seat rotations) took 422.2 seconds with one worker, 129.8 seconds with four, and
89.5 seconds with eight. All three reports were byte-for-byte identical. This
benchmark measures evaluation throughput.

## Paired VP reward trial

Start both arms from the same trusted v3 snapshot-pool checkpoint and use the
same fresh training seed range. The fork preserves the optimizer, sampler
state and saved opponents. Each arm uses the original frozen snapshot pool
throughout the trial.

```sh
python -m training.catan.run fork-reward-trial \
  --checkpoint /path/to/parent/latest.pt --board-seed-start 1240000 \
  --vp-weight 0.02 --updates 8 --run-dir training/catan/runs/vp-trial/shaped \
  --bundle-dir training/catan/models/.export-vp-shaped
```

Use weight zero and separate run and bundle directories for the outcome-only
control. At each learner transition, the shaped arm adds the discounted next
VP potential minus the current VP potential to the outcome reward. The
potential is the configured weight times the learner's own VP. A true
terminal state has zero potential, so the shaping terms telescope and
preserve the discounted terminal objective up to the starting potential.
A capped position keeps its potential and is bootstrapped. Compare arms by
win rate on fresh, seat-rotated boards against both Standard and shipped v2.

## Paired opponent trial

Use `fork-opponent-trial` with the same parent checkpoint, board seed start,
update count and device in both arms. Use distinct run and bundle directories.
Add `--standard-mix` in the treatment arm. In alternating two-block groups
of seat rotations, Standard replaces one shipped-v2 opponent. The learner
keeps one frozen v3 snapshot opponent in each game, and both arms use
outcome-only rewards. This schedule exposes each learner seat to both
snapshot ages with and without Standard.

Use `parallel_evaluate --ppo-only` to compare already selected PPO checkpoints
without repeating the imitation and Standard control rows. Terminal reports
include discarded cards, last selected settlement targets found unavailable after an opponent's
settlement, planner goal changes, and award ownership at the finish. Goal
changes can include completed plans. These counts describe the games and
cannot isolate the cause of a win or loss.

## Reusable goal rollouts

Generate or extend a local cache from the repository root:

```sh
python -m training.catan.goal_replay --seed-start 4200000 --seed-count 24 --workers 8
```

The cache lives under ignored `training/catan/runs/goal-replay/`. Each source
board contributes at most one position with at least six VP, two legal economic
actions, and two available goal types. Original v3 supplies the move scores
and Standard fills the opponent seats. The first goal is the adaptive Standard
planner baseline. For each alternative, the frozen move scorer conditions on
that plan for up to three learned decisions, falling back when it is unavailable,
then resumes normal v3 play. The existing goal generator offers settlement,
city and development targets. Settlement plans can include road routes.

Each alternative shares sampled worlds and dice streams with the baseline.
The sampler preserves the projected observation and randomizes the hidden
allocation of hands and unplayed development cards. It uses public counts
and known cards and does not model inferences from the earlier move history.
Because branches can reach rolls at different turns, the matched stream
aligns draws by occurrence. Wins and cutoffs are recorded separately.

- `worlds/` stores simulator-only synthetic snapshots. Keep it local and
  exclude it from neural inputs.
- `positions/` stores the projected board, v3 observation vector, and plausible
  goals. Board seed and revision are grouping metadata. Exclude them from
  neural inputs.
- `labels/` stores each branch result, including separate world sets for choosing
  an alternative and checking it. `dataset.json` joins observable positions
  to outcome counts and keeps all alternatives from a board in one partition.
- `manifest.json` pins the label generator, simulator, policy and rollout settings.
  Running the same command again reuses completed boards. Add new board seeds
  with the same settings to extend the dataset. Choose a new cache directory
  to change the labeling method.

A new goal head can call
`training.catan.goal_replay.load_v3_encoder(cache / 'frozen-v3.onnx')` to get
the original frozen 945-to-128 observation encoder. Its input feature order
and width must match v3. A different encoder architecture can use the same
projected positions and labels with its own feature representation. Evaluate
rankers on disjoint boards before testing gameplay against the original v3.

The initial 24-board run (4200000–4200023) on the M4 Max saved 18 positions
and completed 368 branches with zero cutoffs. Four boards with positions
were assigned to validation. Generation took about 108 seconds and a cached
rerun took 0.21 seconds. The selection worlds favored an alternative on two
positions. On eight independent matched worlds from those positions, the
alternatives won twice and the adaptive planner baseline won zero times.
One position improved and one tied. This is a pipeline and label-stability
pilot. A larger dataset is needed to evaluate a goal ranker.

## Train a goal ranker from the cache

```sh
python -m training.catan.goal_replay --seed-start 4200000 --seed-count 120 --workers 10
python -m training.catan.goal_replay --cache training/catan/runs/goal-replay-heldout \
  --seed-start 4201000 --seed-count 48 --workers 6
python -m training.catan.goal_ranker --held-out training/catan/runs/goal-replay-heldout
```

The ranker loads the frozen v3 observation encoder and fits only a shared
head on the cached win counts. A candidate gets a separate score from its goal
type, route length, resource costs and deficits, and planner estimates.
Validation boards select the stopping epoch. A goal replaces the adaptive
planner's choice only if its predicted win probability is at least five
percentage points higher. Held-out evaluation pairs the ranker's choice and
the baseline on the same confirmation worlds. It measures one late-game
intervention against Standard. Full games with repeated interventions and
other opponent pools are separate tests.

The goal-ranker ONNX and its manifest, evaluation, and parity fixtures are
stored under `models/goal-ranker/`. The move scorer has its own existing
candidate bundle. Use `--width` and a new `--output` directory to compare head
architectures on cached data. Use validation data for such choices and
reserve separate fresh boards for final evaluation.

The archived ranker uses `--margin 0` and the separate confirmation cache
from board seeds 4201100–4201147. See the [experiment results](../../docs/EXPERIMENTAL_SOLO_BOT.md#frozen-encoder-goal-ranker).

## Explicit Longest Road replay trial

```sh
python -m training.catan.goal_replay --cache training/catan/runs/road-goal-trial \
  --longest-road-trial --seed-start 4202000 --seed-count 48 --workers 10
python -m training.catan.road_trial training/catan/runs/road-goal-trial
```

Generate a fresh comparison cache with board seeds 4202100–4202147 for the
replication. Each eligible board supplies one late-game position. The
planner searches for up to two legal roads that capture the award outright,
or extend a threatened lead. During the three-decision test window, the
branch takes the next edge when legal and affordable. Otherwise the frozen
v3 actor scores legal economic moves with the remaining route as context.
A completed or obstructed route ends the intervention. The adaptive planner
and alternate city or settlement branches use the same sampled worlds and
original v3 move weights.

The summary compares branches within a shared world and resamples entire
boards for its descriptive interval. Road-trial labels use a new goal kind
and remain available in the local cache for a future award-aware goal head.
The existing city/settlement/development ranker still uses its original cache.

## Full-game Longest Road evaluation

```sh
python -m training.catan.road_arena --run-dir training/catan/runs/road-arena \
  --seed-start 3003000 --seed-count 48 --workers 12
```

The arena compares original v3 with the same actor plus a single three-decision
road intervention. It triggers on the first eligible economic decision at six
or more VP with a legal claim route and another economic choice. Each policy
plays every seat on every board against two Standard opponents and separately
against two shipped-v2 opponents. The arena uses the pinned ONNX exports and
saves per-game results with source and checkpoint hashes.

The release gate was set before the run. The pooled paired board-bootstrap
95% interval must clear zero, each matchup must have a nonnegative observed
win-rate difference, and every game must finish within the action cap.
