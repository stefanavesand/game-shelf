import test from 'node:test';
import assert from 'node:assert/strict';
import {createSoloModule} from '../../play/network/solo-client.js';
import {createMemoryStore} from '../../play/relay/store.js';
import {createLocks} from '../relay/fake-relay.js';
import {createModeClient} from '../../play/mode-client.js';
import {createKeyIdentityProvider} from '../../play/identity/keys.js';
import {createSignedLink} from '../../play/network/signed-link.js';
import {createClaspRawPair} from '../../play/network/clasp.js';

const identity={profile:()=>({id:'alice',name:'Alice'})};
function rawPair(){const listeners=[new Set(),new Set()];return {context:'test/'+crypto.randomUUID(),client:{subscribe(f){listeners[0].add(f);return ()=>listeners[0].delete(f);},async send(value){for(const f of listeners[1])f(structuredClone(value));}},host:{subscribe(f){listeners[1].add(f);return ()=>listeners[1].delete(f);},async send(value){for(const f of listeners[0])f(structuredClone(value));}},close(){listeners.forEach(s=>s.clear());}};}
function vault(){let value=null;return {lockName:crypto.randomUUID(),load:async()=>structuredClone(value),save:async v=>{value=structuredClone(v);}};}
async function keyProvider(locks){return createKeyIdentityProvider({vault:vault(),locks});}

test('new offline Solo uses the shared host/replica, fills bots, resumes and never requests auth or network',async()=>{
 const store=createMemoryStore(),hostStore=createMemoryStore(),locks=createLocks();let network=0;
 const make=()=>createSoloModule({identity,kind:'offline',store,hostStore,locks,rawFactory:()=>{network++;throw Error('Network forbidden');}});
 const a=make();try{const p=await a.execute('create',{playerCount:3,botLevel:'easy'},{botBudget:0});assert.equal(p.status,'playing');assert.equal(p.local,true);assert.equal(p.you,'alice');assert.equal(p.members.filter(s=>s.kind==='bot').length,2);assert.equal(a.capabilities.requiresInternet,false);const action=p.view.choices[0];await a.execute('command',{roomId:p.roomId,expectedRevision:p.revision,action},{botBudget:0});const saved=await a.inspect();a.close();const b=make();try{const resumed=await b.resume(p.roomId,{botBudget:0});assert.equal(resumed.revision,saved.packet.revision);assert.equal((await b.games())[0].mode,'solo');assert.equal((await hostStore.load('alice','@host-authority')).authority.channels[p.roomId].messages.length>0,true);assert.equal(network,0);}finally{b.close();}}finally{a.close();}
});
test('CLASP Solo sends real peer frames through the injected raw relay and reopens with the same key and journal',async()=>{
 const locks=createLocks(),keys=await keyProvider(locks),store=createMemoryStore(),hostStore=createMemoryStore();let sent=0,opened=0;
 const rawFactory=async()=>{opened++;const pair=rawPair();for(const link of [pair.client,pair.host]){const send=link.send;link.send=value=>{sent++;return send(value);};}return pair;};
 const make=()=>createSoloModule({identity,kind:'clasp',store,hostStore,locks,keyFactory:async()=>keys,rawFactory});
 const a=make();try{assert.deepEqual(await a.games(),[]);assert.equal(opened,0);assert.equal(keys.profile(),null);const p=await a.execute('create',{playerCount:4,botLevel:'easy'},{botBudget:0});assert.equal(p.status,'playing');assert.equal(p.claspSolo,true);assert.match(p.you,/^gskey1:/);assert.equal(p.members.filter(s=>s.kind==='bot').length,3);assert.equal(a.capabilities.requiresInternet,true);assert(sent>10);const firstKey=p.you;a.close();const b=make();try{await b.inspect();assert.equal(opened,1);const resumed=await b.resume(p.roomId,{botBudget:0});assert.equal(resumed.you,firstKey);assert.equal(opened,2);}finally{b.close();}}finally{a.close();}
});
test('signed duplex frames reject tampering and replay while allowing a pinned same-identity loopback',async()=>{
 const locks=createLocks(),keys=await keyProvider(locks);await keys.enroll('Alice');const raw=rawPair(),pub=keys.publicIdentity();let captured;const original=raw.client.send;raw.client.send=message=>{if(message.kind==='data')captured=structuredClone(message);return original(message);};
 const client=createSignedLink({raw:raw.client,identity:keys,peer:pub,context:raw.context,side:'client',remoteSide:'host'}),host=createSignedLink({raw:raw.host,identity:keys,peer:pub,context:raw.context,side:'host',remoteSide:'client'}),got=[];host.subscribe(v=>got.push(v.payload));
 try{await client.send(pub.id,{move:1});await new Promise(r=>setTimeout(r,25));assert.deepEqual(got,[{move:1}]);await original(captured);const bad=structuredClone(captured);bad.frame.payload.data={move:2};await original(bad);await new Promise(r=>setTimeout(r,25));assert.equal(got.length,1);}finally{client.close();host.close();raw.close();}
});
test('CLASP adapter verifies relay echoes and reassembles large out-of-order live event frames',async()=>{
 const peers=new Set();let events=0;
 class Clasp{constructor(){this.handlers={};this.connected=false;}onConnect(f){this.handlers.connect=f;}onDisconnect(f){this.handlers.disconnect=f;}async connect(){this.connected=true;peers.add(this);this.handlers.connect();}on(pattern,f){this.pattern=pattern.slice(0,-2);this.listener=f;}set(address,value){for(const p of peers)if(address.startsWith(p.pattern))queueMicrotask(()=>p.listener(structuredClone(value)));}emit(address,value){events++;for(const p of peers)if(address.startsWith(p.pattern))setTimeout(()=>p.listener(structuredClone(value)),value.part%2?1:3);}close(){peers.delete(this);this.connected=false;this.handlers.disconnect?.();}}
 const pair=await createClaspRawPair({Clasp});try{const payload={data:'x'.repeat(25000)},got=new Promise(resolve=>pair.host.subscribe(resolve));await pair.client.send(payload);assert.deepEqual(await got,payload);assert(events>1);}finally{pair.close();}
});
test('mode selection survives a lost creation outcome and prevents changing transport with a pending move',async()=>{
 const selection=createMemoryStore(),locks=createLocks();let pending=false;const empty=()=>({state:{pending:null},packet:null});const base={capabilities:{requiresInternet:true},inspect:async()=>empty(),games:async()=>[],canUpdate:async()=>true,refresh:async()=>null};const legacy={...base,isLocal:()=>false,selectOnline:async()=>{},capabilities:{requiresInternet:false}};
 const solo={...base,capabilities:{requiresInternet:false},inspect:async()=>({state:{pending:pending?{id:'original'}:null},packet:null}),execute:async()=>{pending=true;throw Error('lost acknowledgement');}};
 const options={identity,online:base,local:legacy,solo,clasp:base,statistics:{record:async()=>{}},selection,locks};
 const a=createModeClient(options);await assert.rejects(a.execute('create',{mode:'solo'}),/lost acknowledgement/);const b=createModeClient(options);assert((await b.inspect()).state.pending);assert.equal(b.isLocal(),true);await assert.rejects(b.execute('create',{mode:'solo-clasp'}),e=>e.code==='PENDING_DELIVERY');assert.equal((await selection.load('alice','@mode')).playMode,'solo');
});

