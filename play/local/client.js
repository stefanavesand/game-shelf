import {ISLAND_HARD_MODEL} from '../catan/rules/island-hard.js';
import {isIslandVoyage} from '../catan/rules/islands.js';
import {decideRoadPlan} from '../bots/road-plan.js';
import {botDecision as legacyBotDecision} from '../catan/rules/index.js';
import {botOfferCancellation,eligibleTradeBot} from '../bots/trade-timing.js';
import {observeThefts,privateThefts} from '../core/private-events.js';
import {scenarioName} from '../catan/rules/scenarios.js';
import {makeScenario} from '../core/scenario.js';
import {randomEffects} from '../core/random-effects.js';
import {createPlannerRunner} from '../bots/client.js';
import {EXPERIMENTAL_SOLO,GOAL_RANKER_MODEL,ROAD_PLAN_MODEL,botModelLabel,soloModelForLevel,experimentalAction} from '../bots/experimental/policy.js';
import {PLANNER_POLICY,supportedPolicy} from '../bots/contract.js';
import {createCatanModule,catanConfig} from '../catan/module.js';
import {CATAN_ARTIFACT} from '../catan/artifact.js';
import {digest,clone} from '../relay/protocol.js';
import {RuleRejection} from '../relay/replica.js';
import {PlayError,locked} from '../core/errors.js';
// Older Experimental saves used the learned policy for every bot.
function experimentalSeats(game){
 return botModelLabel(game.experimentalBot)
   ?game.experimentalSeats??game.state.snapshot.seats.filter(seat=>seat.kind==='bot').map(seat=>seat.id)
   :[];
}
const module=createCatanModule(CATAN_ARTIFACT.compatibilityId),blank=()=>({schemaVersion:1,local:false,current:null,games:{}});
export function createLocalStorage({indexedDB=globalThis.indexedDB,owner=()=>null}={}){
 let database;
 const failure=()=>new PlayError('STORAGE_FAILURE','Local storage is unavailable. No new move was saved.');
 async function db(){if(!database)database=new Promise((resolve,reject)=>{const r=indexedDB.open('game-shelf-solo-v1',1);r.onupgradeneeded=()=>r.result.createObjectStore('records');r.onerror=r.onblocked=()=>reject(failure());r.onsuccess=()=>{r.result.onversionchange=()=>{r.result.close();database=null;};resolve(r.result);};});return database;}
 async function record(value){try{const d=await db();return await new Promise((resolve,reject)=>{const tx=d.transaction('records',value?'readwrite':'readonly'),s=tx.objectStore('records'),r=value?s.put(value,'account:'+owner()):s.get('account:'+owner());let result;r.onsuccess=()=>{result=r.result;};tx.oncomplete=()=>resolve(value??result??blank());tx.onabort=tx.onerror=()=>reject(failure());});}catch{throw failure();}}
 return {load:()=>record(),save:value=>record(clone(value))};
}
export function createLocalClient({planner=createPlannerRunner(),storage=createLocalStorage(),locks=globalThis.navigator?.locks,id=()=>crypto.randomUUID(),effects=randomEffects,now=Date.now,seed=()=>{const n=new Uint32Array(1);do{crypto.getRandomValues(n);}while(!n[0]);return n[0];}}={}){
 const lock=work=>locked('game-shelf-local-solo',work,locks);let local=false;
 async function load(){const lib=await storage.load();if(lib.schemaVersion!==1)throw new PlayError('UNSUPPORTED_VERSION','This local save needs a compatible app.');local=lib.local;return lib;}
 async function verify(game){if((game.botPolicy!==undefined||game.botMemory!==undefined)&&(!supportedPolicy(game.botPolicy)||await digest(game.botMemory||{})!==game.botMemoryHash))throw new PlayError('UNSUPPORTED_VERSION','This saved bot plan needs its original policy. The last saved move is preserved.');if(game.artifact!==CATAN_ARTIFACT.compatibilityId)throw new PlayError('UNSUPPORTED_VERSION','This game needs its original engine version.');if(await digest(game.state)!==game.hash)throw new PlayError('STORAGE_FAILURE','The saved game failed its integrity check.');}
 async function commit(lib,game,next,memory,goalTrial){if(goalTrial)game.goalTrial=goalTrial;if(next.snapshot.history.at(-1)?.message==='steal resource')game.privateEvents=observeThefts(game.privateEvents,module.view(game.state,'p1'),module.view(next,'p1'));game.lastPlayedAt=now();game.state=next;game.hash=await digest(next);if(memory){game.botMemory=memory;game.botMemoryHash=await digest(memory);}await storage.save(lib);}
 async function bots(lib,game,options={}){
   const {botBudget=8,expireOfferId,tradeActor,tradeOfferId}=options;
   if(expireOfferId){
    const command=botOfferCancellation(game.state.snapshot,expireOfferId);
    if(command)await commit(lib,game,module.apply(game.state,'p1',command,{}, {coordinatorId:'p1'}));
    return;
   }
   for(let i=0;i<Math.min(8,botBudget);i++){
   const actor=tradeActor?(eligibleTradeBot(game.state.snapshot,tradeActor,tradeOfferId)?tradeActor:null):module.botActor(game.state);if(!actor)return;let command={actor},memories,goalTrial,roadTrial;
   if(!game.botPolicy&&tradeActor)command={actor,action:legacyBotDecision(module.view(game.state,actor),game.state.snapshot.seats.find(seat=>seat.id===actor).level)};
   const hard=game.hardModel===ROAD_PLAN_MODEL;
   if(isIslandVoyage(game.state.snapshot.state)){
    const bot=game.state.snapshot.seats.find(seat=>seat.id===actor);
    command={actor,action:legacyBotDecision(module.view(game.state,actor),bot.level,game.hardModel)};
   }else if(hard){
    const view=module.view(game.state,actor);
    let result;
    try{result=await decideRoadPlan(planner,view,game.botMemory?.[actor]||null,game.roadTrials?.[actor],
      action=>module.apply(game.state,'p1',{actor,action},{},{coordinatorId:'p1'}));}
    catch(error){throw new PlayError('BOT_FAILURE',error.message);}
    command={actor,action:result.action};memories={...game.botMemory,[actor]:result.memory};
    if(result.roadTrial)game.roadTrials={...game.roadTrials,[actor]:result.roadTrial};
   }else if(game.botPolicy){
    const view=module.view(game.state,actor);
    const model=experimentalSeats(game).includes(actor)?game.experimentalBot:null;
    goalTrial=model===GOAL_RANKER_MODEL?{used:false,remaining:0,...game.goalTrial}:null;
    roadTrial=model===ROAD_PLAN_MODEL?{used:false,remaining:0,roadsBuilt:0,...game.goalTrial}:null;
    const goalRequest=goalTrial&&(!goalTrial.used||goalTrial.remaining>0)
      ?{key:goalTrial.remaining>0?goalTrial.key:null}:model!==null&&model!==EXPERIMENTAL_SOLO;
    let result;
    try{result=await planner.decide(view,game.botMemory?.[actor]||null,game.botPolicy,goalRequest);}catch(error){throw new PlayError('BOT_FAILURE',error.message);}
    const action=model
      ?await experimentalAction(view,result.action,proposal=>module.apply(game.state,'p1',{actor,action:proposal},{},{coordinatorId:'p1'}),{model,goal:result.goal,goalChoices:result.goalChoices,goalTrial,roadTrial})
      :result.action;
    command={actor,action};memories={...game.botMemory,[actor]:result.memory};
   }
   await commit(lib,game,module.apply(game.state,'p1',command,effects(game.state,command), {coordinatorId:'p1'}),memories,goalTrial??roadTrial);}}
 function packet(game){const s=game.state.snapshot;return {ok:true,apiVersion:1,roomId:s.id,you:'p1',status:s.state.game.phase==='ended'?'ended':'playing',revision:s.revision,members:s.seats,view:(v=>({...v,privateThefts:privateThefts(v,game.privateEvents)}))(module.view(game.state,'p1')),local:true,botTradeCoordinator:true,botPolicy:game.botPolicy||null,...(game.experimentalBot?{experimentalBot:game.experimentalBot,experimentalSeats:experimentalSeats(game)}:{}),botWorkPending:module.hasBotWork(game.state)};}
 return {
  isLocal:()=>local,
  selectOnline:()=>lock(async()=>{const lib=await load();lib.local=false;await storage.save(lib);local=false;}),
  inspect:()=>lock(async()=>{const lib=await load(),g=lib.games[lib.current];if(local&&g)await verify(g);return {state:{schemaVersion:1,roomId:local?lib.current:null,pending:null,persistent:lib.persistent},principalId:'local',packet:local&&g?packet(g):null};}),
  games:(artifact=CATAN_ARTIFACT.compatibilityId)=>lock(async()=>Object.entries((await load()).games).filter(([,g])=>!g.abandoned).map(([roomId,g])=>{
   const snapshot=g.state?.snapshot,seats=Array.isArray(snapshot?.seats)?snapshot.seats:[],compatible=g.artifact===artifact&&supportedPolicy(g.botPolicy);
   return {roomId,status:snapshot?.state?.game?.phase==='ended'?'ended':'playing',players:seats.map(s=>s.name),mode:'solo',lastPlayedAt:g.lastPlayedAt||0,scenario:compatible?scenarioName(snapshot?.state):null,playerCount:seats.length,experimentalBot:g.experimentalBot,botLevel:botModelLabel(g.experimentalBot)?(g.experimentalSeats?'mixed':'experimental'):seats.find(s=>s.kind==='bot')?.level,local:true,compatible};
  })),
  resume:(roomId,options={})=>lock(async()=>{const lib=await load(),g=lib.games[roomId];if(!g||g.abandoned)return null;await verify(g);g.lastPlayedAt=now();lib.current=roomId;lib.local=true;await storage.save(lib);local=true;await bots(lib,g,options);return packet(g);}),
  refresh:(options={})=>lock(async()=>{const lib=await load(),g=lib.games[lib.current];if(!local||!g)return null;await verify(g);await bots(lib,g,options);return packet(g);}),
  execute:(op,args={},options={})=>lock(async()=>{
   const lib=await load();
   if(op==='create'){
    const experimental=soloModelForLevel(args.botLevel),mixed=experimental!==null&&experimental!==EXPERIMENTAL_SOLO;
    const roomId=id(),config=catanConfig([{id:'p1',name:(args.name||'Player').slice(0,30)}],{solo:true,level:experimental?'standard':args.botLevel||'standard',seed:seed(),diceMode:'host-random-v1',scenario:makeScenario(args.scenario||'classic'),friendlyRobber:args.friendlyRobber??true,playerCount:args.playerCount??3}),state=module.initialize(config,{gameId:roomId});
    try{lib.persistent=globalThis.navigator?.storage?.persist?await navigator.storage.persist():false;}catch{lib.persistent=false;}
    const roster=state.snapshot.seats.filter(seat=>seat.kind==='bot');
    const experimentalSeat=mixed?roster[config.seed%roster.length].id:null;
    const g={lastPlayedAt:now(),artifact:CATAN_ARTIFACT.compatibilityId,state,hash:await digest(state),botPolicy:PLANNER_POLICY,botMemory:{},botMemoryHash:await digest({}),...(args.botLevel==='hard'?{hardModel:isIslandVoyage(state.snapshot.state)?ISLAND_HARD_MODEL:ROAD_PLAN_MODEL}:{}),...(experimental?{experimentalBot:experimental,...(mixed?{experimentalSeats:[experimentalSeat]}:{})}:{})};lib.games[roomId]=g;lib.current=roomId;lib.local=true;await storage.save(lib);local=true;await bots(lib,g,options);return packet(g);
   }
   const g=lib.games[lib.current];if(!g||args.roomId!==lib.current)throw new PlayError('PROTOCOL_ERROR','Choose a saved local game.');await verify(g);
   if(args.expectedRevision!==g.state.snapshot.revision)return {ok:false,apiVersion:1,error:{code:'revision_conflict',message:'The game changed. Review your action again.'}};
   let next;try{next=module.apply(g.state,'p1',{actor:'p1',action:args.action},effects(g.state,{actor:'p1',action:args.action}),{coordinatorId:'p1'});}catch(error){if(!(error instanceof RuleRejection))throw new PlayError('GAME_ERROR','The rule engine failed. The last saved move is preserved.');return {ok:false,apiVersion:1,error:{code:'rule_rejected',message:error.message}};}
   await commit(lib,g,next);await bots(lib,g,options);return packet(g);
  }),
  abandon:roomId=>lock(async()=>{const lib=await load(),g=lib.games[roomId];if(!g)throw new PlayError('PROTOCOL_ERROR','Choose a saved game.');g.abandoned=true;if(lib.current===roomId){lib.current=null;lib.local=false;}await storage.save(lib);local=lib.local;}),
  canUpdate:artifact=>lock(async()=>Object.values((await load()).games).every(g=>g.abandoned||g.state?.snapshot?.state?.game?.phase==='ended'||g.artifact===artifact))
 };
}
