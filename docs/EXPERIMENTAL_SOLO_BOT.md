# Experimental Solo bot

New offline Solo games offer Experimental in the Bot level menu. Standard remains the default. The save records the version of the Experimental policy separately from the rule state. The rules still see Standard seats, and the Standard planner still owns its per-seat memory. Existing and online games keep their established options.

Choose **Standard + Experimental** in offline Solo to seat one Experimental bot and fill the remaining bot seats with Standard. The game shows each bot’s policy in the player row and preserves the assignment on resume. This works with three or four total players.

The model ranks projected legal economic actions only on main-phase decisions when Standard proposes an economic action and there is no pending offer. Bank choices use the applicable unit rate, and the adapter validates a Standard batched proposal before adding it. Standard supplies the fallback if the model asset or inference fails. The rules apply the resulting action through the usual Solo command path.

The pinned weights came from the ONNX export at `87b59e3`. The held-out run covered three seats across four boards. The candidate won 0 of 12 rotations, and Standard won 4 of 12. The browser evaluates the actor on the same features and uses the model's highest legal logit. The conversion script extracts the dense actor and encoder weights as little-endian float32, and the PWA verifies the exact binary hash. To reproduce it from the pinned export:

```sh
git show 87b59e3:training/catan/models/candidate/model.onnx > /tmp/experimental-solo-v1.onnx
.venv/bin/python -m training.catan.export_browser_weights /tmp/experimental-solo-v1.onnx play/bots/experimental/solo-v1.bin
```

The packaged browser tests use the pinned run's parity fixtures and cover offline availability, fallback, save and resume. The package and public hash checks also cover the weight asset. Physical-device behavior and latency remain part of BOT-14. The training sample and strength comparison remain part of BOT-VALIDATION-01. See the [migration backlog](MIGRATION_MVP_TODO.md).
