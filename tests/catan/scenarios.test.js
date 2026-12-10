import test from 'node:test';
import assert from 'node:assert/strict';
import {generateScenario,validateScenario,scenarioTiles} from '../../play/catan/rules/scenarios.js';
import {generateBeginnerBoard} from '../../play/catan/rules/model.js';
import {createEntropy} from '../../play/catan/entropy.js';
import {createCatanModule,catanConfig} from '../../play/catan/module.js';
import {eligibleActors,RESOURCES,botDecision} from '../../play/catan/rules/index.js';
import {template,validateProfile,decideWithMemory,hash} from '../../scripts/bots/profiles.mjs';
import {createRelayClient} from '../../play/relay/client.js';
import {createMemoryStore} from '../../play/relay/store.js';
import {fakeRelay,createLocks} from '../relay/fake-relay.js';
const module=createCatanModule('scenarios'),island=seed=>generateScenario('random-island',createEntropy({rngState:seed,idCounter:0},'layout',0).randomInt);
test('one thousand seeded random islands satisfy inventories, desert and non-adjacent red constraints',()=>{
 const seen=new Set();for(let seed=1;seed<=1000;seed++){const s=island(seed);validateScenario(s);assert.equal(s.ports.length,9);assert.equal(s.terrain.length,19);seen.add(hash(s));}assert.ok(seen.size>990);
 assert.deepEqual(island(37),island(37));assert.deepEqual(scenarioTiles(undefined),generateBeginnerBoard());assert.equal(generateScenario('classic',()=>assert.fail('Classic must not consume entropy')),undefined);assert.throws(()=>generateScenario('unknown',()=>0));
});
test('malformed or unsupported scenario recipes are rejected before initialization',()=>{
 const s=island(37);for(const patch of [{version:2},{id:'harbormaster'},{terrain:s.terrain.slice(1)},{numbers:s.numbers.map(()=>6)},{ports:Array(9).fill('ore')},{extra:1}])assert.throws(()=>validateScenario({...s,...patch}));
 const bad=structuredClone(s),red=bad.numbers.findIndex(n=>n===6),tiles=scenarioTiles(s),near=tiles.findIndex((t,i)=>i!==red&&t.number&&![6,8].includes(t.number)&&Math.max(Math.abs(t.coord.q-tiles[red].coord.q),Math.abs(t.coord.r-tiles[red].coord.r),Math.abs(t.coord.q+t.coord.r-tiles[red].coord.q-tiles[red].coord.r))===1);
 const other=bad.numbers.findIndex((n,i)=>i!==red&&[6,8].includes(n));[bad.numbers[near],bad.numbers[other]]=[bad.numbers[other],bad.numbers[near]];assert.throws(()=>validateScenario(bad),/adjacent/);
 const humans=[{id:'a',name:'A'}];assert.throws(()=>module.initialize({...catanConfig(humans,{seed:37}),scenario:{...s,version:2}},{gameId:'bad'}));
});
test('explicit recipe initializes identically, uses the desert robber and actual randomized port endpoints',()=>{
 const scenario=island(91),config=catanConfig([{id:'a',name:'A'}],{seed:37,scenario}),before=structuredClone(config),a=module.initialize(config,{gameId:'same'}),b=module.initialize(JSON.parse(JSON.stringify(config)),{gameId:'same'});assert.deepEqual(a,b);assert.deepEqual(config,before);assert.equal(a.snapshot.state.game.settings.map,'random-island');assert.deepEqual(a.snapshot.state.board.robberLocation,a.snapshot.state.board.tiles.find(t=>t.terrain==='desert').coord);
 const classic=module.initialize(catanConfig([{id:'a',name:'A'}],{seed:37}),{gameId:'same'});for(const [i,p]of a.snapshot.state.board.ports.entries()){assert.deepEqual(p.vertices,classic.snapshot.state.board.ports[i].vertices);assert.equal(p.type,scenario.ports[i]);assert.equal(p.ratio,p.type==='generic'?3:2);}
});
test('online lobby and begin carry the same explicit recipe and restore without regeneration',async()=>{
 const server=fakeRelay(),store=createMemoryStore(),locks=createLocks(),config=catanConfig([{id:'alice',name:'A'},{id:'bob',name:'B'}],{seed:37,scenario:island(37)});let n=0;
 const client=principalId=>createRelayClient({principalId,...server,creatorId:'alice',module,store,locks,id:()=>`scenario-${++n}`,transport:server.transport()}),a=client('alice'),b=client('bob');await a.configure({seed:37,level:'standard',playerCount:3,scenario:config.scenario});await a.begin(config);const aa=await a.sync(),bb=await b.sync();assert.equal(aa.game.hash,bb.game.hash);assert.deepEqual(bb.lobby.scenario,config.scenario);assert.deepEqual((await client('bob').sync()).game.state.snapshot.state.board,aa.game.state.snapshot.state.board);assert.ok(JSON.stringify(server.messages.find(m=>m.message.type==='game.begin').message.payload).length<8192);
});
test('random Solo saves its chosen island across reopening',async()=>{
 const {createLocalClient}=await import('../../play/local/client.js');let data={schemaVersion:1,local:false,current:null,games:{}};const storage={load:async()=>structuredClone(data),save:async d=>{data=structuredClone(d);}},options={storage,locks:createLocks(),seed:()=>37,id:()=> 'saved-random'};let c=createLocalClient(options),p=await c.execute('create',{name:'Solo',scenario:'random-island'},{botBudget:0});const board=structuredClone(p.view.state.board);assert.equal((await c.games())[0].scenario,'Random Island');c=createLocalClient(options);assert.deepEqual((await c.inspect()).packet.view.state.board,board);
});
test('Standard and Planner finish random-island games for three and four seats with conserved resources',{timeout:120000},()=>{
 for(const count of [3,4])for(const version of ['heuristic-1.1.0','development-investment-0.1.0','strategic-planner-0.1.0']){
  const profile=validateProfile(template('scenario-test',version)),people=Array.from({length:count},(_,i)=>({id:'p'+i,name:'Seat '+i})),memory=new Map();let state=module.initialize(catanConfig(people,{seed:91,playerCount:count,scenario:island(count*37)}),{gameId:'random-'+count+'-'+version}),steps=0;
  while(state.snapshot.state.game.phase!=='ended'&&steps++<2500){const actor=eligibleActors(state.snapshot)[0],d=decideWithMemory(module.view(state,actor),profile,37,memory.get(actor)||null);state=module.apply(state,actor,{actor,action:d.action},{},{coordinatorId:'p0'});if(d.memory)memory.set(actor,d.memory);for(const r of RESOURCES)assert.equal(state.snapshot.state.game.bank[r]+state.snapshot.state.players.players.reduce((n,p)=>n+p.resources[r],0),19);}
  assert.equal(state.snapshot.state.game.phase,'ended',count+' '+version);assert.ok(steps<2500);
 }
});

