import {canonical,clone} from '../relay/protocol.js';
import {base64url,decode,keyId,fail} from '../identity/crypto.js';

const SCHEMA='game-shelf/signed-message/1',MAX_BYTES=1024*1024;
const encoder=new TextEncoder(),fields=['schema','from','to','context','purpose','challenge','payload','signature'];
const player=value=>typeof value==='string'&&/^gskey1:[A-Za-z0-9_-]{43}$/.test(value);
function frame(body){
 if(body.schema!==SCHEMA||!player(body.from)||!player(body.to)||typeof body.context!=='string'||!body.context||body.context.length>256||typeof body.purpose!=='string'||!body.purpose||body.purpose.length>64)fail('INVALID_MESSAGE','Invalid signed message scope.');
 decode(body.challenge,{length:32});
 const bytes=encoder.encode(canonical(body));
 if(bytes.length>MAX_BYTES)fail('PAYLOAD_TOO_LARGE','Signed message exceeds 1 MiB.');
 return bytes;
}
export async function signPeerMessage(identity,{to,context,purpose,challenge,payload}){
 const from=identity.publicIdentity()?.id;
 const body={schema:SCHEMA,from,to,context,purpose,challenge,payload:clone(payload)};
 const bytes=frame(body);
 return {...body,signature:base64url(await identity.sign(bytes))};
}

// A valid signature alone is not freshness. The caller must supply a fresh challenge.
// `peer` is pinned from a friend/invite, never trusted merely because it arrived in a packet.
export async function verifyPeerMessage(envelope,{peer,localId,context,purpose,challenge,webCrypto=globalThis.crypto}){
 try{
  const value=clone(envelope);
  if(!value||Object.keys(value).length!==fields.length||!fields.every(key=>Object.hasOwn(value,key)))return null;
  if(value.from!==peer.id||value.to!==localId||value.context!==context||value.purpose!==purpose||value.challenge!==challenge)return null;
  if(await keyId(peer.publicKey,webCrypto)!==peer.id)return null;
  const {signature,...body}=value,bytes=frame(body);
  const key=await webCrypto.subtle.importKey('raw',decode(peer.publicKey,{length:32}),{name:'Ed25519'},false,['verify']);
  if(!await webCrypto.subtle.verify('Ed25519',key,decode(signature,{length:64}),bytes))return null;
  return {from:value.from,payload:clone(value.payload)};
 }catch{return null;}
}

// Receiver-owned challenges expire against the receiver's monotonic clock. No wall-clock sync.
export function createChallengeVerifier({localId,context,purpose,ttlMs=15000,maxPending=128,clock=()=>performance.now(),webCrypto=globalThis.crypto}={}){
 if(!player(localId)||typeof context!=='string'||!context||context.length>256||typeof purpose!=='string'||!purpose||purpose.length>64||!Number.isInteger(ttlMs)||ttlMs<1||ttlMs>60000||!Number.isInteger(maxPending)||maxPending<1||maxPending>1024)throw new TypeError('Invalid challenge verifier configuration.');
 const pending=new Map();
 function prune(){const now=clock();for(const [nonce,entry]of pending)if(entry.expires<=now)pending.delete(nonce);}
 return {
  async issue(peer){
   const pinned={id:peer?.id,publicKey:peer?.publicKey};
   if(!player(pinned.id)||await keyId(pinned.publicKey,webCrypto)!==pinned.id)fail('INVALID_PEER','This contact has an invalid identity.');
   prune();if(pending.size>=maxPending)fail('TOO_MANY_CHALLENGES','Too many contact checks are pending.');
   const challenge=base64url(webCrypto.getRandomValues(new Uint8Array(32)));
   pending.set(challenge,{peer:pinned,expires:clock()+ttlMs});return challenge;
  },
  async accept(envelope){
   prune();const nonce=envelope?.challenge,entry=pending.get(nonce);if(!entry)return null;
   const verified=await verifyPeerMessage(envelope,{peer:entry.peer,localId,context,purpose,challenge:nonce,webCrypto});
   // Recheck after asynchronous verification. Concurrent replay may consume a nonce only once.
   if(!verified||pending.get(nonce)!==entry||entry.expires<=clock())return null;
   pending.delete(nonce);return verified;
  },
  cancel:nonce=>pending.delete(nonce),clear:()=>pending.clear(),
  pendingCount(){prune();return pending.size;}
 };
}
