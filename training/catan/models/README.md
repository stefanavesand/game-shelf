# Experimental candidate artifacts

The first real local export creates `candidate/model.onnx`, `manifest.json`, `evaluation.json` and `parity-fixtures.json`. These four files must be committed together using `python -m training.catan.run publish --run-dir training/catan/runs/NAME --push`.

They are intentionally normal Git files, outside the app package. There is no placeholder model or automatically promoted app bot. Run `python -m training.catan.run check-model --committed --runtime` after pulling an export. See the [training guide](../README.md) and [Codex instructions](../AGENTS.md).
