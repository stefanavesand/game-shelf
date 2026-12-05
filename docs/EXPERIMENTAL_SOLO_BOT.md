# Experimental Solo bot

For the released policy, supported game options, and reproducibility instructions, see the [Catan bot handoff](CATAN_BOT_HANDOFF.md). This page records the experiments and the options each release offered.

New offline Solo games offer Experimental in the Bot level menu. Standard remains the default. The save records the version of the Experimental policy separately from the rule state. The rules still see Standard seats, and the Standard planner still owns its per-seat memory. Existing and online games keep their established options.

Choose **Standard + Model v2** in offline Solo to seat one goal-conditioned model and fill the remaining bot seats with Standard. Each bot's policy is labeled in the player row and preserved on resume. This works with three or four total players. Existing mixed games keep Model v1. New all-model Solo games can still choose Model v1.

The model ranks projected legal economic actions only on main-phase decisions when Standard proposes an economic action and there is no pending offer. Bank choices use the applicable unit rate, and the adapter validates a Standard batched proposal before adding it. Standard supplies the fallback if the model asset or inference fails. The rules apply the resulting action through the usual Solo command path.

Model v1 came from the ONNX export at `87b59e3`. The held-out run covered three seats across four boards. The candidate won 0 of 12 rotations, and Standard won 4 of 12. The browser evaluates the actor on the same features and uses the model's highest legal logit. The conversion script extracts the dense actor and encoder weights as little-endian float32, and the PWA verifies the exact binary hash. To reproduce it from the pinned export:

```sh
git show 87b59e3:training/catan/models/candidate/model.onnx > /tmp/experimental-solo-v1.onnx
.venv/bin/python -m training.catan.export_browser_weights /tmp/experimental-solo-v1.onnx play/bots/experimental/solo-v1.bin
```

The packaged browser tests use the pinned run's parity fixtures and cover offline availability, fallback, save and resume. The package and public hash checks also cover the weight asset. Physical-device behavior and latency remain part of BOT-14. The training sample and strength comparison remain part of BOT-VALIDATION-01. See the [migration backlog](MIGRATION_MVP_TODO.md).

## Standard comparison

The comparison places one learned policy against two Standard bots and rotates the learned policy through all three seats on each Random Island board with Friendly robber enabled. The all-Standard control tracks the corresponding seat on the same board seed. Treat each board as one independent unit when estimating uncertainty across the seat rotations.

| Training run | Held-out board seeds | Imitation wins and mean VP | PPO wins and mean VP | Standard wins and mean VP |
|---|---|---|---|---|
| 64 demonstrations, four PPO updates | 3000100–3000111 | 0/36, 4.28 | 0/36, 4.06 | 12/36, 7.78 |
| 100 demonstrations, one PPO update | 3000200–3000211 | 0/36, 4.83 | 1/36, 4.67 | 12/36, 7.78 |

All games completed. The two rows use separate board cohorts. The 100-demonstration PPO model built 114 roads and 27 settlements in its tracked seats. Standard built 138 roads and 76 settlements in the corresponding control seats. On 377 shared validation decisions with multiple candidates, the two PPO models matched Standard 172 and 170 times respectively. Better road-choice accuracy in the second run came with fewer correct end-turn decisions. Next, test features for whether a road opens a legal settlement site and whether a bank trade moves the hand closer to a build. Evaluate on fresh boards and keep the shipped policy pinned while the gap remains.

### Goal-conditioned scorer comparison

The v2 encoder gives the candidate scorer the Standard planner's selected goal and goal-relative action features. The two v2 networks and the v1 imitation control used the same 2,147 training positions, 385 validation positions and 40 imitation epochs at width 128. No PPO was used for this comparison. The trade head adds a score adjustment only for bank trades, with all candidates sharing the same ranking.

