# Transport and identity adapters

The application now composes identity and communication independently in
`play/session.js` (`createApplicationSession`). Google plus the existing HTTPS
relay remains the default. Changing the composition does not change the rules.

## Identity

`play/identity/provider.js` defines the session boundary:

- `profile()` synchronously returns `{ id, name, email? }` or null from local data.
- `authenticate(options)` returns `{ profile, credentials? }`. Profiles must keep
  the same stable ID before, during and after authentication. Offline-capable
  providers must be able to authenticate locally.
- `id`, `label` and `requiresInternet` describe the provider.
- The current account UI additionally consumes `start(href)` (a redirect URL or
  no URL for completed local enrollment), `isReturn(href)`, `finish(href, cleanUrl)`
  and `signOut()`. `isReturn` is optional for providers without redirects.

`createSessionIdentity` bridges this profile to the existing game client's session
shape. Credentials stay in the identity/transport boundary; the rules receive
only the stable player ID. The Google adapter retains the exact existing auth
storage key, refresh behavior, PKCE checks and player IDs. UI and game session
routing no longer inspect Google metadata. Provider choice is made at session
creation, not by accepting identities supplied in received messages.

An opt-in key provider and encrypted identity backup are available; see
[key identity](KEY_IDENTITY.md). Device enrollment and revocation remain later
work. A new provider must implement those policies explicitly. Choosing an
identity provider independently does not make its credentials acceptable to every
transport: the existing managed relay still requires a valid Supabase token.

## Communication and client-owned ordering

The existing replica consumes `request(body, principalId)`. Its contract includes
consecutive history, compare-and-append, stable mutation IDs and committed receipts.
The HTTPS adapter remains in `play/relay/transport.js`.

`play/network/host.js` implements that contract on a client. It stores profiles,
channel membership, invitation tokens, ordered messages and mutation receipts in
one host journal record. A lock serializes operations; the whole record must be
persisted atomically before an acknowledgement is returned. The existing IndexedDB
relay store provides that property. After a lost reply or host-module restart, an
identical mutation returns its original receipt; changed bodies with that same ID
are rejected. Stored messages retain authenticated sender IDs. Existing replicas
still validate game rules, sequence continuity, engine identity and result hashes.

`play/network/peer.js` carries requests and replies over a link:

```js
// Required link interface, implemented by a future CLASP or native Bluetooth adapter:
const link = {
  authenticated: true,
  send(peerId, payload) { /* send JSON to this verified peer */ },
  subscribe(listener) { /* deliver { from, payload }; return unsubscribe */ }
};
```

`authenticated: true` is a declaration by trusted adapter code, not authentication
in itself. The adapter MUST verify the sender cryptographically or through an
appropriate trusted connection. Copying an unsigned payload's claimed sender into
`from` is unsafe. Raw public CLASP messages do not satisfy this interface. The link
also owns connection lifecycle, frame boundaries, size limits and fragmentation.

The peer transport binds every call to its original principal and accepts replies
only from the selected host, addressed to that principal and matching a fresh RPC
ID. RPC IDs may change on retry; persisted mutation IDs and bodies do not.
Timeouts and close reject calls without discarding the replica's saved outbox.

Example composition (after link authentication and identity enrollment):

```js
const authority = createHostAuthority({ hostId, store: hostJournal, locks });
const stopServing = serveHost({ link: hostLink, hostId, authority });
const transport = createPeerTransport({
  link, hostId, principalId: identity.profile().id, requiresInternet: false
});
const { client } = createApplicationSession({ identity, transport });
```

The host also uses a local authenticated link endpoint to issue its own requests.
A guest creates/joins sessions routed to the chosen host. Only that host can create
its channels. Signaling/discovery of the host and invitation routing are adapter
responsibilities. Transport capabilities determine whether missing internet should
block play; an offline-capable identity is required for offline startup as well.

Peer saves use a host-specific database namespace, separate from managed-relay
saves. Switching the journal authority underneath an existing pending operation
is deliberately unsupported: reconnecting through another link to the SAME host
journal may retry the original operation, but switching backend/host journals
requires an explicit migration. Never clear an outbox to switch adapters.

## Limits and next integration steps

- New Solo uses loopback; Solo via CLASP is available as a diagnostic play mode.
  See [Solo modules](SOLO_TRANSPORTS.md). Multi-human CLASP and native Bluetooth
  admission remain follow-ups.
- There is one active authority per host identity/journal. While it is unavailable,
  peers pause and keep pending work. No election, failover or split-brain recovery.
- The host journal must be restored before resuming after loss of host storage.
  Guest replicas do not automatically reconstruct its membership and receipts.
- This first implementation uses request/reply with periodic synchronization;
  push invalidation can be added without changing rule transitions.
- No compaction, history retention policy, quotas or background-app delivery
  guarantees are introduced. The whole host journal is currently rewritten per
  mutation and needs profiling before large histories or many simultaneous rooms.
- No end-to-end privacy or cheating resistance beyond the existing replicated
  rules is claimed. Trusted friends and an authenticated link are the baseline.

## Verification

`npm run test:network` covers client ordering races, persisted deduplication after
host restart, lost replies with a real replica outbox, host storage failure,
forged replies, identity changes, offline session routing, closing in-flight calls,
and actual Catan lobby creation/join/start with neutral identities over peer RPC.
These use an authenticated in-process link double, not live CLASP or Bluetooth.
The existing relay, Google auth and local client tests remain regression checks.
