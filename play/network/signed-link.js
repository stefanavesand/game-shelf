import {base64url,decode} from '../identity/crypto.js';
import {signPeerMessage,verifyPeerMessage} from './signed-message.js';
import {invariant,RelayError,clone} from '../relay/protocol.js';

// One pinned peer per duplex endpoint. Raw transport sender claims are ignored.
// A fresh receiver nonce binds every frame to this endpoint lifetime. Replay windows
// survive raw reconnections; a newly constructed endpoint has a different nonce/context.
export function createSignedLink({raw,identity,peer,context,side,remoteSide,timeoutMs=8000,webCrypto=globalThis.crypto}={}){
 const local=identity.publicIdentity();invariant(local&&raw?.send&&raw?.subscribe&&context&&side!==remoteSide,'INVALID_LINK','A pinned duplex link is required.');
 const nonce=base64url(webCrypto.getRandomValues(new Uint8Array(32))),session=crypto.randomUUID(),windows=new Map(),listeners=new Set();
 let remoteNonce=null,sequence=0,waiting=null,closed=false,inFlight=0,lastHello=-Infinity;
 const scope=(kind,from,to)=>`${context}/${kind}/${from}/${to}`;
 async function transmit(kind,challenge,payload){const frame=await signPeerMessage(identity,{to:peer.id,context:scope(kind,side,remoteSide),purpose:kind,challenge,payload});if(!closed)await raw.send({kind,frame});}
 const off=raw.subscribe(packet=>{if(inFlight>=16)return;inFlight++;Promise.resolve().then(async()=>{
  if(closed||!['hello','ready','data'].includes(packet?.kind))return;const {kind,frame}=packet;
  const challenge=kind==='ready'?nonce:kind==='data'?nonce:frame?.challenge;
  const verified=await verifyPeerMessage(frame,{peer,localId:local.id,context:scope(kind,remoteSide,side),purpose:kind,challenge,webCrypto});if(!verified||closed)return;
  if(kind==='hello'){if(performance.now()-lastHello<250)return;lastHello=performance.now();await transmit('ready',frame.challenge,{receiveNonce:nonce});return;}
  if(kind==='ready'){decode(verified.payload?.receiveNonce,{length:32});remoteNonce=verified.payload.receiveNonce;waiting?.resolve();return;}
  const body=verified.payload;
  if(typeof body?.session!=='string'||body.session.length>64||!Number.isSafeInteger(body.sequence)||body.sequence<1)return;
  let window=windows.get(body.session);if(!window){if(windows.size>=32)return;window={high:0,seen:new Set()};windows.set(body.session,window);}
  if(body.sequence<=window.high-256||window.seen.has(body.sequence))return;
  window.high=Math.max(window.high,body.sequence);window.seen.add(body.sequence);for(const n of window.seen)if(n<=window.high-256)window.seen.delete(n);
  for(const listener of listeners)listener({from:peer.id,payload:clone(body.data)});
 }).catch(()=>{/* Invalid/unavailable peer traffic never grants authentication. */}).finally(()=>{inFlight--;});});
 async function ready(){
  if(remoteNonce)return;if(waiting)return waiting.promise;
  let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});waiting={promise,resolve,reject};
  const send=()=>transmit('hello',nonce,{session}).catch(()=>{}),interval=setInterval(send,750),timer=setTimeout(()=>reject(new RelayError('NETWORK_UNAVAILABLE','The signed CLASP connection could not be verified.',{retryable:true})),timeoutMs);
  send();try{await promise;}finally{clearInterval(interval);clearTimeout(timer);waiting=null;}
 }
 return {authenticated:true,
  subscribe(listener){listeners.add(listener);return ()=>listeners.delete(listener);},
  async send(to,payload){invariant(!closed&&to===peer.id,'INVALID_PEER','This connection belongs to another peer.');await ready();await transmit('data',remoteNonce,{session,sequence:++sequence,data:clone(payload)});},
  close(){closed=true;off();listeners.clear();waiting?.reject(new RelayError('NETWORK_UNAVAILABLE','The signed connection closed.',{retryable:true}));}
 };
}