| Policy | Exact matches on validation decisions with multiple choices | Wins and mean VP on 12 held-out boards |
|---|---:|---:|
| V1 imitation | 95/230 | 3/36, 4.92 |
| V2 single scorer | 203/230 | 7/36, 7.42 |
| V2 scorer with trade head | 207/230 | 8/36, 7.39 |
| Standard | Reference | 12/36, 7.72 |

The comparison used seeds 3000700–3000711. On a separate confirmation cohort using seeds 3000800–3000823, the trade-head model won 18/72 and averaged 7.26 VP. The Standard control won 24/72 and averaged 7.50 VP. All evaluation games completed. Goal features substantially improved imitation and mean game score. The comparison showed a small difference between the two scorer architectures and the confirmation run still favors Standard on wins. This remains a training candidate. The published PWA uses the pinned Solo v1 weights.

### Frozen-opponent PPO comparison

Two runs started from the same goal-conditioned imitation checkpoint and used eight PPO updates of 64 learner decisions on the Mac CPU. Both rotated the learner through all three seats and scheduled zero, one or two frozen opponents, with Standard filling the remaining opposing seats. Each completed 13 training games with zero truncations. The entropy bonus was the only configured difference.

| Policy | Wins and mean VP on 12 comparison boards | Wins and mean VP on 24 confirmation boards |
|---|---:|---:|
| Imitation parent | 10/36, 7.83 | 16/72, 7.13 |
| PPO with bonus 0.020 → 0.005 | 9/36, 7.50 | — |
| PPO with bonus 0.005 → 0.001 | 12/36, 8.06 | 17/72, 7.35 |
| Standard | 12/36, 7.78 | 24/72, 7.57 |

The low-bonus policy stayed closer to the imitation parent on 230 common validation decisions with multiple choices. Mean KL from the parent was 0.066 versus 0.194 with the reference bonus. Its realized entropy was higher on those positions. Confirmation used disjoint seeds and still favored Standard on wins. This comparison varies the entropy bonus under one fixed opponent schedule. It does not isolate the effect of self-play versus training solely against Standard.

### Standard-only opponent control

Three pairs started from the same goal-conditioned imitation checkpoint and used the lower entropy bonus with 512 learner decisions per run. Each pair shared the training RNG and board-seed range. The ranges differed across pairs. The only change within each pair was whether all opponents were Standard or some seats used the frozen parent. The Standard-only runs completed 14, 12 and 15 training games. The mixed runs completed 13, 11 and 15, with 1,124 frozen opponent decisions in total. No training or evaluation games truncated.

| Training RNG seed | Standard-only training wins and mean VP | Mixed training wins and mean VP |
|---|---:|---:|
| 20261202 | 7/36, 7.25 | 6/36, 7.53 |
| 20261203 | 8/36, 7.56 | 7/36, 7.50 |
| 20261204 | 9/36, 7.42 | 6/36, 7.47 |
| Total | 24/108, 7.41 | 19/108, 7.50 |

All six models were evaluated against Standard on the same 12 fresh boards, seeds 3001100–3001111, with the tracked seat rotated. The shared imitation parent won 8/36 and averaged 7.53 VP. The all-Standard control won 12/36 and averaged 7.92 VP. A descriptive bootstrap that resamples paired training runs and board blocks gives a 95% interval of −12.0 to +2.8 percentage points for mixed minus Standard-only win rate. The benefit of frozen opponents remains unproven under this small training budget. The exported checkpoint is the median-win Standard-only replicate. Use Standard as the next training control and prioritize labeling decisions in learner-generated late-game positions.

### Model v2 in mixed Solo

The Model v2 release uses the goal-conditioned imitation checkpoint at `a455393`. The selection compared three checkpoints on Random Island boards with Friendly robber and seat rotation, using seeds 3001200–3001223. The imitation checkpoint and lower-entropy frozen-opponent PPO each won 19/72. Imitation averaged 7.54 VP, compared with PPO's 7.38 VP. The strongest replicate from the preceding Standard-only PPO comparison won 16/72 and averaged 7.42 VP. The Standard control won 24/72 and averaged 7.68 VP. All evaluation games finished.