test('shared offline session advances human turns and bot plans through the journal',async()=>{
 const store=createMemoryStore(),module=createSoloModule({identity,kind:'offline',store,hostStore:createMemoryStore(),locks:createLocks()});
 try{let p=await module.execute('create',{botLevel:'easy'});for(let n=0;n<28&&p.status!=='ended';n++){
  if(p.botWorkPending){p=await module.refresh();n--;continue;}
  const action=p.view.choices.find(a=>a.type==='END_TURN')||p.view.choices.find(a=>a.type==='ROLL_DICE')||p.view.choices[0];assert(action,'human has a legal action');
  p=await module.execute('command',{roomId:p.roomId,expectedRevision:p.revision,action});assert.equal(p.ok,true);
 }
 assert(p.revision>28);const index=await store.load('alice','@index');assert(Object.keys(index.rooms[p.roomId].botMemory||{}).length>0);assert((await module.inspect()).state.pending===null);
 }finally{module.close();}
});

test('CLASP module reuses an injected key identity instead of enrolling another identity',async()=>{
 const locks=createLocks(),keys=await keyProvider(locks);await keys.enroll('Alice');const solo=createSoloModule({identity:keys,kind:'clasp',locks,store:createMemoryStore(),hostStore:createMemoryStore(),keyFactory:()=>{throw Error('Must reuse the selected identity');},rawFactory:async()=>rawPair()});
 try{const p=await solo.execute('create',{botLevel:'easy'},{botBudget:0});assert.equal(p.you,keys.profile().id);}finally{solo.close();}
});

test('CLASP reconnect replaces a broken link and resumes the original creation intent',async()=>{
 const locks=createLocks(),keys=await keyProvider(locks),store=createMemoryStore(),hostStore=createMemoryStore();let opened=0;
 const solo=createSoloModule({identity,kind:'clasp',locks,store,hostStore,keyFactory:async()=>keys,rawFactory:async()=>{
  const pair=rawPair();if(++opened===1){const send=pair.client.send;pair.client.send=packet=>{if(packet.kind==='data')throw Error('Connection lost');return send(packet);};}return pair;
 }});
 try{
  await assert.rejects(solo.execute('create',{botLevel:'easy'},{botBudget:0}));
  const packet=await solo.refresh({botBudget:0});assert.equal(packet.status,'playing');assert.equal(opened,2);
  assert.equal(Object.keys((await hostStore.load(keys.profile().id,'@host-authority')).authority.channels).length,1);
 }finally{solo.close();}
});
