import test from 'node:test';
import assert from 'node:assert/strict';
import {createHostAuthority} from '../../play/network/host.js';
import {createPeerTransport,serveHost} from '../../play/network/peer.js';
import {createMemoryStore} from '../../play/relay/store.js';
import {createRelayClient} from '../../play/relay/client.js';
import {counterModule} from '../../play/relay/fixture.js';
import {pendingRequest} from '../../play/relay/protocol.js';
import {createLocks} from '../relay/fake-relay.js';
import {createSessionIdentity} from '../../play/identity/provider.js';
import {createGameSession} from '../../play/session-client.js';

// Authenticated in-process link double; no claim of Bluetooth or CLASP authentication.
function network(){
 const endpoints=new Map();let drop=false;
 return {dropReply(){drop=true;},link(id){if(endpoints.has(id))return endpoints.get(id);const listeners=new Set();const link={authenticated:true,subscribe(f){listeners.add(f);return ()=>listeners.delete(f);},async send(to,payload){if(drop&&payload.kind==='reply'){drop=false;return;}for(const f of endpoints.get(to)?.listeners||[])queueMicrotask(()=>f({from:id,payload:structuredClone(payload)}));},listeners};endpoints.set(id,link);return link;}};
}
let serial=0;const id=()=>`id-${++serial}`,request=(op,fields={})=>pendingRequest(op,fields,{id});
async function harness(){const net=network(),hostStore=createMemoryStore(),locks=createLocks();let authority=createHostAuthority({hostId:'alice',store:hostStore,locks,id});let off=serveHost({link:net.link('alice'),hostId:'alice',authority});const clients=[];const transport=p=>{const t=createPeerTransport({link:net.link(p),hostId:'alice',principalId:p,timeoutMs:30,id});clients.push(t);return t;};const a=transport('alice'),b=transport('bob');const created=await a.request(request('channel.create'),'alice');const channelId=created.result.channelId;await b.request(request('channel.join',{inviteToken:created.result.inviteToken}),'bob');return {net,hostStore,locks,a,b,channelId,transport,restart(){off();authority=createHostAuthority({hostId:'alice',store:hostStore,locks,id});off=serveHost({link:net.link('alice'),hostId:'alice',authority});},close(){off();clients.forEach(t=>t.close());}};}