The browser uses the Standard planner's selected goal, the v2 candidate encoder, and the shared scorer with its bank-trade head. Model v2 falls back to Standard when the model cannot run. Standard seats use the established planner directly.

```sh
git show a455393:training/catan/models/candidate/model.onnx > /tmp/experimental-solo-v2.onnx
.venv/bin/python -m training.catan.export_browser_weights /tmp/experimental-solo-v2.onnx play/bots/experimental/solo-v2.bin --version v2
```

## V3 outcome-only training plan

**Objective.** Beat shipped Model v2 while maintaining performance against Standard. Start from the exact v2 imitation weights at `a455393`. The shipped binary remains the stable comparison point.

1. Add a v3 training gate that takes an immediately winning legal economic build, including a road that wins through Longest Road. Keep the v2 feature encoder and architecture. Standard still chooses goals and handles actions outside the learned economic gate. Compare shipped v2 with and without the safeguard to measure its contribution separately.
2. Run two arms with the same parent checkpoint, fresh optimizer, paired RNG and board ranges, and the same lower entropy schedule (0.005 → 0.001). The fixed-v2 arm uses shipped v2 opponents. The snapshot-pool arm starts there, then rotates recent and older frozen v3 checkpoints into one opponent seat while keeping at least half the opponents on v2. Freeze every seat assignment for the game. Only the learner's decisions enter PPO. Use terminal win +1, loss −1 and zero intermediate reward, with capped games bootstrapped and reported.
3. Smoke-test 512 learner decisions per arm. Then run three paired training seeds at 4,096 learner decisions per run. Save checkpoints at 1,024, 2,048 and 4,096 decisions. Compare across equal decision budgets, record completed games and select a checkpoint by wins, using mean VP as the tiebreaker.
4. Evaluate the checkpoint using greedy actions on at least 24 untouched boards per confirmation lineup, rotating all seats against shipped-v2 opponents and against Standard. Include the shipped and safeguarded v2 controls. Use the same board seeds and seats for every comparator. The initial benchmark is three-player Random Island. Before proposing a release, also check Classic and four-player games separately.
5. Primary metric is paired win-rate difference, with uncertainty estimated by resampling boards and retaining their seat rotations. Require the confirmation interval to support a gain over shipped v2 and rule out a loss of more than five percentage points versus v2's established performance against Standard. Track VP, winning builds, discards and stalls as diagnostics. Expand confirmation with the same frozen checkpoint if evidence is inconclusive.

Use board seeds from 1000000–1999999 for training. Checkpoint selection uses 3001300–3001307 and confirmation uses 3001400–3001423. These are disjoint from earlier published comparisons. If the pool wins across training seeds, expand the opponent pool. If both arms stall, compare one position-based reward change against the outcome-only control. If late-game goal choices remain the limiting factor, test learned goal ranking separately.

**Handoff.** Publish the selected experimental ONNX, exact checkpoint evaluation and parity fixtures. Keep the installed mixed mode on v2 during training. Track strength and device follow-ups under BOT-VALIDATION-01 and BOT-14.

### V3 first outcome-only experiment results

The six full-budget runs used 24,576 learner decisions across 680 completed games, with zero truncations. The snapshot-pool runs included 252 games against a frozen v3 copy. Both arms trained with game outcomes and used the same winning-build gate. The new training used no imitation labels. The 1,024-decision checkpoints scored identically within each pair because the snapshot pool entered after that checkpoint. On the fixed eight selection boards, snapshot-pool checkpoints won 28/72 versus fixed-v2 checkpoints' 24/72 at 2,048 decisions, and 30/72 versus 25/72 at 4,096. The selected checkpoint used the snapshot pool, RNG seed 20261204 and 2,048 learner decisions. It finished 57 training games, including 28 with a frozen v3 opponent.