test('online creation persists the generated recipe before network mutation and retries reuse it',async()=>{
 const {createOnlineGameClient}=await import('../../play/relay/game-client.js'),previous=Object.getOwnPropertyDescriptor(globalThis,'navigator');Object.defineProperty(globalThis,'navigator',{configurable:true,value:{locks:createLocks()}});
 try{const server=fakeRelay(),store=createMemoryStore(),auth={savedIdentity:()=>({user:{id:'alice'}}),identity:async()=>({user:{id:'alice'}})},client=()=>createOnlineGameClient({auth,store,transport:server.transport()});server.loseResponse();await assert.rejects(client().execute('create',{name:'Alice',scenario:'random-island',playerCount:4}),e=>e.retryable);const pending=await store.load('alice','@index'),recipe=structuredClone(pending.intent.lobbyScenario);validateScenario(recipe);const c=client(),waiting=await c.refresh({botBudget:0});assert.equal(waiting.lobby.scenario,'Random Island');assert.deepEqual((await store.load('alice','channel')).lobby.scenario,recipe);const started=await c.execute('start',{roomId:'channel'},{botBudget:0});assert.equal(started.view.seats.length,4);assert.deepEqual(started.view.state.board.tiles.map(t=>t.terrain),recipe.terrain);assert.deepEqual(started.view.state.board.tiles.map(t=>t.number),recipe.numbers);
 }finally{if(previous)Object.defineProperty(globalThis,'navigator',previous);else delete globalThis.navigator;}
});

