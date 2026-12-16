import {canonical,clone,invariant,RelayError,text} from '../relay/protocol.js';

// Link contract: send(peerId, payload), subscribe(({from,payload}) => ...).
// `from` MUST be authenticated by the link, never copied from an unsigned payload.
// CLASP/Bluetooth framing, signing, fragmentation and reconnection belong to the link.
export function createPeerTransport({link,principalId,hostId,timeoutMs=10000,id=()=>crypto.randomUUID(),requiresInternet=false,atomicAdmission=false,onTiming=null,clock=()=>performance.now()}={}){
 invariant(link?.authenticated===true&&link?.send&&link?.subscribe&&text(principalId)&&text(hostId),'INVALID_LINK','An authenticated peer link is required.');
 const pending=new Map();let closed=false;
 const unsubscribe=link.subscribe(({from,payload:p})=>{
  if(from!==hostId||p?.schema!=='game-shelf/rpc/1'||p.kind!=='reply'||p.to!==principalId)return;
  const entry=pending.get(p.id);if(!entry)return;pending.delete(p.id);clearTimeout(entry.timer);
  if(p.error)entry.reject(new RelayError(p.error.code,p.error.message,{retryable:p.error.retryable===true}));else entry.resolve(clone(p.packet));
 });
 return {
  storageNamespace:'game-shelf-peer-v1:'+hostId,
  capabilities:{requiresInternet,updates:'request',pollIntervalMs:1000,authority:'client-host',atomicAdmission,durableReceipts:'host-device'},
  request(body,principal){
   invariant(!closed,'TRANSPORT_CLOSED','The peer transport is closed.');invariant(principal===principalId,'AUTH_REQUIRED','The original player identity is required.');
   canonical(body);invariant(new TextEncoder().encode(canonical(body)).length<=16384,'PAYLOAD_TOO_LARGE','Request exceeds 16 KiB.');
   const requestId=id(),started=clock();let ok=false;return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{pending.delete(requestId);reject(new RelayError('NETWORK_UNAVAILABLE','The host did not confirm delivery. Retry the original request.',{retryable:true}));},timeoutMs);
    pending.set(requestId,{resolve,reject,timer});
    Promise.resolve().then(()=>link.send(hostId,{schema:'game-shelf/rpc/1',kind:'request',id:requestId,to:hostId,body:clone(body)})).catch(()=>{const entry=pending.get(requestId);if(entry){pending.delete(requestId);clearTimeout(timer);reject(new RelayError('NETWORK_UNAVAILABLE','Connection interrupted. Retry the original request.',{retryable:true}));}});
   }).then(packet=>{ok=true;return packet;}).finally(()=>{if(onTiming)try{onTiming({op:body.op,ms:Math.round(Math.max(0,clock()-started)),ok,status:0});}catch{/* Diagnostics do not change delivery. */}});
  },
  close(){closed=true;unsubscribe();for(const p of pending.values()){clearTimeout(p.timer);p.reject(new RelayError('NETWORK_UNAVAILABLE','Transport closed. Original requests are preserved.',{retryable:true}));}pending.clear();}
 };
}
export function serveHost({link,hostId,authority}={}){
 invariant(link?.authenticated===true&&link?.subscribe&&link?.send&&authority?.request,'INVALID_LINK','An authenticated host link is required.');
 let active=true;
 const off=link.subscribe(async({from,payload:p})=>{
  if(!active||!text(from)||p?.schema!=='game-shelf/rpc/1'||p.kind!=='request'||p.to!==hostId||!text(p.id))return;
  let response;try{response={packet:await authority.request(p.body,from)};}catch(error){response={error:{code:error instanceof RelayError?error.code:'HOST_FAILURE',message:error instanceof RelayError?error.message:'The host could not persist this request.',retryable:!(error instanceof RelayError)||error.retryable}};}
  if(active)try{await link.send(from,{schema:'game-shelf/rpc/1',kind:'reply',id:p.id,to:from,...response});}catch{/* The sender retries its persisted mutation ID. */}
 });
 return ()=>{active=false;off();};
}