| Tracked policy | Against shipped v2 opponents | Against Standard opponents |
|---|---:|---:|
| Shipped v2 | 48/144 wins, 8.07 VP | 40/144 wins, 7.47 VP |
| V2 with winning-build safeguard | 58/144 wins, 8.13 VP | 47/144 wins, 7.55 VP |
| V3 candidate | 68/144 wins, 8.16 VP | 46/144 wins, 7.55 VP |
| Standard control | — | 48/144 wins, 7.68 VP |

Confirmation pooled the original 24 boards and a 24-board extension, seeds 3001400–3001447, using the same checkpoint throughout. On paired board resamples, the v3 win-rate gain against v2 opponents was 13.9 percentage points versus shipped v2 (descriptive 95% interval +7.6 to +20.8) and 6.9 points versus safeguarded v2 (+1.4 to +12.5). Against Standard opponents, v3 improved 4.2 points over shipped v2 (−0.7 to +9.0), which met the planned five-point noninferiority margin. The interval is descriptive because confirmation expanded after the first cohort.

On four separate Classic boards, v3 won 6/12 against Standard opponents, versus 4/12 for shipped v2 and 8/12 for safeguarded v2. On four separate four-player Random Island boards it won 2/16, the same as shipped v2 and one fewer than safeguarded v2. These small checks establish execution across the supported formats and leave comparative strength there uncertain. All evaluation games completed. The selected model is a research candidate. Mixed Solo still uses the shipped v2 policy.

### V3 checkpoint continuation

The M4 Max CPU resumed the selected 2,048-decision checkpoint from bundle commit
`cddcc56` with its optimizer and frozen opponent pool. Eight more PPO updates
added 2,048 learner decisions and 58 completed games, including 21 learner
wins and zero truncations. Every completed game included a v3 snapshot in one
opponent seat. The reward and winning-build gate were the same as in the
original run.

Both checkpoints played all three seats on 12 fresh Random Island boards
(seeds 3001800–3001811). Each matchup used two opponents of the listed policy.
All evaluation games finished.

| Tracked policy | Against shipped v2 opponents | Against Standard opponents |
|---|---:|---:|
| Original v3, 2,048 decisions | 17/36 wins, 8.17 VP | 13/36 wins, 7.78 VP |
| Continued v3, 4,096 decisions | 16/36 wins, 8.11 VP | 10/36 wins, 7.44 VP |

The paired win-rate difference was −2.8 percentage points against v2
(descriptive board-bootstrap 95% interval −13.9 to +8.3) and −8.3 points
against Standard (−16.7 to 0.0). The 2,048-decision checkpoint remains the v3
reference for future experiments. The continuation is archived as an
experimental bundle with both matchup reports. Mixed Solo uses shipped v2.

### Model v3 playtest in mixed Solo

Release 0.15.12 adds **Standard + Model v3** to offline Solo. One bot uses the
4,096-decision continuation from `0a3f6a6` and the other bot seats use Standard.
The roster shows each bot's policy. The v3 browser policy uses the same winning-build
guard as training, including wins by Longest Road. **Standard + Model v2** is still
available for comparison, and saved games retain their model assignments.

Reproduce the v3 browser weights from the pinned export:

```sh
git show 0a3f6a6:training/catan/models/candidate/model.onnx > /tmp/experimental-solo-v3.onnx
.venv/bin/python -m training.catan.export_browser_weights /tmp/experimental-solo-v3.onnx play/bots/experimental/solo-v3.bin --version v3
```

### Paired victory-point reward trial

Both arms resumed the original 2,048-decision v3 checkpoint on the M4 Max CPU.
Each added eight PPO updates and 2,048 learner decisions. The arms shared the
optimizer and sampler starting state, seat rotation, training seed start
1240000, and a frozen opponent pool from v3 updates 4 and 8. The control kept
the outcome-only reward. The shaped arm used a potential of 0.02 times the
learner's own VP, with zero potential at a true terminal state. Each arm
completed 56 games with zero cutoffs. The control won 15 training games and
the shaped arm won 12.

