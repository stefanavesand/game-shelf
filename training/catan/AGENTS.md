# Local model-training instructions

Read [README.md](README.md) before changing or running this lab. Root AGENTS.md still applies. Use English in code/docs. Work in the existing checkout and virtual environment; never copy notebook cells from chat or maintain a second training implementation.

## Scope and baseline

- This is experimental training, not a production bot promotion. The owner's first smoke model was materially weaker than Standard (0/6 versus 2/6 wins; tiny sample). Do not label an export stronger without held-out evidence.
- Use the real rules under play/catan/rules and the current Standard profile. Keep training, inference/feature code, authoritative rules, transport, storage and UI separate.
- Only projected human-equivalent observations may enter a model or policy. Never use hidden hands, deck order, RNG seed/state or future private-state rollouts as features.
- Features.js is browser-safe; keep its semantics/order and dynamic action mask explicit. Changing features/architecture/gating requires a new schema/migration and new parity evidence; never silently load incompatible checkpoints.
- Standard handles non-economic actions first; the learned economic candidate gate is part of the model contract. There is no full self-play league yet.

## Experiment workflow

1. Inspect git status and existing runs; preserve checkpoints and unrelated edits. Use .venv (`python -m pip install -r training/catan/requirements.txt`) and Node 22+.
2. Run focused tests. Commit training/encoder/rule changes before long training/publishing so the model's source identity exists in Git.
3. Prefer imitation diagnostics and more demonstrations before longer PPO. Report nontrivial-choice accuracy and economic action counts, not only total classification accuracy. Do not tune against final-test seeds.
4. Use `python -m training.catan.run train/resume/evaluate`; the notebook uses the same TrainingRun class. Choose a new run directory for new configs. Resume starts a fresh game, not exact mid-game replay.
5. Use separate demonstration/training/validation/final seed ranges; rotate learner seats. Keep failures/truncations visible. Seed rotations are correlated; tiny cohorts do not establish strength.
6. Commands finishing training/evaluation automatically export and validate ONNX. Do not call a checkpoint-only or failed-export run complete. After an interruption use export/publish on the latest complete checkpoint.

## Required handoff to the repository

- Always deliver the actual trained ONNX, manifest, current-checkpoint evaluation (or explicit unevaluated status) and parity fixtures under models/candidate/. Checkpoints/data/logs stay in ignored runs/.
- Run `python -m training.catan.run publish --run-dir training/catan/runs/NAME --push` to export, verify, commit only the four candidate artifacts and push the current branch. Existing owner authorization to commit/push applies. Do not manufacture weights or claim that git push includes uncommitted outputs.
- Run `check-model --committed --runtime`. Preserve hashes, versions, feature schema, exact checkpoint identity and experimental promotion status. A failed runtime/source/hash check is a blocker; fix/report it rather than disabling it.
- Install the `install-hook` check during local setup when no conflicting hook exists; otherwise chain its check without replacing the existing hook. It blocks stale/uncommitted handoffs. Never replace another hook or change remote/branch history automatically.
- Legacy standalone notebook checkpoints require explicit import-legacy and the exact verified original schema/source hashes. Only load trusted local pickle files. Do not upload personal game saves or credentials.
- Push candidate artifacts without changing the app's active bot, PWA cache/package or deployment gates. Browser ONNX Runtime integration and promotion require a separate task and measured comparison to Standard.

## Useful commands

```sh
python -m unittest discover -s training/catan/tests -v
python -m training.catan.run train --config training/catan/local.json --run-dir training/catan/runs/local
python -m training.catan.run resume --run-dir training/catan/runs/local --updates 20
python -m training.catan.run evaluate --run-dir training/catan/runs/local --seed-count 20
python -m training.catan.run publish --run-dir training/catan/runs/local --push
```

Report device/backend, config/source/checkpoint identities, completed/capped games, evaluation size/outcomes, runtime parity and the pushed commit. State what was not executed. Keep production CI checks intact; do not add long training jobs to app CI.
