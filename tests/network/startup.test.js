import test from 'node:test';
import assert from 'node:assert/strict';
import {createSignedLink} from '../../play/network/signed-link.js';
import {createKeyIdentityProvider} from '../../play/identity/keys.js';
import {createOnlineGameClient} from '../../play/relay/game-client.js';
import {createMemoryStore} from '../../play/relay/store.js';
import {createHostAuthority} from '../../play/network/host.js';
import {RelayError} from '../../play/relay/protocol.js';
import {fakeRelay,createLocks} from '../relay/fake-relay.js';

async function identity(name,locks){let value=null;const provider=await createKeyIdentityProvider({vault:{lockName:'startup-'+name,load:async()=>structuredClone(value),save:async v=>{value=structuredClone(v);}},locks});await provider.enroll(name);return provider;}
function pair(){const listeners=[new Set(),new Set()],sent=[];let drop=false;return {sent,dropInitiatorData(){drop=true;},...Object.fromEntries(['a','b'].map((name,i)=>[name,{subscribe(f){listeners[i].add(f);return ()=>listeners[i].delete(f);},async send(packet){sent.push({side:name,kind:packet.kind});if(drop&&i===0&&packet.kind==='data')return;for(const listener of listeners[1-i])listener(structuredClone(packet));}}]))};}
const tick=()=>new Promise(r=>setTimeout(r,5));
async function until(predicate){for(let n=0;n<100;n++){if(predicate())return;await tick();}throw Error('Verified traffic did not arrive');}
async function setup(){const locks=createLocks(),a=await identity('Alice',locks),b=await identity('Bob',locks),raw=pair(),context='startup/'+crypto.randomUUID();return {raw,a,b,client:createSignedLink({raw:raw.a,identity:a,peer:b.publicIdentity(),context,side:'client',remoteSide:'host'}),host:createSignedLink({raw:raw.b,identity:b,peer:a.publicIdentity(),context,side:'host',remoteSide:'client'})};}

test('two distinct peer identities authenticate request and reply with one mutual handshake',async()=>{
 const h=await setup(),received=[];h.host.subscribe(async v=>{assert.equal(v.from,h.a.profile().id);await h.host.send(v.from,{answer:v.payload.request});});h.client.subscribe(v=>received.push(v));
 try{await h.client.send(h.b.profile().id,{request:1});await until(()=>received.length===1);assert.deepEqual(received[0],{from:h.b.profile().id,payload:{answer:1}});assert.equal(h.raw.sent.filter(p=>p.kind==='hello').length,1);assert.equal(h.raw.sent.filter(p=>p.kind==='ready').length,1);
 await h.client.send(h.b.profile().id,{request:2});await until(()=>received.length===2);assert.equal(h.raw.sent.filter(p=>p.kind==='hello').length,1);
 }finally{h.client.close();h.host.close();}
});
test('a signed hello without receiver-bound data does not authenticate the return path',async()=>{
 const h=await setup();h.raw.dropInitiatorData();const got=[];h.client.subscribe(v=>got.push(v.payload));
 try{await h.client.send(h.b.profile().id,{dropped:true});await h.host.send(h.a.profile().id,{reply:true});await until(()=>got.length===1);assert.equal(h.raw.sent.filter(p=>p.kind==='hello').length,2);assert.deepEqual(got,[{reply:true}]);}finally{h.client.close();h.host.close();}
});
test('shared game startup removes two redundant reads and retains verification messages',async()=>{
 const locks=createLocks(),server=fakeRelay({members:['alice']}),store=createMemoryStore(),client=createOnlineGameClient({locks,store,transport:server.transport(),auth:{identity:async()=>({user:{id:'alice'}}),savedIdentity:()=>({user:{id:'alice'}})}});
 const p=await client.execute('create',{mode:'solo-relay',name:'Alice'},{botBudget:0});assert.equal(p.status,'playing');assert.equal(server.sent.length,8);assert.equal(server.sent.filter(r=>r.body.op==='message.list').length,2);assert.equal(server.messages.filter(m=>m.message.type==='game.verify').length,1);
});
test('multiplayer still catches up both independent replicas and verifies their initial state',async()=>{
 const locks=createLocks(),server=fakeRelay({members:['alice']}),store=createMemoryStore(),make=p=>createOnlineGameClient({locks,store,transport:server.transport(),auth:{identity:async()=>({user:{id:p}}),savedIdentity:()=>({user:{id:p}})}}),a=make('alice'),b=make('bob');
 await a.execute('create',{name:'Alice'},{botBudget:0});server.members.push('bob');await b.execute('join',{name:'Bob',inviteToken:'fixture-only'},{botBudget:0});const p=await a.execute('start',{roomId:server.channelId},{botBudget:0});assert.equal(p.members.filter(m=>m.kind==='human').length,2);await b.refresh({botBudget:0});await a.refresh({botBudget:0});
 const left=await store.load('alice',server.channelId),right=await store.load('bob',server.channelId);assert.equal(left.game.hash,right.game.hash);assert.equal(left.game.peerVerified.bob,0);assert.equal(right.game.peerVerified.alice,0);assert.equal(server.messages.filter(m=>m.message.type==='game.verify').length,2);
});