All three checkpoints played each seat on 12 fresh three-player Random
Island boards (seeds 3001900–3001911) against two opponents of the listed
policy. All evaluated games completed.

| Tracked policy | Against shipped v2 opponents | Against Standard opponents |
|---|---:|---:|
| Original v3 | 17/36 wins, 8.42 VP | 11/36 wins, 7.92 VP |
| Outcome-only control | 13/36 wins, 8.08 VP | 9/36 wins, 7.67 VP |
| VP-shaped trial | 12/36 wins, 7.97 VP | 9/36 wins, 7.44 VP |

Versus the control, the shaped arm's paired win-rate difference was −2.8
percentage points against v2 (descriptive board-bootstrap 95% interval
−13.9 to +8.3) and 0.0 against Standard (−8.3 to +8.3). This single training
pair provides no evidence of improvement from this reward at the tested
weight. The original v3 remains the training reference. The experimental
bundle archives the shaped policy and all three checkpoints' evaluation
reports. The browser continues to use its pinned Model v3 playtest weights.

### Paired Standard-opponent trial

Both arms resumed original v3 on the M4 Max CPU with the same optimizer,
sampler state, outcome reward, board seed start 1250000, and fixed v3
snapshots from updates 4 and 8. The control kept shipped v2 in the remaining
opponent seat. The treatment replaced that seat with Standard in half the
scheduled games. Each arm ran eight updates and 2,048 learner decisions.
The control completed 55 games. The treatment completed 59, including
29 with Standard. No training games truncated.

Each checkpoint was evaluated on all three seats of 24 fresh Random Island
boards (3002000–3002023) against two opponents of the listed policy. The
original v3 reference reused the exact parent weights, verified tensor by
tensor. All 432 checkpoint evaluation games completed.

| Tracked policy | Against shipped v2 opponents | Against Standard opponents |
|---|---:|---:|
| Original v3 | 35/72 wins, 8.46 VP | 18/72 wins, 7.60 VP |
| Original-pool control | 34/72 wins, 8.33 VP | 20/72 wins, 7.51 VP |
| Pool with Standard | 31/72 wins, 8.18 VP | 21/72 wins, 7.54 VP |

The mixed arm gained 1.4 percentage points versus the control against
Standard (descriptive paired board-bootstrap 95% interval −6.9 to +11.1)
and lost 4.2 points against shipped v2 (−13.9 to +5.6). This single training
pair provides no evidence of a reliable improvement across both matchups.

The original v3 held Longest Road at the finish in 49 of 53 wins and two of
91 losses across the two lineups. It held Largest Army in three games.
Discards and goal changes were frequent in both wins and losses. These are
game-level associations. They leave open whether the planner should pursue
Longest Road earlier or choose a different scoring route when it falls
behind. The experimental bundle archives the mixed arm and all three
evaluation reports. The PWA uses its pinned playtest weights.

### Frozen-encoder goal ranker

The first goal ranker used 89 cached late-game positions from 120 Random
Island boards (4200000–4200119). The cache contained 1,848 completed
rollouts. Training used 72 positions and validation used 17. The actor
that plays economic moves stayed fixed. The ranker reused the exact original
v3 observation encoder and fit a 32-unit shared goal head. Training selected
epoch 14 by validation log loss. Training, evaluation and ONNX export from
the completed caches took about 1.3 seconds on the M4 Max CPU.

The preset five-point confidence margin chose the adaptive planner's goal
on all 36 eligible positions from a fresh cohort (4201000–4201047).
Both policies won 53 of 144 matched continuations against two Standard bots.
On the validation positions, allowing any positive predicted advantage
resulted in 27 wins versus the baseline's 23 out of 68 matched continuations.
That configuration was then evaluated on a new set of boards.