test('Island Voyage replays setup and full games with ship inventories and public bonuses', {timeout:30000}, async()=>{
 const {edgeKey,getHexEdges}=await import('../../play/catan/rules/geometry.js');
 const scenario=generateScenario('island-voyage',()=>assert.fail('The fixed map must not draw entropy'));
 for(const playerCount of [3,4]){
  const people=Array.from({length:playerCount},(_,i)=>({id:'p'+i,name:'Seat '+i}));
  const config=catanConfig(people,{seed:7,scenario,playerCount});
  let state=module.initialize(config,{gameId:'voyage-'+playerCount}),copy=structuredClone(state),moves=0;
  let builtShip=false;
  while(state.snapshot.state.game.phase!=='ended'&&moves++<1500){
   const actor=eligibleActors(state.snapshot)[0],view=module.view(state,actor);
   const action=botDecision(view,'standard');
   builtShip ||= action.type==='BUILD_SHIP';
   if(action.type==='MOVE_PIRATE')assert.ok(view.state.board.tiles.some(t=>t.terrain==='water'&&t.coord.q===action.hex.q&&t.coord.r===action.hex.r));
   const command={actor,action};
   state=module.apply(state,actor,command,{},{coordinatorId:'p0'});
   copy=module.apply(copy,actor,structuredClone(command),{},{coordinatorId:'p0'});
   const board=state.snapshot.state.board,players=state.snapshot.state.players.players;
   assert.equal(new Set(board.roads.map(r=>edgeKey(r.edge))).size,board.roads.length);
   for(const resource of RESOURCES)assert.equal(state.snapshot.state.game.bank[resource]+players.reduce((n,p)=>n+p.resources[resource],0),19);
   for(const p of players)assert.equal(p.shipsRemaining+board.roads.filter(r=>r.type==='ship'&&r.playerId===p.id).length,15);
   if(board.pirateLocation&&action.type==='BUILD_SHIP')assert.ok(!getHexEdges(board.pirateLocation).some(edge=>edgeKey(edge)===edgeKey(action.edge)));
  }
  assert.equal(state.snapshot.state.game.phase,'ended');
  assert.deepEqual(copy,state);
  assert.ok(builtShip);
  assert.ok(state.snapshot.state.players.players.some(p=>p.islandBonus===2));
 }
});

test('road and ship segments join at an owned building and an open ship can move once', async()=>{
 const {roadLength}=await import('../../play/catan/rules/scoring.js');
 const {validShips,shipMoves}=await import('../../play/catan/rules/islands.js');
 const {getEdgeVertices,getVertexEdges,vertexKey,edgeKey,getHexEdges}=await import('../../play/catan/rules/geometry.js');
 const config=catanConfig([{id:'a',name:'A'}],{seed:7,scenario:{id:'island-voyage',version:1}});
 const state=module.initialize(config,{gameId:'moves'}),snapshot=state.snapshot,s=snapshot.state;
 const coast=s.board.ports[0].vertices.find(v=>getVertexEdges(v).some(edge=>s.board.tiles.some(t=>t.terrain==='water'&&getHexEdges(t.coord).some(e=>edgeKey(e)===edgeKey(edge)))));
 const conditions=new Set(s.board.tiles.filter(t=>t.terrain!=='water').flatMap(t=>getHexEdges(t.coord)).map(edgeKey));
 const settlement={type:'settlement',playerId:'a',vertex:coast};
 s.game.phase='main';s.game.setupState=null;s.game.turn=2;s.game.currentPlayerId='a';
 s.board.buildings=[settlement];
 const ship=validShips(s,'a')[0],road=getVertexEdges(coast).find(edge=>edgeKey(edge)!==edgeKey(ship)&&conditions.has(edgeKey(edge)));
 const vessel={type:'ship',playerId:'a',edge:ship,builtTurn:1};
 s.board.roads=[{type:'road',playerId:'a',edge:road},vessel];
 assert.equal(roadLength(s,'a'),2);
 s.board.buildings=[];
 assert.equal(roadLength(s,'a'),1);
 s.board.buildings=[settlement];
 assert.ok(getEdgeVertices(ship).some(v=>vertexKey(v)===vertexKey(coast)));
 const choice=shipMoves(s,'a')[0];
 assert.ok(choice);
 const moved=module.apply(state,'a',{actor:'a',action:choice},{},{coordinatorId:'a'});
 assert.equal(moved.snapshot.state.game.shipMoved,true);
 assert.deepEqual(shipMoves(moved.snapshot.state,'a'),[]);
 const water=s.board.tiles.find(t=>t.terrain==='water'&&getHexEdges(t.coord).some(e=>edgeKey(e)===edgeKey(ship)));
 const opponent=s.players.players.find(p=>p.id!=='a');
 opponent.resources.wool=1;
 s.game.phase='robber-move';s.game.currentPlayerId=opponent.id;
 s.players.players.find(p=>p.id==='a').resources.brick=1;
 const pirated=module.apply(state,'a',{actor:opponent.id,action:{type:'MOVE_PIRATE',hex:water.coord}},{},{coordinatorId:'a'});
 assert.deepEqual(module.view(pirated,opponent.id).choices,[{type:'STEAL_RESOURCE',victimId:'a'}]);
 const stolen=module.apply(pirated,'a',{actor:opponent.id,action:{type:'STEAL_RESOURCE',victimId:'a'}},{},{coordinatorId:'a'});
 assert.equal(stolen.snapshot.state.players.players.find(p=>p.id===opponent.id).resources.brick,1);
 s.game.phase='main';s.game.currentPlayerId='a';
 s.board.pirateLocation=water.coord;
 assert.deepEqual(shipMoves(s,'a'),[]);
 s.board.pirateLocation=null;
 vessel.builtTurn=2;
 assert.deepEqual(shipMoves(s,'a'),[]);
});

