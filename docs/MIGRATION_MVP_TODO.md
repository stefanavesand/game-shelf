# Migration and private MVP release todo

## Island Voyage follow-ups

- **ISL-01** Verify sailing controls and a complete Solo and online session on physical iPad.
- **ISL-02** Check turn-order effects with human play and a wider set of bot policies.
- **ISL-03** Verified Island Hard against Normal across both seat counts. See the [held-out comparison](ISLAND_VOYAGE.md#hard-route-planner).

## Account simplification — 2026-11-06

Google sign-in is required by the PWA for all gameplay, including Solo. Home shows sign-in and Help when signed out. Game dialogs use the Google profile name automatically and never ask for a player name. After a successful sign-in, Solo can create/resume games offline even with an expired internet access token. Solo saves are scoped to the account on this device; signing out hides all games, and signing back into the same account restores access. Invitation room/token survive the OAuth round trip. Anonymous signup and guest-play branches are removed from the PWA. The existing backend and its anonymous-token policy remain unchanged for now; this is a product/code simplification, not a new server authorization boundary. Historical anonymous accounts/unowned saves are not migrated. No server data is deleted. Account changes remain fenced against pending moves. Cross-device game discovery, Solo synchronization, other OAuth providers and device handoff verification remain separate work.


Current readiness assessment and consolidated scope discussion: [MVP review](MVP_REVIEW.md). Decisions below record accepted scope; other recommendations await owner decisions; historical checkboxes below have not been silently reclassified.

Owner decision (2026-11-04): MVP-L01–05 in [MVP requirements](MVP_REQUIREMENTS.md) are accepted: trusted friends, anonymous storage-loss limitation, seven-day online access, creator-dependent bot pause/resume and iPad-first certification with responsive phone design. REQ-01 remains open for device/OS and other release decisions. UX priorities and release gates MVP-R01–06 are accepted as recorded below; device/OS and concrete operating values still need specification.

2026-11-02. Scope agreed: **two humans plus one bot, private internet play, iPad PWA**. This list plans work; it does not authorize declaring unreviewed requirements/design complete. An independent public repository, `stefanavesand/game-shelf`, was bootstrapped on 2026-11-02 at the user's request. The owner created the remote and explicitly chose public visibility; the MVP audience remains private. It now includes planning/design artifacts and an isolated original UI prototype; production game migration and hosting cutover remain pending. See ../SOURCE_PROVENANCE.md.

Read [inventory](MIGRATION_INVENTORY.md), [requirements draft](MVP_REQUIREMENTS.md) and [UI design brief](MVP_UI_DESIGN.md). Existing wider PRD/bot stages remain roadmap items. `bd` is unavailable in this environment, so these stable IDs are the local issue ledger; transfer them into the chosen tracker later without losing acceptance criteria.

## Approved MVP release gates — 2026-11-04

The owner accepted these requirements before MVP release. Acceptance of the requirements is not evidence that they have passed. Existing stable backlog IDs and detailed acceptance criteria remain in use.

| Gate | Existing IDs | Required evidence / remaining work |
|---|---|---|
| MVP-R01: rules and bots | RULE-VALIDATION-01, BOT-VALIDATION-01, QA-01 | Validate base rules and supported bot behavior, especially trading and development cards, with independent expected outcomes and reproducible regressions. |
| MVP-R02: durability and updates | UI-01/04, SESSION-2/3/5, SOLO-OFFLINE-01, QA-01/02 | Verify saving, reconnect, offline Solo and safe updates; provide a supported way to abandon old games. Do not silently discard unresolved commands or imply recovery after storage deletion. |
| MVP-R03: physical multiplayer | QA-02, CATAN-FULL-2, REL-01 | The owner and a friend complete a real iPad game with one bot, including interruption/reopening and two physical networks. Record devices, OS and candidate version. |
| MVP-R04: device usability and performance | UX-02, UX-09, QUALITY-1, BOT-14, CATAN-FULL-3 | Check readability, touch controls and basic accessibility in both orientations; measure bot latency, responsiveness, CPU/work and incremental memory on the selected iPad. Exact device and numerical acceptance values still require specification; existing proposed targets are not measured results. |
| MVP-R05: operations | OPS-01/02, BE-01/02 | Assign operating responsibility; specify and verify appropriate quotas, budget, retention/cleanup and rollback. Select concrete values and recovery scope without promising anonymous identity/local-save restoration. |
| MVP-R06: rights and documentation | LEG-01, DOCS-SHARE-01, REL-01/02 | Complete the applicable rights/notice review and prepare accurate shareable setup, architecture, testing, limitations and operating instructions. Preserve required attribution. |

The completed emulated real-relay game is accepted as existing automated evidence: 254 human commands, matching final hashes/revision, reload recovery and zero legacy-rule requests. It does not replace physical iPad, independent rules, accessibility or operations acceptance. See [execution evidence](EMULATED_MULTIPLAYER.md).

Delivery sequence: validate correctness and storage/update failure paths; implement the approved UX; perform device/performance acceptance and finish operations/rights/documentation; assemble the release evidence. Prepare the device playtest after automated blockers are resolved. This is a working sequence, not an additional feature commitment.

## Approved UX scope — 2026-11-04

The owner accepted this split during MVP prioritization. Inclusion is a delivery requirement, not a claim of completion. These decisions supersede earlier proposed priorities for the listed items; other scope and release decisions remain open.

| Delivery | Existing IDs | Required behavior |
|---|---|---|
| MVP | UX-09 | Clearly identify the acting player using name and color, accessible cues and reduced-motion support. |
| MVP | SCORE-01 | Show score breakdown, including Longest Road/Largest Army bonuses and their changes; keep hidden victory points seat-specific. |
| MVP | CARD-HELP-01 | Complete descriptions, timing restrictions and unavailable reasons for all five development-card types. |
| MVP | HELP-01 | Simple offline-accessible rules and instructions for supported actions. |
| MVP | TRADE-ELIGIBILITY-01 | Do not offer an actionable incoming trade to a player lacking the requested resources; revalidate before acceptance without expanding bot access to hidden hands. |
| MVP | TRADE-FEEDBACK-01 | Clear acceptance/decline feedback, with cancellation/invalidation handling and no duplicate notifications after retry/reload. |
| Owner extension 2026-11-05 | TRADE-EDITOR-01 | Keep a sent offer open and support safe editing/replacement. Existing single-recipient trading remains supported. |
| Owner extension 2026-11-05 | CATAN-RELAY-03, All-recipient portion only | All-recipient offers/default recipient selection. This does not defer already-delivered relay integration or release acceptance. |
| After MVP | CATAN-RELAY-03, bank-batch portion only | Multiple bank/port exchanges in one submission. Existing single exchanges remain supported. |

Detailed acceptance criteria remain in the backlog under the same stable IDs. Validation, device, storage/update, operations and release gates still require the separate prioritization decision.

## MVP implementation progress — 2026-11-04

- RULE-VALIDATION-01 / BOT-VALIDATION-01 (targeted follow-up): 38 additional scenarios, now 21 boundary-rule tests plus 26 trade tests. Covers special cards, road branches/loops, awards, all sender/recipient role mixes at both levels, stale/cancel/accept orders, bounded offers and private-input invariance. [Evidence and limits](RULE_VALIDATION.md). Policy/rules unchanged; independent reference review and device gates remain open.

- MVP-R02 / QA-01 (cross-window follow-up): a shared session/activation gate, active-version check, install-time save audit and durable engine fence protect cooperating windows and last-window automatic activation. Pending original relay requests are preserved. The current targeted update suite passed 14/14 tests, including failed engine-download recovery. See [update evidence](PWA_UPDATE_VALIDATION.md). iPad, arbitrary termination/quota and historical-client paths remain open.

- MVP-R02 / QA-01 (update slice): [seven real worker/cache scenarios](PWA_UPDATE_VALIDATION.md) cover interrupted UI/worker-only releases, compatible activation with saved-game recovery, incompatible-engine pinning/abandonment and damaged waiting/active-cache repair. The targeted update/offline/help run passed 14/14 tests; mismatched cache-miss modules are rejected with startup recovery rather than mixed across releases. Worker/template hashes now separate cache versions and activation revalidates resources. iPad and cross-window/termination/quota gates remain open. Reference iPad Pro 13-inch (2025); iPadOS 27 is tentative, not verified.

- UX-09 / SCORE-01 / CARD-HELP-01 / HELP-01 / TRADE-ELIGIBILITY-01 / TRADE-FEEDBACK-01 (initial implementation): acting-player/turn-owner cues, score breakdown, offline help/full card descriptions, ordinary-command auto-decline of unaffordable offers and persisted outcome feedback. See [implementation and limitations](MVP_UX_IMPLEMENTATION.md). Local full browser suite: 57 passed / 5 opt-in live skipped; six pure feedback tests and package/link checks passed. Device/accessibility and owner playtest acceptance remain open; original checkboxes are not release sign-off.

- RULE-VALIDATION-01 / BOT-VALIDATION-01 / QA-01 (partial): [current validation](RULE_VALIDATION.md) adds nine boundary cases and 100 naturally completed current-policy games (44,185 actions) across Easy/Standard and both supported configurations. Integrated in CI. Independent reference review, full edge-case/trade matrix and device gates remain open.
- [x] **SAVE-ABANDON-01 — Abandon a saved game to release its update pin.** Home confirmation works for Solo/Friends; keep pending online operations intact; do not claim server deletion or peer notification. Local persistence failure, online pending rejection and browser confirmation/reload are covered. See [offline/current storage notes](OFFLINE_SOLO.md). This implements one part of MVP-R02, not the entire update-safety gate.

## Owner playtest follow-ups — 2026-11-04

All items below remain unfinished, not claims of implemented or verified behavior. Preserve these IDs. The approved UX scope above determines MVP versus later delivery; other priority labels remain proposals.

- [ ] **P1 / UX-09 — Make the acting player unmistakable.** Show the acting player's name, labeled color and affected board location; consider a brief move highlight/animation for human and bot actions. Distinguish the current turn owner from an off-turn actor (trade/discard). Respect reduced-motion preferences and use labels beyond color alone. Acceptance: both iPad orientations and phone width; unchanged refreshes do not blink, steal focus or replay animations, and each consecutive observed committed move is highlighted once. Trial implemented 2026-11-08: named actor feedback, piece/dice/resource/score effects, 1.5-second foreground bot pacing and reduced-motion text. Reload/revision gaps skip replay. Physical iPad/phone and VoiceOver acceptance remain open; see [implementation](MVP_UX_IMPLEMENTATION.md#tangible-move-feedback-trial--2026-11-08).
- [ ] **P1 / HELP-01 — In-app rules and action guide.** Add an accessible help page explaining the supported base-game rules and how to place/build, roll, trade with players/bank/ports, buy/play development cards, discard/move the robber, save/resume, invite and install/use offline mode. Include timing restrictions, supported variants and common error/waiting states. Acceptance: help is reachable from home and a game, works offline, matches the implemented rules/version and has task-oriented instructions for new players.
- [ ] **P1 / SCORE-01 — Explain scores and awards.** Show a readable score breakdown with settlements, cities, Longest Road (+2), Largest Army (+2) and the owner's private victory-point cards. Make award acquisition/loss visible and distinguish score changes from ordinary moves. Acceptance: ties, award transfer and victory fixtures keep badges, breakdown and totals consistent; opponents' hidden points are not exposed prematurely.
- [ ] **P0 / RULE-VALIDATION-01 — Independently validate the rule engine.** Select and document the supported rules reference, then map it to meaningful fixtures/invariants for setup, production/finite bank, costs/pieces, robber/discards, trades, development cards, longest road/largest army and victory timing. Include negative/boundary cases and deterministic browser/Node replay. Acceptance: an auditable requirements-to-test matrix, reviewed discrepancies/variants and a complete natural human game; seeded policy games alone are not proof of rules correctness.
- [ ] **P0 / BOT-VALIDATION-01 — Validate bot behavior, especially trading.** Add repeatable scenarios for proposing, accepting, declining and cancelling trades; human-to-bot, bot-to-human and bot-to-bot flows; affordable/useful/harmful offers; both levels; off-turn responses and progress after a response. Check bounded proposals, absence of cancellation loops/stalls and fair seat-only observations. Acceptance: record policy/version, decisions and expected rationale; regressions cover the reported trade problems without assuming every trade should be accepted.
- [ ] **P0 / TRADE-ELIGIBILITY-01 — Suppress offers the recipient cannot fulfill.** Do not present an incoming trade requesting cards the recipient lacks. Check quantities before presenting/submitting and revalidate before acceptance, including changes since the offer. Keep eligibility checks separate from the bot's private-information boundary; do not give a bot another player's hidden hand just to choose an offer. Acceptance: human and bot senders, zero/insufficient holdings, concurrent changes and all eligible recipients are covered; no partial transfer, stale acceptance or hidden-hand disclosure in notifications.
- [ ] **P1 / TRADE-FEEDBACK-01 — Explicit trade outcome notifications.** Notify the proposer of acceptance, decline, cancellation or invalidation, naming the responding player and giving the completed exchange when relevant. Separate delivery-pending from a recipient decision; provide an accessible persistent log as well as brief feedback. Acceptance: each decision appears once despite polling/retry/reload; an accepted trade agrees with the actual hand change and delayed notifications cannot describe a newer offer incorrectly.
- [ ] **P1 / CARD-HELP-01 — Complete descriptions for every development card.** Clicking any card opens its name, full supported effect, when/how it can be played, purchase-turn and one-action-card-per-turn restrictions, required follow-up choices and scoring/privacy effects. Explain why a currently unavailable card cannot be played. Cover Knight, Road Building, Year of Plenty, Monopoly and Victory Point. Acceptance: concise readable sheets on iPad/phone and offline, with correct descriptions for every special phase and no bypass of legality checks.
- [ ] **After MVP / TRADE-EDITOR-01 — Keep the trade composer open after sending.** Retain the exact offer and quantities in the dialog, show pending/delivered/waiting/decided status, and allow revising the offer. An edit must explicitly cancel/replace the prior active offer through the shared session rules; never mutate a sent intent or leave two unintended offers active. Acceptance: accept-versus-edit races, declined/cancelled offers, retries, stale revisions and closing/reopening retain clear terms and never double-transfer cards.
- [ ] **P0 / ARCH-VALIDATION-01 — Prove server game rules are unused.** Exercise new game, invite/join, play, bot responses, card/trade actions and resume with legacy game-rule HTTP/RPC routes denied. Solo must also work with all network denied; Friends may use only the intended auth/identity/relay service paths. Inspect production imports/bundle entrypoints and distinguish real adapters from the older synthetic UI session fixtures. Acceptance: automated network assertions plus a documented live smoke test, proving that PWA rules determine transitions; do not infer this merely from the presence of a local engine.
- [ ] **P1 / DOCS-SHARE-01 — Make repository documentation ready to share.** Rewrite README, setup/run/test/deploy instructions, architecture, product status and supported limitations around the current app. Remove obsolete OpenCatan branding, migration narrative, old endpoints and contradictory completion claims from maintained guides; rename/reorganize this backlog and fix links. Archive superseded design/execution records. Keep required third-party copyright/license notices and necessary auditable source attribution in clearly separated notices/provenance/archive files; do not erase attribution as cosmetic cleanup. Acceptance: a new reader can install, run, test and understand local versus online play without project history; maintained links work, claims match verified behavior, and no credentials/private game data are published.

## 0. Establish and agree the release contract

- [x] PLAN-01 — Inventory actual PWA runtime, upstream provenance, type-only coupling, hosting/storage compatibility and existing evidence. Deliverable: MIGRATION_INVENTORY.md and machine-readable module report. No app behavior changed.
- [x] PLAN-02 — Confirm narrow MVP audience/scope with product owner: private iPad PWA, two humans and one bot online. Confirmed 2026-11-02.
- [x] PLAN-03 — Draft acceptance requirements, decision register, UI screen/state brief and this ordered backlog. Drafting does not mean agreement.
- [ ] **P0 / REQ-01 — Complete release requirements v1 (product baseline agreed).** Depends on PLAN-02/03. The user agreed both iPad orientations, base rules/ten VP/fixed board/no timer, first invited guest, anonymous identity/no storage-loss recovery, Easy/Standard, separate experiments and save/reconnect. Include responsive phone design now with full mobile certification later. Remaining: exact device/OS matrix, rule reference, expiry/retention, budget/owner and naming. Record accepted M-01–16 or edits; update PRD first, then affected HLD/ADRs. Owner: product owner with technical input. Done when the reviewable contract has an accepted version and no hidden scope assumptions.
- [ ] **P0 / LEG-01 — Resolve reused-code/asset rights.** Can start alongside requirements. Trace all upstream-derived runtime/type fragments and bot attribution; obtain sufficient license evidence/permission or specify independent replacements and review obligations. Decide distribution license and product naming. Preserve provenance/history. Done when every shipped component has an evidenced right/notice; a new repo alone does not close it. Blocks MVP distribution, not inventory/design work. [2026-11-04 review](RULEBOOK_AND_RIGHTS_REVIEW.md): no copyleft dependency found in the PWA lock graph; CATAN branding/distribution, owner-history authorship/grants and separate managed-backend inventory remain unresolved. No blanket project license assigned.

## 1. Design before production UI implementation

UX-01 first artifacts are available in [design/UI_CONCEPTS.md](design/UI_CONCEPTS.md): annotated low-fi journey and two iPad/phone visual directions. The user selected A — Calm Table on 2026-11-02. Initial concept work is complete; detailed design/prototype review remains pending.

- [x] **P0 / UX-01 — Initial low-fi journey and original visual options.** Depends on the agreed product portion of REQ-01; remaining operational decisions do not block concept work. Complete D-01/02 in MVP_UI_DESIGN.md: screen flows, legal-selection/commit model, board-first tablet layouts with compact-phone adaptations, two visual directions. Product owner selects direction; no production UI rewrite yet.
- [ ] **P0 / UX-02 — Hi-fi design and clickable prototype (first review artifact delivered).** Depends on UX-01. The original responsive prototype and component/state draft are available in [design/CLICKABLE_PROTOTYPE.md](design/CLICKABLE_PROTOTYPE.md); Twelve isolated Playwright tests passed; prototype fixtures are separate from production gameplay evidence. Source is pushed and the owner enabled GitHub Pages. The [public review prototype](https://stefanavesand.github.io/game-shelf/prototype/) is verified with five matching asset hashes; the previous activation blocker is resolved. Complete/refine D-03–05: both iPad orientations and compact phone frames, realistic hands/trades, all turn phases, off-turn actions, pending/outcome-unknown, offline/429/auth/expiry/bot-failure states; accessible component specifications. Done when every required state has a design and navigable prototype path.
- [x] **P0 / UX-03 — Owner prototype approval / implementation gate.** Owner reported the prototype working, approved the layout and authorized real integration on 2026-11-02. Exact device/OS, second-person, accessibility and release playtest evidence remain QA-02, not inferred from that approval. Original broader walkthrough scope: Depends on UX-02. Complete D-06/07 with user and second participant. Resolve blocking usability problems; record accepted design/prototype version and implementation checklist. This is the UI implementation gate. Technical isolation can proceed independently once its scope/rights are understood.

## 2. Extract a small independent codebase

- [x] **MIG-00 — Bootstrap independent repository.** Owner created public `stefanavesand/game-shelf`; bootstrap main contains product/design/migration documents and source provenance. Visibility was explicitly confirmed as public. The remote was verified empty and not a fork before first push. No engine/UI/backend code moved; no app deployment changed. This does not complete MIG-01–05.

- [ ] **P0 / MIG-01 — Select repository and compatibility deployment strategy.** Depends on REQ-01; informed by LEG-01. Choose repository name/history strategy and ownership, engine/UI/server package boundaries, hosting adapter, secret handling and rollback. Keep the installed origin/path initially. Do not assume moving a GitHub Pages repo or redirect transfers service workers, local data or identities. Done when old installs and room links have an explicit supported route through cutover.
- [ ] **P0 / MIG-02 — Remove legacy type coupling.** Depends on MIG-01. Define engine-owned snapshot/player-view/command types; replace imports of Redux slice state and broad type barrels. Preserve wire shapes, coordinates and rule behavior. Done when domain/session/bot packages typecheck without React/Redux/PartyKit/network/UI modules and privacy tests still pass.
- [ ] **P0 / MIG-03 — Create independent repository and minimal build.** Depends on MIG-01/02 and rights decision for copied material. Move the inventoried engine/PWA/test/tooling surface with history/attribution; pin only needed dependencies. Exclude legacy UI/engines/assets and unrelated copied tools. Done when clean checkout builds and scoped lint/typecheck/tests pass without legacy packages. Publish no UI behavior change in this step.
- [ ] **P0 / MIG-04 — Separate neutral auth, storage and transport adapters.** Depends on MIG-02/03. Stop Catan importing auth through the tic-tac-toe transport; expose capability/limit contract; retain saved identity and exact pending UUID/payload on unknown outcome. Preserve existing local stores or provide tested compatibility adapters. Keep providers outside rules. Done when fake transport/storage failure tests and old-save fixtures pass.
- [ ] **P0 / MIG-05 — Prove migration parity and installation continuity.** Depends on MIG-03/04. Compare deterministic command traces/projections, seeded outcomes and geometry fixes before/after; check bot notice in bundles. Reopen old saves, resolve a pre-cutover pending move and upgrade an installed old client. Reconcile engine versions/hashes explicitly. Done when no data/identity/room access is lost and rollback has been exercised on test devices.

## 3. Make the managed authority reproducible and supportable

- [ ] **P0 / BE-01 — Bring complete backend source/tests/schema into the new build.** Depends on MIG-01/02; can proceed before UI design is finished. Recover initial tables/indexes/constraints/grants/policies, followed by existing migrations; include server-only integration and a generated shared-runtime artifact. Replace manual source transcription with automated parity/version checks. Done when a fresh test environment and ordinary deploy reproduce the managed service without copying live data/secrets.
- [ ] **P0 / BE-02 — Close atomicity/recovery/privacy verification.** Depends on BE-01. Repeat combined backend suite in a dedicated test environment; cover create/join/command races, principal/payload binding, stable rejection receipts, lost winning acknowledgment and unauthorized database access. Inject interrupted commit/response where possible. Done when mapped checks pass together without bypassing configured quotas; historical 7/8 quota-blocked rerun remains recorded.
- [ ] **P0 / OPS-01 — Bound abuse, cost and retention.** Depends on REQ-01/BE-01. Make quota enforcement atomic; choose aggregate anonymous-abuse protections and realistic pilot limits. Record expected requests/full game and bot CPU/work; configure budget alert, inactive-game expiry/deletion/receipt retention and sanitized diagnostics. Done when bounded test load, 429/retry behavior and chosen budget/retention policy are verified; no unannounced load test on the live pilot.
- [ ] **P0 / OPS-02 — Backup/restore, rollback and incident ownership.** Depends on BE-01/OPS-01. Document operator, monitored failures, provider charges, backup retention, restore objectives and frontend/backend rollback compatibility. Restore into a test environment. Done when owner can follow the runbook and recover a known test game with secrets protected.

## 4. Implement the agreed experience in vertical slices

First real-client slice is implemented in play/ against the existing managed authority; see [ONLINE_INTEGRATION.md](ONLINE_INTEGRATION.md). Original UI/core/storage/transport code is separated and the old identity/outbox bridge is tested. Rule-source extraction, complete PWA/cutover, operational gates and physical acceptance remain open; the pilot server is unchanged.

- [ ] **P0 / UI-01 — Entry, invitation, lobby and resume.** Depends on UX-03/MIG-03/04. Implement approved navigation and admission/identity policy; preserve experiments/saves according to REQ-01. Done when two devices reach the correct seats, reconnect or receive a meaningful permanent error; duplicate create/join cannot reset the game.
- [ ] **P0 / UI-02 — Board workspace, setup and ordinary turns.** Depends on UI-01 and shared engine parity. Implement approved portrait/landscape board, player strip, own hand, legal preview/commit, costs, build/roll/end-turn flow and accessible touch states. Done when tasks can be completed without developer guidance and rules remain independent of drawing code.
- [ ] **P0 / UI-03 — Trade and special phases.** Depends on UI-02. Implement incoming/outgoing offers, off-turn discards, robber/victim, every supported development card, bank/ports and victory. Done when happy/stale/invalid/cancel paths match engine outcomes and only authorized private data is visible.
- [ ] **P0 / UI-04 — Recovery and bot status.** Depends on UI-01–03/BE-02. Show selected versus committed actions, pending outcome, rate cooldown, offline/sync, identity/storage/version/expiry errors and explicit bot fault. Keep controls readable while command submission is blocked; bound retries. Done when injected failures recover or stop with an actionable explanation and no duplicate move.

## 5. Release candidate and controlled cutover

- [ ] **P0 / QA-01 — Automated release gates from clean checkout.** Depends on migration/backend/UI slices. Link tests to M-01–16. Require clean scoped lint/typecheck/build, rule and privacy invariants, 100 seeded bot games with triaged caps/failures, deterministic browser/storage/update tests and one natural full two-identity/managed-bot internet game on the candidate. Keep privileged fixture tests distinct from natural play; migrate relevant legacy tests, not their unrelated debt.
- [ ] **P0 / QA-02 — Real iPad acceptance.** Depends on QA-01/UX-03. Record devices/OS, both orientations and two physical networks. User plus friend finish a complete game with bot; test full close/reopen, Wi-Fi loss, update with unresolved action and accessible controls. Capture issues; no open blocking correctness, privacy, data-loss or game-stall defects. This is separate from automatically driving human seats in browsers.
- [ ] **P0 / REL-01 — Review the release package.** Depends on LEG-01, requirements/design agreement, QA-01/02 and OPS-01/02. Assemble versioned requirements/design links, test evidence, rights/notices, known limitations, support/expiry/identity guidance and rollback instructions. Confirm private audience and remaining limitations are accepted. Do not call the prototype an MVP simply because deployment succeeds.
- [ ] **P0 / REL-02 — Deploy private MVP with continuity checks.** Depends on REL-01. Push versioned source, deploy compatible backend/frontend, verify every published cache asset and old installed-client upgrade. Open/resume from both original and invited links, monitor the pilot and verify cost/error signals. Keep previous compatible release available.
- [ ] **P1 / REL-03 — Retire the fork's development role.** Depends on stable cutover and tested rollback. Link the new source and preserve audit/history/notices. Archive legacy development only after the chosen deployment/old-install strategy no longer requires writes there. Do not delete historical assets/saves or abandon old installed URLs as cleanup.

## Critical path and deferred work

Requirements agreement → UI concept → hi-fi/prototype → design agreement → UI slices → candidate/device acceptance → release review → deployment. Rights resolution, type isolation and reproducible backend work can proceed alongside design within agreed scope; release requires all P0 gates. Estimates follow agreement/design, not a speculative date before those deliverables exist.

Full offline Catan, LAN/Bluetooth/native, additional internet seat configurations/solo bots, accounts/friends, expansions, random maps, public matchmaking, advanced AI and a public launch are later backlog. Preserve their architectural seams; do not implement them to finish this MVP.

- [ ] **P1 / MOBILE-01 — Certify later phone release.** After the iPad MVP, verify actual iPhone/iOS and Android browser/PWA install, safe areas, virtual keyboard, orientation, board pan/zoom, performance and suspend/reconnect. Phone designs are required during UX-01/02 now; device certification remains a separate later gate.

## Optional solo internet addition (owner request, 2026-11-02)

- [x] SOLO-01 — M-17: expose Solo with Easy/Standard, atomically create one-human/two-bot rooms, schedule both bot seats fairly, reject guests, preserve friend/legacy receipt compatibility, verify full managed game and resume. Track execution and delivery in [solo integration](SOLO_INTEGRATION.md). Full live solo game passed (111 human commands, 6.5 minutes), with Easy start and legacy friend flow checked. Public delivery is tracked in the integration report. Physical iPad acceptance remains separate from automated execution.

- [x] UI-05 — Stop unchanged background refreshes from rebuilding the Calm Table UI. Preserve preview/focus/history and SVG nodes; serialize a command with an in-flight read without changing its original revision; retain real updates and failure blocking. Verified by 12 core tests, 26 browser suite passes plus two new focused race/render passes. See [integration evidence](ONLINE_INTEGRATION.md). Physical iPad confirmation remains QA-02.

- [x] UI-06 — Owner revision 2026-11-03: plain game terminology; new/resume home with principal-bound browser history; one configuration form; root opens real app; direct board selection without numbered shortcut controls; token centering and entry-example removal. 15 core / 33 browser tests passed, with iPad/phone screenshots reviewed. See [current execution evidence](ONLINE_INTEGRATION.md). Physical iPad verification remains QA-02.

- [x] UI-07 — M-20: redesign resource trading with explicit own holdings/retained/projected counts, card selection and steppers, recipient buttons, separate authoritative bank/port choices, review/confirmation, revision-bound drafts and responsive fixed close/summary controls. 19 core / 42 browser tests passed; final eight trade regressions passed after scroll/layout adjustments. See [integration evidence](ONLINE_INTEGRATION.md). Physical iPad acceptance remains QA-02.

- [ ] CI-01 — Owner priority 2026-11-03: tests and deployment before the table-based trading changes. Implement PR/main Actions checks against an allowlisted packaged site, gate Pages publication on tests and verify public hashes; activate Pages Actions source and record the first successful gated release. Frontend only; managed backend and physical iPad gates remain separate. See [CI deployment](CI_DEPLOYMENT.md).

## Trusted-friend replicated mode (owner direction, 2026-11-03)

- [ ] API-01 — Review and implement the game-independent identity/relay contract and RELAY-01–09/14 tests in an isolated environment. See [API spec](SESSION_API_SPEC.md) and [Lovable brief](LOVABLE_RELAY_BRIEF.md). Existing games and endpoints remain unchanged. This is a proposed spec, not a deployed backend.
- [ ] API-02 — Extract one pinned deterministic PWA engine/session module with explicit effects and local persistence; validate replay, bot projection and halt-on-divergence (RELAY-10–13). No server game rules or automatic recovery. Resolve provenance before copying runtime.
- [ ] API-03 — Reconcile new-mode PRD/HLD/privacy/operations acceptance, then integrate new Catan games behind a versioned opt-in. Trusted members can inspect full state; fixed relay access expiry must be disclosed. Preserve old identities, saves, endpoints and unresolved intents.

- [ ] AUTH-01 — Google sign-in/out and account-only PWA gameplay are implemented; profile names replace entry-form names, and Solo remains available offline after sign-in. Remaining: physical iPad OAuth handoff acceptance, Microsoft (if selected), cross-device game discovery and a later decision on backend anonymous-token acceptance. Anonymous account/game migration and account merging are outside the approved scope.

- [x] PWA-RELAY-01 — Original relay transport, neutral identity adapter, transactional IndexedDB checkpoint/outbox, deterministic fixture replica and separate developer UI. 20 new core and four mocked-HTTP browser tests passed; Catan engine/live relay/iPad work remain API-02/03. See [PWA relay foundation](PWA_RELAY.md).

- [x] PWA-RELAY-02 — Live counter integration against the activated relay: two browser identities, invitation, deterministic move, peer verification and reload passed using the executor's TLS-verifying proxy. Physical iPad/direct browser networking and Catan engine/UI remain open. See [live evidence](PWA_RELAY.md#live-verification-after-backend-activation).

- [x] CATAN-RELAY-01 — Extract the scoped owner-project rules/session/bot modules, replace upstream helpers, pin deterministic entropy and verify Node/browser replay plus three-seat simulation. 100 seeded games finished; see [Catan engine evidence](CATAN_ENGINE.md). Broad rights/distribution and main UI gates remain open.
- [x] CATAN-RELAY-02 — Separate direct-board developer harness for two PWAs and a coordinator bot, with revision-bound confirmations and saved state. Mocked HTTP browser setup/reload passed; physical device/full human game acceptance remains separate.
- [ ] CATAN-RELAY-03 — Integrate the engine into the approved main Catan workspace; complete trading/All/bank batches and special-phase UX, then real two-human/one-bot iPad acceptance and PWA install/update work. No server game rules required.

- [x] UI-08 — Budget-prioritized resource-row composer in the normal game: compact recipient dropdown, own counts and Give/Request columns; same Bank/ports layout and reviewed exact exchanges. Seven targeted browser checks passed. All-recipient offers were subsequently added to the PWA engine; see [current trading contract](TRADING.md). Atomic bank batches remain separate.

- [x] SOLO-OFFLINE-01 — Local two-bot Solo in the ordinary UI, transactional saves, cache-verified app shell and explicit safe updates; see [offline/online delivery](OFFLINE_SOLO.md). Real iPad acceptance remains manual.
- [x] ONLINE-RELAY-01 — Ordinary Friends UI uses the PWA engine and authenticated relay, without the old game-rules endpoint. Retains private projections and stopped-on-divergence behavior for trusted friends.
- [x] BUG-TRADE-CARDS-01 — Bot proposals/useful acceptance and recipient-first trade scheduling; explicit actual-card purchase confirmation and offline card controls. Targeted regressions added.

## Trading extension — 2026-11-05

TRADE-EDITOR-01 and CATAN-RELAY-03 (All only): [rules 2.1.0 and UI contract](TRADING.md). Adds one multi-recipient offer, first-acceptance-only settlement, per-seat replies, retained dialog/edit/replacement, active-player counteroffers and all owned maritime rates. Backend unchanged. Validation/publication evidence is recorded with delivery; physical iPad/friend acceptance remains open. This supersedes the earlier deferral for these two features, not bank batches or release gates.

- 2026-11-05 owner refinement: direct Send offer, terminal Close, stacked counteroffers and recipient/bank dismissal are specified in [TRADING.md](TRADING.md). Explicit non-breaking-by-default release policy is documented in [RELEASES.md](RELEASES.md); this does not migrate unsupported older schemas.

## Google account slice — 2026-11-06

AUTH-01 now has an owner-approved narrower first slice: required Google sign-in/out in the PWA with no anonymous-account migration, following the owner's permission to discard old data. Provider configuration is enabled; the PWA implements PKCE and guarded account changes. See [configuration, tests and remaining device acceptance](GOOGLE_SIGN_IN.md). Microsoft sign-in, account merging, cross-device game discovery and physical iPad OAuth acceptance remain separate follow-ups; do not mark the entire historical AUTH-01 item complete on the strength of simulated callback tests.

## Responsive UI delivery — 2026-11-07

UX-02/UX-09: fixed phone/iPad game viewport, left overlay navigation, compact hand/actions and paged dialogs implemented in the shared presentation layer. See [architecture and verification](RESPONSIVE_UI.md). Physical Safari/keyboard/touch acceptance remains QA-02; do not infer it from emulated viewport checks.

UX-02/UX-09 extension (2026-11-08): owner approved the illustrated PNG, including graphics. Square-board and phase-stable shell, local illustrated assets and 1.2-second dice feedback replace the initial flat-board layout. Physical Safari acceptance and owner visual review remain open; see [responsive implementation](RESPONSIVE_UI.md).

UX-09 motion tuning (2026-11-09): owner-provided lab profile adopted, with shared action-aware presentation intervals to prevent a 300 ms minimum from cutting longer effects short. Physical game acceptance remains open; see [profile and timing semantics](RESPONSIVE_UI.md#approved-motion-profile--2026-11-09).

UX-02/UX-09 and score-detail UX extension (2026-11-09): horizontal player chips open selected-player scores; chronological activity includes its current action; fixed six-tile hand includes development Cards and main buttons. Completed games retain detailed final scores. Bounded private-view display history and reader-position tests added; physical iPhone/iPad review remains open. See [unified flow](RESPONSIVE_UI.md#chronological-game-flow--owner-approval-2026-11-09).

UX-02/UX-09 phone refinement (2026-11-10): approved one-row navigation, static full-width island with tighter sea framing, and harbor tokens connected to authoritative edge midpoints. Physical installed-iPhone touch/harbor legibility review remains open.

## Ranked bot improvement program — specification 2026-11-11

The owner requested prioritized improvements with adjustable parameters, simulation-based optimization and calibrated difficulty. See [detailed spec](BOT_IMPROVEMENT_SPEC.md). All items remain open; writing the spec does not complete implementation or strengthen the current policy. These refine BOT-03/06/07/09/10/13/14/18 and BOT-VALIDATION-01.

- [ ] **BOT-AI-00:** Freeze current baseline; profile registry/schema, hashes and experiment runner/report contract.
- [ ] **BOT-AI-01:** Production-aware concrete build plans and successor valuation.
- [ ] **BOT-AI-02:** Goal/alternative-aware trades, bounded proposals and recipient selection.
- [ ] **BOT-AI-03:** Better resource cards, Monopoly, Year of Plenty and discard candidates.
- [ ] **BOT-AI-04:** Legal-graph expansion and marginal road value.
- [ ] **BOT-AI-05:** Paired opening evaluation and production correlation.
- [ ] **BOT-AI-06:** Public win-race, awards, robber and card opportunity cost.
- [ ] **BOT-AI-07:** Bounded same-turn beam search and worker integration.
- [ ] **BOT-AI-08:** Reproducible tuning, held-out tournaments and promotion of measured Easy/Standard/Hard profiles.
- [ ] **BOT-AI-09:** Optional later information-set MCTS; not required for the first stronger release.

BOT-AI-00 first delivery (2026-11-11, partial): frozen baseline, validated legacy-heuristic parameter profiles, headless parallel rotated experiments, replay, interrupted resume and descriptive reports implemented. See [experiment guide](BOT_EXPERIMENTS.md). Richer scenarios/statistics, automatic optimization and difficulty promotion remain open; no stronger gameplay policy has been released.

BOT-AI-01 first experimental candidate (2026-11-12, partial): bounded concrete economic plans, production/port/bank acquisition estimates, deterministic authoritative successor evaluation, resource readiness and waiting are parameterized in offline tooling. The 42-game training screen completed but produced mixed strength results; no promotion to the app. See [planner evidence and limits](BOT_PLANNER.md).

BOT-AI-02 first experimental candidate (2026-11-12, partial): goal/bank-aware acceptance, bounded recipient-aware proposals and rejection cooldowns are parameterized in offline tooling. All 126 screening/control games completed; strength is inconclusive and decision cost needs optimization before app integration. See [trading evidence and limits](BOT_TRADING.md).

BOT-AI-02 optimization: 42 full-game trace/state parity checks and a 64-observation interleaved benchmark verify unchanged decisions with about 17% less sampled total decision time. Device/worker/memory gates and strength calibration remain open; see the trading guide.

BOT-AI-02 device tooling: separate worker-based baseline/candidate benchmark with synthetic observations, timing/parity/download and cancel/error handling. Physical Safari measurements and incremental memory profiling remain open. See [device procedure](BOT_DEVICE_BENCHMARK.md).

BOT-AI-02/BOT-AI-08 evidence: 224 new complete games across 3/4-seat Standard/mixed strata, paired seed-block intervals and eight heavier legal replay probes. Four-seat results are promising; three-seat regression blocks promotion. Physical iPad report covers only the earlier eight fixtures; heavy-device/memory/board-diversity gates remain open. See [broader screening](BOT_BROAD_SCREEN.md).

BOT-AI-02 follow-up: full 224-game trade audit and 168-game paired training ablation verify that equal-only proposals convert more often; three-seat Standard wins improved in this small sample. Defaults remain unchanged pending independent validation. See [trade diagnosis](BOT_TRADE_DIAGNOSIS.md).

BOT-AI-02/BOT-AI-08 fresh validation: 336/336 complete games on twelve new seed blocks; conversion improved, but the three-seat/mixed point regression fails the recorded uniform-upgrade condition. No gameplay promotion. Next research is recipient benefit/public threat, with heavy-device/memory/board/final-test gates still open. See [validation decision](BOT_TRADE_VALIDATION.md).

BOT-AI-03 first experimental candidate: bounded engine-validated goal-preserving discards, complete Year of Plenty hand valuation, visible-bank aggregate Monopoly and resource-card retain/play decisions. Trading is parked; gameplay promotion, broader card/award strategy, device/memory/strength calibration remain open. See [resource policy](BOT_RESOURCE_POLICY.md).

BOT-AI-03 initial evidence: 50 passing bot tests, 56 complete matched screening games from a committed policy version, exact replay/resume and full resource-outcome audits. Empty Monopoly plays are avoided in the observed candidate matches; stronger overall play is not demonstrated. Candidate stays outside gameplay pending timing/strength/device work.

BOT-AI-03 component isolation: four immutable profiles (none/discard/cards/both) and explicit phase-gate contract tests isolate existing effects without retuning. No gameplay promotion; card selection versus timing remains a bundled component until a later focused comparison. See [component plan](BOT_RESOURCE_COMPONENTS.md).

BOT-AI-03 component evidence: 112 completed executions, 56 exact replicated controls and complete resource audits; discard-only has mixed seat-count point results, card-enabled variants avoid empty Monopoly, and one natural same-state probe preserves a city hand. No promotion. Next diagnosis separates resource-card valuation from per-card retain/play timing.

BOT-AI-01/03/04 shared-goal slice: legal bounded multi-road site plans, concrete city/development targets, current-state revaluation with hysteresis and scoped private policy memory now connect construction, discard, bank and resource cards. Player-trade integration, richer goal value, production persistence/worker/device gates remain open. See [shared goals](BOT_SHARED_PLAN.md).

Shared-goal evidence: 65 passing bot tests; 28 complete committed-source games, all 14 candidate action/state/plan traces replayed, identical starting placements, 136 goal-aligned construction/purchase actions plus four final winning overrides. Positive counts on only two training seeds are not strength evidence. No gameplay promotion; player-trade/worker/storage/device integration remains open.

Shared-goal fresh validation (BOT-AI-01/03/04): 168 complete games on six new seed blocks, fixed profiles, Standard/mixed opponents and seat rotation. Three-seat Standard wins regressed (4/18 vs 7/18); other strata were tied or slightly positive with wide intervals. No gameplay promotion. Next isolate city/development goal value and resource accumulation before retuning; do not reuse this cohort as fresh validation. Player trading remains parked. See [fresh shared-goal results](BOT_SHARED_PLAN.md#frozen-profile-fresh-seed-validation).

BOT-AI-01/03/04 follow-up: a separate construction-linked trade overlay now connects offers, acceptance and replacement counters to the remembered site/city goal, with next-build resource protection and configurable soft hand-risk/bank valuation. Development-card and robber tuning are deferred per owner scope. Experimental only; see [design and verification](BOT_BUILD_TRADES.md).

Construction-linked trade screen: all 42 known-seed games completed and reproduced command/plan/final-state hashes. Risk-on end-turn hands exceeded seven in 5/143 three-seat and 13/173 four-seat observations, versus risk-off 10/146 and 21/170. Win/loss effects remain inconclusive and counters increase negotiation activity. Ten focused tests, all 75 bot tests, build and seven package tests pass. No gameplay promotion; fresh/mixed-opponent and device checks remain open.

Construction-linked trade fresh validation: all 168 games ended normally; 84 candidate full policy/memory replays and 168 authoritative final-state replays matched. Hand exposure decreased in every stratum and outgoing conversion increased, but primary three-seat Standard wins regressed (4/18 vs 6/18); no promotion. Counter conversion was 50/379 versus ordinary offers 409/1353 in different reached positions. Next isolate counters on/off using training cases before tuning negotiation/recipient benefit. Six validation seeds are consumed. Development-card and robber tuning remains deferred. See [full validation](BOT_BUILD_TRADES.md#fresh-validation-outcomes).

Construction-linked counter isolation: experimental version 0.2 adds a single counter on/off gate while retaining immutable 0.1 behavior when enabled. Four contract/parity tests and a fixed 112-game known-seed Standard/mixed training comparison isolate negotiation activity before retuning. Player-trade valuation, build/risk weights, development cards and robber behavior are held fixed.

Counter isolation results: all 112 known-seed training games ended and reproduced policy/memory/authoritative state hashes; all 56 paired placements matched and off emitted no counters. Off reduced offers/counters from 1190 to 920 but three-seat mixed wins fell 9/12 to 3/12; Standard points improved modestly and four-seat mixed tied. Keep the experimental on default; next investigate selective counter value/recipient benefit rather than blanket removal. No promotion. Four added contracts bring bot tests to 79; build/package/source checks pass. See [ablation](BOT_BUILD_TRADES.md#counteroffer-ablation-results).

Opt-in Solo playtest: release 0.10.0 offers Planner (experimental) for new three/four-seat Solo games, using the fixed counter-on profile in a dedicated worker. Account-local private per-bot memory commits with each validated move; Standard/Easy and existing games remain unchanged. Runtime dependencies are explicitly generated/cached and tested for source parity. Online integration, physical-device performance/memory and general promotion remain open; see [runtime](BOT_BUILD_TRADES.md#opt-in-solo-playtest-in-pwa-0100).

Shipped Planner benchmark: exact 0.10.0 counter-on profile versus old production Standard on 336 fresh paired games, plus fourteen all-Planner self-play games; all ended normally. Positive point win differences in all strata remain uncertain. Planner trades/builds more coherently but retains more cards than old card-spending Standard. A reproducible ten-position benchmark verifies the actual runtime worker/source parity on the execution host; physical iPad latency/memory remains unmeasured. No policy/app change. See [benchmark](BOT_SHIPPED_BENCHMARK.md).

BOT-AI-06 / BOT-AI-01/03/04: owner opened robber and development cards after playtesting Planner. [Ranked spec](BOT_ROBBER_CARDS_SPEC.md) records current robber scoring that treats cities as settlements, victim selection based on hand size, fixed Knight fallback and low fixed purchase value; first slice is separate robber/Knight evaluation with buy/build/trade weights held fixed. Later slices address purchase expected value and owned-card competition. Prepared legality/privacy/award/timing scenarios, component gates and fresh simulation/device evidence are required. Existing PWA policy/memory pins remain unchanged.

BOT-AI-06 first slice: separate robber-knight-0.1.0 implementation adds public production/threat placement, city weighting, goal-resource protection and optional Knight retention/army valuation. Two flags isolate placement and timing, with exact all-zero delegation to shipped 0.2. Thirteen focused contract/scenario tests cover legality, privacy, phases, award ties/wins and replay. Purchase/build/trade weights remain fixed; full card arbiter and app integration are open. See [experiment](BOT_ROBBER_KNIGHT.md).

Robber/Knight screen: all 56 games ended and replayed every action/plan/state hash; all fourteen off cases match shipped 0.2 exactly. New robber valuation lost one extra game per tiny training stratum (5/6 vs 6/6; 4/8 vs 5/8), so no promotion. Public-threat selection changed as intended, with no own-production-harm moves in any cell. No focal development purchases/Knights occurred; timing has prepared-test evidence only. Next purchase-value work is needed for natural card coverage, retaining component gates. Full card arbiter, fresh/mixed validation and runtime integration remain open. [Results](BOT_ROBBER_KNIGHT.md#initial-committed-source-screen-results).

BOT-AI-01/06 development-investment-0.1.0: separate gated observation-only purchase valuation connects expected card benefit to existing construction/trade/bank goals, with initial-mixture/exhaustion limits, action-card queue/delay and unchanged winning-build override. App integration and strength/device validation remain open. See [design and evidence](BOT_DEVELOPMENT_INVESTMENT.md).

Development investment initial screen (BOT-AI-01/06): 101 passing bot tests; 28 complete training games with exact full decision/plan/state replay and 14 frozen gate-off parity cases. Enabled purchases produced 21 cards/16 Knight plays/three army acquisitions, but wins were mixed (3/6 vs 2/6 three-seat; 3/8 vs 5/8 four-seat). No app promotion or parameter tuning. Opportunity-cost diagnosis, common owned-card comparison, fresh cohorts and worker/device evidence remain open.

BOT-AI-06 owner-authorized 0.11.0 Solo Planner playtest: pin the purchase-on/robber/Knight profile for new experimental games, retain the old 0.2 worker/profile for existing saves. Mixed training strength remains unresolved. UX-02/TRADE-FEEDBACK-01 refinements: scheduled random 2–5 s bot response pacing, automatic sole eligible robber victim, quiet select focus and removal of duplicate sidebar score entry. Player-tile scoring remains. See [runtime integration](BOT_DEVELOPMENT_INVESTMENT.md#owner-authorized-pwa-playtest-0110).

SESSION-2/3 / RULE-VALIDATION-01 recorded dice, 0.12.0: new app games use host-generated WebCrypto dice effects, persisted guest request/host resolution, strict replay/hash validation and existing animation pacing. Old games/simulations retain seeded mode; deck setup/theft remain seeded. No server change. See [protocol and verification](RANDOM_DICE.md). Physical host interruption and two-device acceptance remain open.

RULE-VALIDATION-01 / BOT-AI-01/04 / UX-02 scenario selection, 0.13.0: new Classic/Random Island catalog and strict versioned board recipes, independent host RNG adapter, persisted online creation/lobby/begin and offline Solo restoration. Red tokens never share an edge; port types shuffle on existing coast slots. Original preview/description and saved/lobby labels. Seven focused tests include 1,000 seeds and four completed bot self-play games; map-balance, bot-strength and physical two-device acceptance remain open. See [scenarios](SCENARIOS.md).

UX-02 / SESSION-3 UI refinements, 0.13.2: separate delayed resource/card counters from committed state, settle after animation, cancel on reconnect/hidden/reduced motion, and pace bots while displayed holdings settle without blocking human previews. Persist device-local last-played metadata and show compact newest-first saved-game rows with existing abandon confirmation. Focus-frame changes from 0.13.1 retained. Targeted timer/poll/reconnect/order/save tests and browser regressions added; physical-device animation acceptance remains separate. See [responsive UI](RESPONSIVE_UI.md#counter-presentation-and-compact-recent-games--0132).

UX-02 / SESSION-3, 0.13.3: remove unrelated View trade action, immediate signed VP feedback and a foreground reset that cannot stop permanently after background wall time exceeds a minute. Card/VP isolation test and suspended-bot browser regression added. Physical iOS switch/lock acceptance remains open; see [responsive UI](RESPONSIVE_UI.md#foreground-recovery-and-score-feedback--0133).

BOT-AI-01/04 strategic-planner-0.1.0, 0.14.0: parameter-gated bounded two-build comparison, public site competition, production/port/excess-hand economics and score-based stage urgency share the build/trade objective. New experimental Solo games use the new pinned profile; previous purchase/build-trade games retain their own workers/profiles. Native/package/worker parity, all-off full-game controls and initial rotated screen recorded. Fresh validation and physical-device strength/performance acceptance remain distinct; see [Strategic Planner](BOT_STRATEGIC_PLANNER.md).

BOT-AI-01/04 / RULE-VALIDATION-01, 0.15.0: common strategic Easy/Standard/Hard in Solo and online, exact approved Standard profile, retired old runtime profiles, and persisted Friendly robber default/Normal option. Rule/private-VP/Knight tests, local profile/rule restoration, mixed-level complete games and packaged asset checks added. Physical-device timing and broader difficulty calibration remain open. See [levels and robber](BOT_LEVELS_AND_ROBBER.md).

UX-02 / SESSION-3, 0.15.1: explicit owned-port/rate presentation including unaffordable resources; two-port engine and real-composer regressions. Immediate incompatible-game confirmation at startup/update blocking, metadata-only cross-account audit and lifecycle-fenced targeted cleanup with online outbox quarantine. Compatible games and identities retained; no server deletion. Exact reported port case and physical-device acceptance remain open. See [ports and recovery](PORTS_AND_INCOMPATIBLE_GAMES.md).


## 2026-11-20 — result statistics and setup-road planning

STATS-01: result statistics include recorded dice totals versus theoretical frequencies, coverage labeling, per-account completed-game totals, wins/losses and score averages stored on this device. Duplicate/reloaded views do not double count; retention gaps remain explicit. Account sync, a complete retroactive record of old games and resource-economy statistics remain follow-ups.

BOT-AI-03: setup roads now search actual public topology toward distance-rule-valid future settlements, bounded by existing route/node parameters. Opponent buildings and roads block traversal. A regression distinguishes an engine-legal enclosed road from a useful expansion route. The screenshots alone do not prove the route was already blocked when its first road was placed; later settlements can close it. See [details](RESULT_STATISTICS.md).

UX-09 / TRADE-FEEDBACK-01 / QUALITY-1 (2026-11-20): sound cues, monotonic 1.5-second dice, online channel/game-ID fixes, private recipient theft observations and fewer relay metadata reads implemented. Server-side latency work and physical online sound/performance acceptance remain open. See [live feedback and backend proposal](ONLINE_FEEDBACK.md).

UX-09 — 2026-11-21: adopt owner-exported Sites feedback profiles in 0.15.6, including soft cards, felt placements/dice, pluck turn cue and 1100 ms / 510° dice. The dice-only reduced-motion override is explicit. See [selected feedback](SELECTED_FEEDBACK.md).

TRADE-UI / QUALITY-1 — 2026-11-21: multi-card atomic bank/port quantities and an opt-in Solo via backend connection-test mode are implemented for 0.15.7. Existing Solo remains offline. Request timing is readable/resettable from the test-mode sidebar. See [behavior and verification](BANK_QUANTITIES_AND_RELAY_SOLO.md).

QUALITY-1 — 2026-11-21: use validated stored-append metadata to replay the acknowledged message without reading it back. An uncontended command retains pre-sync/verification while reducing HTTP round trips from five to three. See [proof, recovery and measurement scope](RELAY_APPEND_OPTIMIZATION.md). Backend per-request work remains separate.

## Transport and identity adapters

- **NET-01** Implemented independent application composition, neutral identity profiles, client-owned ordered journal and peer request/reply adapter. See [contract, limits and verification](TRANSPORT_AND_IDENTITY.md). Existing Google/HTTPS adapters remain defaults.
- **NET-02** Implement and verify authenticated CLASP link and host discovery before enabling it in the app.
- **NET-03** Implement native local/Bluetooth link, including framing and device lifecycle tests.
- **ID-01** Implemented opt-in key identity enrollment, encrypted backup/restore and signed one-time contact responses; see [identity contract and limitations](KEY_IDENTITY.md). Device linking, per-device revocation, identity UI and authenticated transport wiring remain. Retire Google and managed backend after replacement paths pass end-to-end checks.
- **NET-04** Design journal transfer/host recovery before enabling automatic host handoff.