On fresh boards 4201100–4201147, the ranker switched on 13 of 41 positions.
It won 62 of 164 matched continuations against two Standard bots, compared
with 61 for the baseline. The paired difference was +0.6 percentage points
(descriptive board-bootstrap 95% interval −5.5 to +6.7). All paired
continuations completed. These results cover one intervention per game
against Standard. They do not establish stronger full-game play or performance
against shipped v2. The goal ranker is an experimental ONNX artifact in
`training/catan/models/goal-ranker/`.

### Goal Ranker playtest

Release 0.15.13 adds **Standard + Goal Ranker (Experimental)** to offline
Solo. The ranked seat uses original v3's frozen economic move scorer and the
exported goal head. On its first eligible economic decision at six or more
points, it compares the planner's goal with the best available goals of
other types. A selected alternative conditions at most three economic
decisions. Saved games retain their model assignment and intervention state.
The earlier v3 and v2 options remain available.

The browser packages the actor and goal head as verified float32 weights.
The head shares the actor's original v3 observation encoder. Its archived
single-intervention benchmark measured 62/164 wins versus 61/164 with the
original planner, so the option is for playtesting.

### Explicit Longest Road replay experiment

Two cohorts of 48 fresh Random Island boards (4202000–4202047 and
4202100–4202147) yielded 61 eligible late-game positions and 1,248
completed continuations against two Standard bots. Original v3 supplied
economic move scores. The experimental branch committed to a specific legal
route of at most two roads for up to three economic decisions. It took the
next road when legal and affordable. The comparison branch used the adaptive
planner throughout. There were no cutoffs. All sampled positions concerned
claiming Longest Road. Defense is supported by the route planner, with no
defense positions in these cohorts.

| Cohort | Sampled worlds | Road plan | Adaptive planner |
|---|---|---:|---:|
| Initial, 28 positions | First set | 56/112 | 56/112 |
| Initial, 28 positions | Confirmation | 60/112 | 53/112 |
| Replication, 33 positions | First set | 72/132 | 55/132 |
| Replication, 33 positions | Confirmation | 62/132 | 57/132 |
| Both cohorts | Confirmation | 122/244 | 110/244 |

Across both confirmation sets, the road branch changed the first move in
172 of 244 paired worlds and held the award at the finish in 145/244
versus 108/244. The win-rate difference was +4.9 percentage points
(descriptive board-bootstrap 95% interval −0.8 to +11.1). On the subset
with a distinct city alternative, the confirmation branches won 28/48
versus 26/48. On the subset with a distinct settlement alternative,
they won 46/88 versus 40/88. These subsets overlap with the adaptive-planner
comparison and are descriptive.

Both fresh cohorts favor the explicit claim in their confirmation worlds.
The uncertainty still includes no gain. The result concerns one
late-game intervention on selected positions against Standard. Full games,
shipped-v2 opponents and defense require separate evaluation. The cache and
comparison command are documented in the [training guide](../training/catan/README.md#explicit-longest-road-replay-trial).

### Full-game Road Plan release

On 48 fresh Random Island boards (3003000–3003047), original v3 and the
Road Plan variant each played all three seats against both opponent types.
All 576 games finished. The variant reused original v3's weights and
triggered the claim intervention in 213 of its 288 games.

| Opponents | Original v3 | Road Plan | Paired gain (95% interval) |
|---|---:|---:|---:|
| Two Standard bots | 45/144 | 55/144 | +6.9 pp (+2.1 to +12.5) |
| Two shipped v2 bots | 58/144 | 71/144 | +9.0 pp (+3.5 to +14.6) |
| Combined | 103/288 | 126/288 | +8.0 pp (+4.2 to +12.2) |

Intervals resample whole boards. The result met the preset release criteria
for three-player Random Island. Classic, four-player and defense strength are
separate questions. Release 0.15.14 exposes the tested claim policy under
**Standard + Road Plan** in offline Solo. Model v3 and the experimental Goal
Ranker remain selectable. The Road Plan keeps its once-per-game commitment
state when a game is resumed.