test('client host orders concurrent appends and persists receipts across restart',async()=>{
 const h=await harness();try{const message={schema:'test/1',type:'move',payload:{n:1}},a=request('message.append',{channelId:h.channelId,expectedSequence:0,message}),b=request('message.append',{channelId:h.channelId,expectedSequence:0,message});const result=await Promise.allSettled([h.a.request(a,'alice'),h.b.request(b,'bob')]);assert.equal(result.filter(r=>r.status==='fulfilled').length,1);assert.equal(result.find(r=>r.status==='rejected').reason.code,'sequence_conflict');h.restart();const repeat=await h.a.request(a,'alice');assert.equal(repeat.receipt.duplicate,true);assert.equal(repeat.receipt.sequence,1);await assert.rejects(h.a.request({...a,message:{...message,payload:{n:2}}},'alice'),e=>e.code==='mutation_id_conflict');}finally{h.close();}
});
test('two existing replicas converge over peer RPC with a lost ACK, retry, and host restart',async()=>{
 const h=await harness(),store=createMemoryStore(),module=counterModule('fixture-artifact');const replica=(p,t)=>createRelayClient({principalId:p,creatorId:'alice',members:['alice','bob'],channelId:h.channelId,module,store,transport:t,locks:h.locks,id});try{const a=replica('alice',h.a),b=replica('bob',h.b);await a.begin({start:0});await b.sync();
 // Exercise the replica outbox, not only the raw request client. Lose the append reply.
 const original=h.a.request.bind(h.a);h.a.request=(body,p)=>{if(body.op==='message.append')h.net.dropReply();return original(body,p);};await assert.rejects(a.command({type:'ADD',amount:3}),e=>e.retryable);h.a.request=original;const pending=structuredClone((await a.state()).outbox[0].request);assert(pending);h.restart();const after=await replica('alice',h.a).sync();const peer=await b.sync();assert.equal(after.game.state.value,3);assert.equal(after.game.hash,peer.game.hash);assert.equal(after.outbox.length,0);assert.equal((await h.a.request(pending,'alice')).receipt.duplicate,true);
 }finally{h.close();}
});
test('host storage failure never yields a stored receipt or consumes the mutation',async()=>{
 const store=createMemoryStore(),save=store.save;let fails=true;store.save=async r=>{if(fails)throw Error('disk full');return save(r);};const authority=createHostAuthority({hostId:'alice',store,locks:createLocks(),id}),body=request('channel.create');await assert.rejects(authority.request(body,'alice'),/disk full/);fails=false;const result=await authority.request(body,'alice');assert.equal(result.receipt.duplicate,false);
});
test('peer transport rejects unsigned links, wrong callers and forged replies',async()=>{
 assert.throws(()=>createPeerTransport({link:{authenticated:false},principalId:'alice',hostId:'host'}));const net=network(),link=net.link('bob'),t=createPeerTransport({link,principalId:'bob',hostId:'alice',timeoutMs:20,id:()=> 'rpc'});try{assert.throws(()=>t.request({},'mallory'),e=>e.code==='AUTH_REQUIRED');const pending=t.request({protocolVersion:1,op:'capabilities'},'bob');await net.link('mallory').send('bob',{schema:'game-shelf/rpc/1',kind:'reply',id:'rpc',to:'bob',packet:{evil:true}});await assert.rejects(pending,e=>e.code==='NETWORK_UNAVAILABLE');}finally{t.close();}
});
test('identity adapter uses stable neutral profiles and refuses an account change during auth',async()=>{
 let profile={id:'key:alice',name:'Alice'},sessionProfile=profile;const provider={profile:()=>profile,authenticate:async()=>({profile:sessionProfile,credentials:{access_token:'fixture'}})},adapter=createSessionIdentity(provider);assert.equal(adapter.savedIdentity().user.id,'key:alice');assert.equal((await adapter.identity()).access_token,'fixture');sessionProfile={id:'key:bob',name:'Bob'};await assert.rejects(adapter.identity(),e=>e.code==='AUTH_CHANGED');assert.equal(adapter.savedIdentity().user.id,'key:alice');
});
test('session accepts an offline identity and transport without Google metadata',async()=>{
 let args;const identity={profile:()=>({id:'key:alice',name:'Captain Alice'})},online={capabilities:{requiresInternet:false},execute:async(op,a)=>{args=a;return {ok:true};}},local={isLocal:()=>false,selectOnline:async()=>{}},client=createGameSession({identity,online,local,statistics:{}});await client.execute('create',{name:'untrusted name'});assert.equal(args.name,'Captain Alice');assert.equal(client.capabilities.requiresInternet,false);
});
test('closing a transport rejects an in-flight call so its owning outbox can retry',async()=>{
 const net=network(),t=createPeerTransport({link:net.link('bob'),principalId:'bob',hostId:'alice'});const pending=t.request({protocolVersion:1,op:'capabilities'},'bob');t.close();await assert.rejects(pending,e=>e.retryable);assert.throws(()=>t.request({},'bob'),e=>e.code==='TRANSPORT_CLOSED');
});

test('real Catan lobby and start work with neutral identities over the client host',async()=>{
 const {createOnlineGameClient}=await import('../../play/relay/game-client.js');
 const net=network(),locks=createLocks(),hostStore=createMemoryStore(),authority=createHostAuthority({hostId:'alice',store:hostStore,locks,id});
 const stop=serveHost({link:net.link('alice'),hostId:'alice',authority}),transports=[];
 const make=p=>{const transport=createPeerTransport({link:net.link(p),hostId:'alice',principalId:p,timeoutMs:1000,id});transports.push(transport);return createOnlineGameClient({locks,store:createMemoryStore(),transport,auth:createSessionIdentity({profile:()=>({id:p,name:p}),authenticate:async()=>({profile:{id:p,name:p}})})});};
 try{const a=make('alice'),b=make('bob'),created=await a.execute('create',{name:'Alice',playerCount:3});assert.equal(created.status,'waiting');await b.execute('join',{name:'Bob',inviteToken:created.inviteToken});const started=await a.execute('start',{roomId:created.roomId});assert.equal(started.status,'playing');assert.equal(started.members.filter(s=>s.kind==='human').length,2);assert.deepEqual((await b.refresh()).members,started.members);assert.equal(a.capabilities.requiresInternet,false);}finally{stop();transports.forEach(t=>t.close());}
});
