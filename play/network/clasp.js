import {RelayError,invariant} from '../relay/protocol.js';
const VERSION='4.3.2',MAX_CHARS=1024*1024,CHUNK=4000;
const INTEGRITY="sha384-nzzVO5Ft3B28pOyQ1NgZncooOyB8Jz5l403NOuyfF5H+1Pp5jRLhNv/hoVuaISSF";
let loading;
// Served and cached with the tested app package; no runtime CDN dependency.
export async function loadClasp(){
 if(globalThis.CLASP?.Clasp)return globalThis.CLASP.Clasp;
 if(!loading)loading=new Promise((resolve,reject)=>{
  const script=document.createElement('script'),timer=setTimeout(()=>{script.remove();reject(new RelayError('NETWORK_UNAVAILABLE','The packaged CLASP SDK could not be loaded. Reconnect to repair the app cache.',{retryable:true,retryAfterMs:5000}));},7000);
  script.src=new URL('../vendor/clasp-core-'+VERSION+'.global.js',import.meta.url).href;
  script.integrity=INTEGRITY;
  script.onload=()=>{clearTimeout(timer);if(globalThis.CLASP?.Clasp)resolve(globalThis.CLASP.Clasp);else{script.remove();reject(new RelayError('UNSUPPORTED_PROTOCOL','The packaged CLASP SDK is invalid.'));}};
  script.onerror=()=>{clearTimeout(timer);script.remove();reject(new RelayError('NETWORK_UNAVAILABLE','The packaged CLASP SDK could not be verified. Reconnect to repair the app cache.',{retryable:true,retryAfterMs:5000}));};
  document.head.appendChild(script);
 });
 try{return await loading;}catch(error){loading=null;throw error;}
}
// Live events only: retained state/TTL never decide presence or delivery.
export async function createClaspRawPair({Clasp,endpoint='wss://relay.clasp.to',id=()=>crypto.randomUUID(),timeoutMs=8000}={}){
 Clasp??=await loadClasp();
 const root='/gameshelf/solo/v1/'+id(),connections=[];
 async function open(inbox,outbox){
  const client=new Clasp(endpoint,{name:'Game Shelf Solo',reconnect:true,reconnectInterval:1500,connectionTimeout:timeoutMs}),listeners=new Set(),parts=new Map();connections.push(client);
  let verified=false,echo=null,waiter=null,closed=false,subscribed=false;
  function receive(value){
   if(value?.kind==='echo'&&value.nonce===echo){verified=true;waiter?.resolve();return;}
   if(value?.kind!=='fragment'||typeof value.id!=='string'||value.id.length>64||!Number.isInteger(value.total)||value.total<1||value.total>263||!Number.isInteger(value.part)||value.part<0||value.part>=value.total||typeof value.data!=='string'||value.data.length>CHUNK)return;
   const now=performance.now();for(const [key,p]of parts)if(now-p.at>10000)parts.delete(key);
   let p=parts.get(value.id);if(!p){if(parts.size>=4)return;p={at:now,total:value.total,chunks:new Map(),size:0};parts.set(value.id,p);}
   if(p.total!==value.total||p.chunks.has(value.part))return;p.chunks.set(value.part,value.data);p.size+=value.data.length;
   if(p.size>MAX_CHARS){parts.delete(value.id);return;}
   if(p.chunks.size===p.total){parts.delete(value.id);try{const packet=JSON.parse(Array.from({length:p.total},(_,i)=>p.chunks.get(i)).join(''));for(const listener of listeners)listener(packet);}catch{/* Only complete valid JSON proceeds to signature verification. */}}
  }
  function check(){if(!client.connected||closed)return;echo??=id();client.set(inbox+'/echo',{kind:'echo',nonce:echo},{ttl:15});}
  client.onConnect(()=>{verified=false;echo=null;if(!subscribed){client.on(inbox+'/**',receive);subscribed=true;}check();});client.onDisconnect(()=>{verified=false;echo=null;});
  await client.connect();
  async function ready(){
   if(verified&&client.connected)return;if(waiter)return waiter.promise;
   let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});waiter={promise,resolve,reject};
   const timer=setTimeout(()=>reject(new RelayError('NETWORK_UNAVAILABLE','No verified echo from the CLASP relay.',{retryable:true})),timeoutMs),interval=setInterval(check,750);check();
   try{await promise;}finally{clearTimeout(timer);clearInterval(interval);waiter=null;}
  }
  return {subscribe(listener){listeners.add(listener);return ()=>listeners.delete(listener);},async send(packet){await ready();invariant(!closed,'NETWORK_UNAVAILABLE','The CLASP link is closed.');const text=JSON.stringify(packet);invariant(text.length<=MAX_CHARS,'PAYLOAD_TOO_LARGE','CLASP frame exceeds its size limit.');const messageId=id(),total=Math.ceil(text.length/CHUNK);for(let part=0;part<total;part++)client.emit(outbox+'/frame',{kind:'fragment',id:messageId,part,total,data:text.slice(part*CHUNK,(part+1)*CHUNK)});},close(){closed=true;client.close();listeners.clear();parts.clear();waiter?.reject(new RelayError('NETWORK_UNAVAILABLE','The CLASP link closed.',{retryable:true}));}};
 }
 try{const [client,host]=await Promise.all([open(root+'/client',root+'/host'),open(root+'/host',root+'/client')]);return {client,host,context:root,close(){client.close();host.close();}};}catch(error){connections.forEach(c=>c.close());throw error;}
}
