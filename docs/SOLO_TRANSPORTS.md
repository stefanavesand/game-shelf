# Solo transport modules

New games select one of three modes:

- **Online · invite friends** retains the managed HTTPS adapter.
- **Solo offline · play against bots** uses the client host and replica over an
  asynchronous in-process loopback link. It makes no backend/auth/relay requests.
- **Solo via CLASP · test connection** runs the same client host and replica, with
  two WebSocket clients exchanging signed frames through `wss://relay.clasp.to`.
  One human plus two/three bots can therefore test actual relay communication.

## Shared execution

`createSoloModule` composes `createOnlineGameClient`, `createHostAuthority` and
`createPeerTransport` in both modes. Rules, random-effect resolution, bot planning,
command IDs, replay, history and receipts follow the same path. Solo starts
immediately; all other seats are bots. New Solo no longer uses a separate rule
execution or bot loop in the legacy local client.

`createModeClient` persists the selected module before the first send. A creation
with an unknown outcome stays assigned to that original transport on reload.
Pending commands prevent switching to another game/mode; retrying the original
creation or resuming that same pending game is allowed. All module libraries and
pending state participate in account/update fences. Saved games resume through
their original module. No journal is silently moved between transports.

Legacy Solo saves remain readable by `play/local/client.js`, including retired
experimental policies. Selecting a legacy save keeps its original engine path;
new ordinary Solo games use loopback. Older prepared-position browser fixtures
explicitly compose the legacy client because those regressions edit the legacy
IndexedDB layout. New module integration tests exercise the production router,
shared execution, persistence and update audit instead.

## Identity and storage

Offline uses the locally available application profile without refreshing OAuth.
CLASP Solo reuses an injected key identity, or lazily enrolls an Ed25519 key scoped
to the selected application account when using the default Google profile. It
pins that key between its two endpoints. The game principal is the key ID;
the outer account still owns its local library/statistics. Google/Supabase tokens
are never sent to CLASP. Listing saves, inspecting state and update checks do not
open WebSockets, load the SDK or enroll keys. The identity provider is still
independently injectable; replacing the default account UI remains separate work.

The shared-replica databases are `game-shelf-offline-session-v1` and
`game-shelf-clasp-solo-v1`. Host journals use separate offline/CLASP host databases.
`game-shelf-play-mode-v1` records the account's selection. The classic worker's
save audit/cleanup includes both new replica databases: pending moves fence updates,
and incompatible cleanup targets only the approved game's module. Identity keys,
compatible games and diagnostic snapshots are preserved.

## CLASP framing and signatures

The adapter loads the vendored official `@clasp-to/core` 4.3.2 bundle from the
app origin. It is included in the verified offline package with license notices
and SRI; there is no runtime CDN request. It uses live events for frames and
fresh nonce-matched SET echoes only to verify the relay subscription. Retained
presence values and short TTL expiration are not used as authentication.

Each runtime connection has a random namespace. Two pinned signed endpoints
exchange hello/ready messages. Each data frame signs its recipient, directional
context, receiver-lifetime nonce, sender session, sequence and full RPC payload.
The receiver verifies its pinned key and a bounded replay window (256 sequences,
32 sender sessions). Signature work and hello responses are bounded. WebSocket
reconnects keep replay windows; rebuilding the pair uses a fresh namespace/nonce.
Large frames are split and bounded reassembly completes before signature checks.

The relay sees signed game/profile traffic: signing is authentication, not
end-to-end encryption. The host and authoritative journal remain on the device.
No peer-host failover, Bluetooth implementation, multi-human CLASP admission or
secure friend directory is introduced by this Solo diagnostic mode.

Connection timing is available in the Solo CLASP sidebar and measures logical
RPCs including signing, relay transit and host journal work. Animation and bot
planning occur outside those calls. A single-device Solo run does not establish
second-device synchronization or relay restart durability.

## Verification

- `npm run test:network` covers loopback save/resume with no network/auth calls,
  native human/bot turns through the shared journal, signed relay save/reopen,
  replay/tamper rejection, fragmented delivery and pending-mode fencing.
- `tests/play/solo-modules.spec.js` exercises actual mode selection, offline reload,
  signed SDK-double traffic, transport-preserving resume, bot progress, connection
  measurements and pending/incompatible update safeguards for both stores.
- `GAME_SHELF_CLASP_SOLO_LIVE=1` opts into `tests/play/clasp-solo-live.spec.js`.
  Default CI uses deterministic transport doubles; live execution is reported
  separately and must not be inferred from those checks.

Cloud live-probe note: the initial live browser attempt could not load either SDK
CDN because this environment's Chromium rejected the proxy certificate with
`ERR_CERT_AUTHORITY_INVALID`. TLS validation was left enabled. This is separate
from the deterministic adapter tests and is not a successful public-relay result.

## Shared startup performance

Solo via CLASP remains a diagnostic of the multiplayer path. No Solo-only
verification bypass, local RPC shortcut or alternative startup algorithm is used.
The shared game client now configures a missing lobby during the same locked
catch-up, and starting a not-yet-started game uses begin's existing catch-up
instead of a second redundant sync. Already-started games still synchronize.
Peer verification messages, receipt persistence and conflict recovery are unchanged.

The generic signed link learns the initiator's return nonce from its signed HELLO
only after data for the responder's fresh nonce proves receipt of READY. Matching
sender sessions and replay checks are required. HELLO alone cannot authenticate
the reverse path. Two distinct identities now need one HELLO/READY exchange;
older peers still work through the existing reverse-handshake fallback.

An instrumented in-memory relay with 75 ms per delivery measured startup at
10 logical requests / 4 handshake frames before, and 7 requests / 2 handshake
frames after. Simulated startup was about 2.1 s versus 1.4 s, excluding SDK download
and real network/device effects. Idle reads, ordinary move RPCs and peer
verification remain unchanged. No live performance claim is made.

Client-host adapters explicitly advertise `atomicAdmission`: profile naming and
room creation/join commit together with one duplicate-safe receipt. The shared
client persists this capability with each admission intent, so retries retain the
original request even across upgrades. Adapters without this capability, including
managed HTTPS, retain separate profile admission and use 8 startup requests after
the shared read optimization. Invalid invitations cannot update a profile.

The SDK is now served and cached locally with pinned integrity and license notices,
removing the CDN dependency from startup. Public-relay availability and performance
still require a live two-device test.

## Local storage recovery

IndexedDB handles are invalidated after connection closure or a failed operation.
A later retry opens the database again, including for legacy Solo saves and identity
vaults. A rejected or blocked open is not cached forever; a late success from an
already rejected request is closed. Recovery never deletes saves or automatically
replays writes whose commit outcome may be unknown. Storage denial or exhaustion
still fails visibly. Browser regressions exercise closed handles and an aborted
write while preserving the original game, journal outbox and identity.

Temporary game storage, network and bot failures now trigger foreground
synchronization retries with exponential pauses (one second up to thirty seconds,
subject to normal polling and any server cooldown). Returning online or to the
foreground also resumes synchronization. Authentication, incompatible saves and
integrity errors remain blocked. Retry synchronizes existing persisted intents;
it does not recreate a human action. A failed CLASP link is replaced on the next
attempt while retaining its host journal, identity and original mutation IDs.
Statistics use the same recoverable database lifecycle and retry a failed read
once after reopening. Their revision-based recording remains idempotent.