test('atomic admission commits profile and channel membership with one duplicate-safe receipt',async()=>{
 const store=createMemoryStore(),locks=createLocks(),host=createHostAuthority({hostId:'alice',store,locks});
 const create={protocolVersion:1,op:'channel.create',mutationId:'atomic-create',displayName:'Alice'};
 const first=await host.request(create,'alice'),again=await host.request(create,'alice');assert.equal(again.receipt.duplicate,true);assert.equal(first.result.channelId,again.result.channelId);assert.equal(first.result.members[0].displayName,'Alice');
 const joined=await host.request({protocolVersion:1,op:'channel.join',mutationId:'atomic-join',inviteToken:first.result.inviteToken,displayName:'Bob'},'bob');assert.equal(joined.result.members.find(m=>m.playerId==='bob').displayName,'Bob');
 await assert.rejects(host.request({protocolVersion:1,op:'channel.join',mutationId:'invalid-join',inviteToken:'invalid',displayName:'Mallory'},'mallory'));
 assert.equal(Object.hasOwn((await store.load('alice','@host-authority')).authority.profiles,'mallory'),false);
});
test('atomic client-host startup uses seven RPCs, including its peer verification',async()=>{
 const locks=createLocks(),host=createHostAuthority({hostId:'alice',store:createMemoryStore(),locks}),sent=[];
 const client=createOnlineGameClient({locks,store:createMemoryStore(),auth:{identity:async()=>({user:{id:'alice'}}),savedIdentity:()=>({user:{id:'alice'}})},transport:{capabilities:{atomicAdmission:true},request:(body,p)=>{sent.push(body);return host.request(body,p);}}});
 const packet=await client.execute('create',{mode:'solo-clasp',name:'Alice'},{botBudget:0});assert.equal(packet.status,'playing');assert.equal(sent.length,7);assert.equal(sent.filter(b=>b.op==='profile.set').length,0);assert(sent.some(b=>b.message?.type==='game.verify'));
});
test('a lost atomic admission reply and a legacy pending profile both retry their exact persisted requests',async()=>{
 for(const legacy of [false,true]){
  const locks=createLocks(),hostStore=createMemoryStore(),store=createMemoryStore(),host=createHostAuthority({hostId:'alice',store:hostStore,locks}),requests=[];let lost=true,atomic=!legacy;
  const transport={get capabilities(){return {atomicAdmission:atomic};},async request(body,p){requests.push(structuredClone(body));const result=await host.request(body,p);if(lost){lost=false;throw new RelayError('NETWORK_UNAVAILABLE','reply lost',{retryable:true});}return result;}};
  const make=()=>createOnlineGameClient({locks,store,transport,auth:{identity:async()=>({user:{id:'alice'}}),savedIdentity:()=>({user:{id:'alice'}})}});
  await assert.rejects(make().execute('create',{name:'Alice'},{botBudget:0}));const original=requests[0];atomic=true;await make().refresh({botBudget:0});
  const retried=requests.find((r,i)=>i>0&&r.mutationId===original.mutationId);assert.deepEqual(retried,original);assert.equal(Object.keys((await hostStore.load('alice','@host-authority')).authority.channels).length,1);
 }
});
