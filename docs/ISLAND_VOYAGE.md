# Island Voyage

Island Voyage is an original archipelago scenario for three or four players in
offline Solo or the online lobby. Start on the main island and reach 12 points
on your turn. Your first overseas settlement earns 2 bonus points. The board,
ship shapes, preview, and game text are original. General shipping mechanics
were checked against the [CATAN Seafarers rules and scenarios](https://www.catan.com/understand-catan/game-rules)
and [FAQ](https://www.catan.com/faq/seafarers). The scenario uses a custom
map, scoring target and overseas bonus.

## Rules and persistence

- Ships cost one lumber and one wool. A coastal setup settlement can start with
  a ship. A later ship attaches to one of your buildings or ships. An opponent’s
  building blocks extension through that intersection.
- Once per turn you may move an open-end ship built on a previous turn to a
  legal edge. The pirate blocks placement and movement along its hex edges.
  Moving the pirate after a seven or Knight allows theft from another player
  with a bordering ship. The Friendly robber setting applies the same
  two-visible-point protection to pirate placements.
- The Longest Route counts roads and ships. Changing between the two requires
  your building at the intersection. Road Building can place either piece type.
- The versioned scenario recipe is persisted with the host's create intent,
  validated in both clients and applied by the shared deterministic engine. A
  ship is a typed route in the existing board array. Solo and relay saves retain
  their own current turn and route state. Classic and Random Island retain
  their previous recipe formats and move hashes. An older installation needs
  the new release to open an Island Voyage lobby.

## In-game guide and zoom

Help & rules opens to Island Voyage during an island game. The Rules selector
switches between Basic Catan and Island Voyage. Use the board's zoom button to
inspect a smaller area and drag to pan. A pinch starting on the board leaves
the game layout at its current scale.

## Bots and evaluation

Easy and Normal both use the island heuristic for sailing. The base heuristic
handles ordinary economy, building and trading decisions. The island layer
ranks coastal starts, follows a sea-edge graph toward legal overseas sites,
prioritizes the overseas bonus, and evaluates pirate moves. Paid roads must
open a settlement site, enable a short land expansion when no site is already
reachable, or claim Longest Route. It uses the same
authorized view as a human. Hard's trained Road Plan remains available for
Classic and Random Island.

Reproduce the initial full-game checks:

```sh
node scripts/simulate-catan.mjs 24 island-voyage 3
node scripts/simulate-catan.mjs 24 island-voyage 4
```

All 48 Normal self-play games finished with conserved resources, deck and
pieces. An overseas settler won 17 of 24 three-player games and 16 of 24
four-player games. The first turn-order seat won 17 of the 24 three-player
games. The sample covers one map and one policy and does not establish
balanced starting positions. Track turn-order balance and test with human
players before substantially expanding the scenario catalog.

Engine tests cover deterministic replay, scoring, inventory, pirate theft,
ship movement and online replication. The PWA browser test covers map zoom,
coastal setup and offline ship restore. Physical iPad play, broader balance
testing and a trained island policy remain open.
