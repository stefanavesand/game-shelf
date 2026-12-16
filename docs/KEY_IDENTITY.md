# Local key identity and signed contact checks

This change adds an opt-in identity provider and signing primitives on top of the
transport/identity boundary. The deployed composition still uses Google and HTTPS.
The sign-in screen is unchanged. [Solo via CLASP](SOLO_TRANSPORTS.md) now uses
a separate scoped key to authenticate its two diagnostic endpoints.

## Identity provider

`await createKeyIdentityProvider(options)` opens and verifies a local identity
vault. The returned provider has synchronous `profile()` for the existing UI,
`authenticate()` for game sessions, and no dependency on internet, OAuth or a
server token. New installations start empty; `enroll(name)` explicitly creates
an Ed25519 keypair using Web Crypto and atomically saves it before activation.
Unsupported crypto fails explicitly; no weak fallback is used.

The stable ID is `gskey1:` plus base64url(SHA-256(raw public key)). Renaming the
profile does not change it. `publicIdentity()` returns only the ID, name and public
key; this can later be included in a friend invitation. A name is a display label,
not a globally registered or unique account name.

The vault stores the private CryptoKey in IndexedDB using structured cloning.
Mutations are serialized with a Web Lock scoped to the vault database. Corrupt,
mismatched or unsupported saved records fail closed. An existing identity is never
silently regenerated or replaced. Reloading reopens the same identity. `signOut()`
retains its keys and disables signing; `start()` reactivates that saved identity.
`refresh()` rereads the vault; future account UI integration must call it after
cross-tab identity changes/foreground restoration. Authentication/signing also
reread storage and reject an unexpected identity change.

Use a separate IndexedDB database per intentional identity vault. Different
browsers and origins do not automatically share this storage.

## Backup and another environment

`exportBackup(password)` returns an encrypted JSON file; `restoreBackup(json,
password)` restores the same identity into a separate installation. The name,
public key and private PKCS#8 key are encrypted together using AES-256-GCM, with
random 16-byte salt, random 12-byte IV, schema-bound authenticated data, and a
PBKDF2-SHA256 key derived using 600,000 iterations. Password length is 12–1024
characters. Backup format, lengths and KDF cost are bounded before decryption.
The imported private key must prove it matches the public key before persistence.

Restoring a different identity over an existing vault is rejected; restoring the
same identity is allowed. Wrong passwords, modified files and storage failures
leave the saved identity intact. There is no password recovery service. Losing
both the vault and backup loses the identity; forgetting the backup password
makes the backup unusable. Friend lists and game saves are NOT included in this
identity backup and will need a separate data-transfer format.

The private key is deliberately exportable to support encrypted backup. This is
software key storage, accessible to code running in the app's origin; it is not a
hardware key or protection against a compromised app/browser. Exporting the same
identity to two environments gives both the same signing authority. Per-device
keys/certificates, selective revocation, recovery codes and QR device enrollment
remain later work. No device-specific revocation is claimed by this implementation.

## Signed messages and freshness

`signPeerMessage(identity, { to, context, purpose, challenge, payload })` signs a
canonical envelope. It binds the sender, recipient, protocol version, application
context, purpose, receiver nonce and payload. The verifier obtains the public key
from a pinned friend/invitation, checks its derived ID, and verifies the signature.
Never trust a public key simply because it arrived with a packet.

`createChallengeVerifier({ localId, context, purpose })` issues random 256-bit
nonces for a pinned peer and accepts one correctly signed response per nonce.
Nonces expire on the receiver's monotonic clock (15 seconds by default); sender
wall clocks are not consulted. Context and purpose must be explicit, e.g. a
friend contact channel plus `presence`, or an exact game channel plus `rpc`.
Freshness is receiver-owned, not based on CLASP TTL or a sender timestamp.

Invalid signatures do not consume pending challenges. Concurrent duplicate
responses can consume a nonce only once, and expiry is rechecked after async
signature verification. Pending challenge count and signed message size are
bounded. Clear/cancel checks on disconnect or context changes.

These primitives are also used by the signed duplex link in
[the Solo transport module](SOLO_TRANSPORTS.md). A CLASP/Bluetooth
adapter must verify a fresh receiver challenge before delivering authenticated
traffic. Standalone contact checks use `accept`; the Solo duplex adapter binds
data to a receiver-lifetime nonce and a sequence replay window. It must not
set `authenticated: true` merely because an unverified envelope claims a sender.
Using one challenge per application response adds exchange overhead; the Solo
adapter amortizes this with a signed session handshake and sequence/replay windows
while retaining fresh receiver binding. No wall-clock timestamp substitute is safe.

Signatures provide authenticity, not encryption. A public relay can still observe
traffic or drop/replay packets; the app ignores replayed contact responses. Relay
spam resistance, E2E encryption and presence fan-out remain adapter/product work.

## Verification

- `npm run test:identity`: native Web Crypto tests for stable identities, signing,
  encrypted backup/restore, wrong password and tamper rejection, persistence
  failures, concurrent enrollment, corrupt vaults, and nonce replay/context checks.
- `tests/play/key-identity.spec.js`: browser IndexedDB persistence through reload,
  sign-out/reopen and restoration into isolated browser storage; verifies a signed
  response and rejects replay. Included in the existing browser CI project.
- Ed25519 support on the lowest supported physical iOS/Safari devices is still a
  release check before enabling the provider in the production composition.
