# Third-party notices

## Catan setup bot heuristic

The settlement-scoring heuristic in `src/game/session/bot.ts` adapts `strongEvaluateVertex` from [8910work-cell/catan-ai](https://github.com/8910work-cell/catan-ai/blob/3e75df8c48e44a3f474a0bb366f654844cec3d37/strong_ai.js), pinned at commit `3e75df8c48e44a3f474a0bb366f654844cec3d37`.

Copyright (c) 2026 8910work-cell. MIT license; full notice in [licenses/catan-ai-MIT.txt](licenses/catan-ai-MIT.txt).

Adaptations: English comments, explicit player observation, canonical OpenCatan coordinates/resources, no global state, bounded legal-choice selection and injected tie-breaking randomness. No upstream UI, artwork, TensorFlow, learned weights or MCTS runtime is imported. Other action priorities and session integration are implemented here.

This notice does not resolve licensing/asset questions for the pre-existing OpenCatan code. See PRD LEG-01 and the rights follow-up.

## PWA Catan engine extraction

play/catan/rules/bot.js retains the full catan-ai MIT notice for the settlement-scoring adaptation. It does not license the whole engine as catan-ai code. Other extracted module origins and newly authored replacement helpers are recorded in [the engine guide](docs/CATAN_ENGINE.md) and [source manifest](docs/provenance/CATAN_SOURCE.json). No original OpenCatan artwork or legacy helper implementations were imported in this extraction.

The optional Solo Planner worker also ships the frozen heuristic under `play/bots/policies/baselines/heuristic-1.1.0.js`, retaining its complete MIT notice. Import paths are rewritten during the build; the original experimental planner/trade modules do not add third-party dependencies. See [planner runtime provenance](SOURCE_PROVENANCE.md#opt-in-pwa-planner-runtime).

## CLASP transport SDK

The app vendors the official `@clasp-to/core` 4.3.2 browser bundle, served locally
and included in the verified offline cache. Copyright (c) 2024 LumenCanvas,
MIT license; full notice in [licenses/clasp-MIT.txt](licenses/clasp-MIT.txt).
The bundled MessagePack dependency's ISC notice is retained in
[licenses/msgpack-ISC.txt](licenses/msgpack-ISC.txt). Both notices are prepended
to the distributed JavaScript. Runtime code is otherwise unchanged.

The upstream URL, SHA-256, distributed SHA-256 and SRI are recorded in
[SDK provenance](docs/provenance/CLASP_SDK.json). The transport/framing adapters
are original implementation code.
