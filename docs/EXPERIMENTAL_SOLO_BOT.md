# Experimental Solo bot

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