test('Island Voyage online host and guest replay a starting ship and reopen with the same board hash',async()=>{
 const server=fakeRelay(),store=createMemoryStore(),locks=createLocks();
 const config=catanConfig([{id:'alice',name:'Alice'},{id:'bob',name:'Bob'},{id:'carol',name:'Carol'}],{seed:7,scenario:{id:'island-voyage',version:1}});
 const client=principalId=>createRelayClient({principalId,...server,creatorId:'alice',module,store,locks,transport:server.transport()});
 const a=client('alice');
 await a.configure({seed:7,level:'standard',playerCount:3,scenario:config.scenario});
 await a.begin(config);
 const initial=await a.sync(),active=initial.game.state.snapshot.state.game.currentPlayerId,c=client(active);
 const view=module.view(initial.game.state,active);
 const coastal=view.choices.find(action=>{
  const candidate=module.apply(initial.game.state,active,{actor:active,action},{},{coordinatorId:'alice'});
  return module.view(candidate,active).choices.some(route=>route.type==='PLACE_SHIP');
 });
 await c.command({actor:active,action:coastal});
 const placed=await c.sync();
 const ship=module.view(placed.game.state,active).choices.find(action=>action.type==='PLACE_SHIP');
 await c.command({actor:active,action:ship});
 const host=await a.sync(),guest=await client('bob').sync();
 assert.equal(guest.game.hash,host.game.hash);
 assert.equal(guest.game.state.snapshot.state.board.roads[0].type,'ship');
 assert.deepEqual(guest.lobby.scenario,config.scenario);
});

test('Island Voyage bots keep their cards when a paid road cannot expand or claim an award',()=>{
 const config=catanConfig([{id:'a',name:'A'}],{seed:7,scenario:{id:'island-voyage',version:1}});
 let state=module.initialize(config,{gameId:'save-for-ships'});
 while(state.snapshot.state.game.phase.startsWith('setup-')){
  const actor=eligibleActors(state.snapshot)[0];
  const action=module.view(state,actor).choices.find(choice=>choice.type!=='PLACE_SHIP');
  state=module.apply(state,'a',{actor,action},{},{coordinatorId:'a'});
 }
 const board=state.snapshot.state,player=board.players.players.find(p=>p.id==='a');
 board.game.phase='main';
 board.game.currentPlayerId='a';
 board.game.longestRoad={playerId:'a',value:5};
 player.settlementsRemaining=0;
 Object.assign(player.resources,{brick:1,lumber:1,wool:0,ore:0,grain:0});
 const view=module.view(state,'a');
 assert.ok(view.choices.some(c=>c.type==='BUILD_ROAD'));
 assert.notEqual(botDecision(view,'standard').type,'BUILD_ROAD');
});

test('random Island Voyage preserves the archipelago and replicates its generated recipe',async()=>{
 const id='island-voyage-random',fixed=scenarioTiles({id:'island-voyage',version:1}),layouts=new Set();
 const create=seed=>generateScenario(id,createEntropy({rngState:seed,idCounter:0},'voyage-layout',0).randomInt);
 for(let seed=1;seed<=32;seed++){
  const recipe=create(seed),tiles=scenarioTiles(recipe);
  assert.deepEqual(tiles.map(t=>t.coord),fixed.map(t=>t.coord));
  assert.deepEqual(tiles.filter(t=>t.terrain==='water'),fixed.filter(t=>t.terrain==='water'));
  layouts.add(hash(recipe));
 }
 assert.equal(layouts.size,32);
 const recipe=create(13);
 assert.deepEqual(recipe,create(13));
 const altered=structuredClone(recipe);
 [altered.numbers[0],altered.numbers[19]]=[altered.numbers[19],altered.numbers[0]];
 if(hash(recipe)!==hash(altered))assert.throws(()=>validateScenario(altered));
 const config=catanConfig([{id:'alice',name:'A'},{id:'bob',name:'B'}],{seed:37,scenario:recipe});
 const server=fakeRelay(),store=createMemoryStore(),locks=createLocks();
 const client=principalId=>createRelayClient({principalId,...server,creatorId:'alice',module,store,locks,transport:server.transport()});
 const a=client('alice');
 await a.configure({seed:37,level:'standard',playerCount:3,scenario:recipe});
 await a.begin(config);
 const host=await a.sync(),guest=await client('bob').sync();
 assert.deepEqual(guest.lobby.scenario,recipe);
 assert.equal(guest.game.hash,host.game.hash);
 assert.equal(guest.game.state.snapshot.state.game.settings.victoryPoints,12);
 assert.ok(guest.game.state.snapshot.state.players.players.every(p=>p.shipsRemaining===15));
});
