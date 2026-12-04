// Experimental training adapter. No production app or authority changes.
import readline from 'node:readline';
import {readFileSync} from 'node:fs';
import {newCatan,applyCatan,catanView,eligibleActors,RESOURCES} from '../../play/catan/rules/index.js';
import {encode,FEATURE_SCHEMA,ECONOMIC_TYPES} from './features.js';
import {encodeGoal,GOAL_FEATURE_SCHEMA} from './goal-features.js';
import {winningBuild} from './winning-action.js';
import {score} from '../../play/catan/rules/scoring.js';
import {bankRate} from '../../play/catan/rules/board.js';
import {validSetupSettlements} from '../../play/catan/rules/setup.js';
import {vertexKey} from '../../play/catan/rules/geometry.js';
import {generateScenario} from '../../play/catan/rules/scenarios.js';
import {createEntropy} from '../../play/catan/entropy.js';
import {decideWithMemory,validateProfile,canonical} from '../../scripts/bots/profiles.mjs';
const profile=validateProfile(JSON.parse(readFileSync(new URL('../../experiments/bots/strategy-on.json',import.meta.url))));
const economic=new Set(ECONOMIC_TYPES);
let session,entropy,memory,learner,options,steps,pending,winningBuilds;
let diagnostics, settlementTarget;
function act(actor,action){
 session=applyCatan(session,actor,action,entropy);steps++;
 if(actor===learner&&action.type==='DISCARD_RESOURCES'){
  diagnostics.discards++;
  diagnostics.cardsDiscarded+=Object.values(action.resources).reduce((a,b)=>a+b,0);
 }
 if(action.type==='BUILD_SETTLEMENT'&&settlementTarget){
  if(actor!==learner&&!validSetupSettlements(session.state).some(v=>vertexKey(v)===settlementTarget)){
   diagnostics.contestedTargetsLost++;settlementTarget=null;
  }else if(actor===learner&&vertexKey(action.vertex)===settlementTarget)settlementTarget=null;
 }
 for(const r of RESOURCES){const values=[session.state.game.bank[r],...session.state.players.players.map(p=>p.resources[r])];if(values.some(n=>!Number.isInteger(n)||n<0)||values.reduce((a,b)=>a+b,0)!==19)throw Error('Resource conservation failure');}
}
function encodePosition(view,actions,goal){return options.featureSchema===GOAL_FEATURE_SCHEMA?encodeGoal(view,actions,goal):encode(view,actions);}
function advance(){
 pending=null;
 while(session.state.game.phase!=='ended'&&steps<options.maxActions){
  const actor=eligibleActors(session)[0];if(!actor)throw Error('No eligible actor');
  const view=catanView(session,actor);
  // Only projected observations reach a policy. Hidden hands/deck/entropy are excluded.
  const previous=memory.get(actor)||null;
  const d=decideWithMemory(view,profile,0,previous);
  if(actor===learner&&d.diagnostics?.selection){
   const goal=d.diagnostics.plan;
   if(previous?.goalKey&&previous.goalKey!==goal?.key){
    diagnostics.goalSwitches++;
    if(d.diagnostics.selection==='GOAL_UNAVAILABLE_WITHIN_BOUNDS')diagnostics.unavailableGoalSwitches++;
   }
   settlementTarget=goal?.kind==='settlement'?vertexKey(goal.vertex):null;
  }
  if(d.memory)memory.set(actor,d.memory);
  const win=options.guardedSeats.includes(Number(actor.slice(1)))&&winningBuild(view);
  if(win){if(actor===learner)winningBuilds++;act(actor,win);continue;}
  if((actor===learner||options.frozenSeats.includes(Number(actor.slice(1))))&&view.state.game.phase==='main'&&!view.offer&&economic.has(d.action.type)){
   const actions=view.choices.filter(a=>economic.has(a.type)&&
    (a.type!=='BANK_TRADE'||a.give.amount===bankRate(view.state,actor,a.give.resource)));
   let teacher=actions.findIndex(a=>canonical(a)===canonical(d.action));
   // Standard can propose an atomic multi-card trade absent from the unit-choice list.
   // Validate it without advancing authoritative entropy before adding the candidate.
   if(teacher<0){const probe=createEntropy(entropy.snapshot(),session.id,0);applyCatan(session,actor,d.action,probe);teacher=actions.length;actions.push(d.action);}
   const goal=d.diagnostics?.plan??null;
   pending={actor,actions,teacher,...(options.featureSchema===GOAL_FEATURE_SCHEMA?{goal}:{}),...encodePosition(view,actions,goal)};
   return report();
  }
  act(actor,d.action);
 }
 return report();
}
function report(){
 const terminated=session.state.game.phase==='ended',truncated=!terminated&&steps>=options.maxActions;
  return {done:terminated||truncated,terminated,truncated,reward:terminated?(session.state.game.winnerId===learner?1:-1):0,
  winner:session.state.game.winnerId,score:score(session.state,learner,true),steps,winningBuilds,turn:session.state.game.turn,
  ...(pending?{actor:pending.actor,obs:pending.obs,features:pending.features,teacher:pending.teacher,actions:pending.actions}:{}),
  ...(truncated?{bootstrapObs:encode(catanView(session,learner),[{type:'END_TURN'}]).obs}:{}),
  ...(terminated||truncated?{finalScores:session.state.game.finalScores,diagnostics:{...diagnostics,
   longestRoad:session.state.game.longestRoad?.playerId===learner,
   largestArmy:session.state.game.largestArmy?.playerId===learner}}:{})};
}
function reset(input){
 options={maxActions:2500,playerCount:3,seat:0,randomBoard:true,friendlyRobber:true,featureSchema:FEATURE_SCHEMA,frozenSeats:[],guardedSeats:[],...input};
 if(![FEATURE_SCHEMA,GOAL_FEATURE_SCHEMA].includes(options.featureSchema)||![3,4].includes(options.playerCount)||!Number.isInteger(options.seat)||options.seat<0||options.seat>=options.playerCount||!Number.isInteger(options.seed)||options.seed<1||options.seed>0xffffffff||!Number.isInteger(options.maxActions)||options.maxActions<1)throw Error('Invalid experiment configuration');
 if(!Array.isArray(options.frozenSeats)||new Set(options.frozenSeats).size!==options.frozenSeats.length||
   options.frozenSeats.some(seat=>!Number.isInteger(seat)||seat<0||seat>=options.playerCount||seat===options.seat))
  throw Error('Invalid frozen opponent seats');
 if(!Array.isArray(options.guardedSeats)||options.guardedSeats.some(seat=>seat!==options.seat&&!options.frozenSeats.includes(seat)))
  throw Error('Invalid guarded policy seats');
 learner='p'+options.seat;memory=new Map();steps=0;winningBuilds=0;
 diagnostics={discards:0,cardsDiscarded:0,contestedTargetsLost:0,goalSwitches:0,unavailableGoalSwitches:0};settlementTarget=null;
 entropy=createEntropy({rngState:options.seed,idCounter:0},'rl-'+options.seed,0);
 const scenario=generateScenario(options.randomBoard?'random-island':'classic',entropy.randomInt);
 const seats=Array.from({length:options.playerCount},(_,i)=>({id:'p'+i,name:'Synthetic seat '+i,kind:'human',level:'standard'}));
 session=newCatan('rl-'+options.seed,seats,entropy,scenario,options.friendlyRobber);
 return advance();
}
function handle(m){
 if(m.op==='reset')return reset(m.options);
 if(m.op==='step'){
  if(!pending||!Number.isInteger(m.index)||m.index<0||m.index>=pending.actions.length)throw Error('Invalid candidate index');
  act(pending.actor,pending.actions[m.index]);return advance();
 }
 if(m.op==='fixture'){if(!pending)throw Error('No current economic decision');return {...pending,view:catanView(session,pending.actor)};}
 if(m.op==='privacy'){
  const actor=pending?.actor??learner;
  const before=catanView(session,actor),changed=structuredClone(session);
  for(const p of changed.state.players.players)if(p.id!==actor){const counts=RESOURCES.map(r=>p.resources[r]).reverse();RESOURCES.forEach((r,i)=>p.resources[r]=counts[i]);p.developmentCards=p.developmentCards.map(c=>({...c,type:c.type==='knight'?'monopoly':'knight'}));}
  changed.deck.reverse();
  const a=encodePosition(before,pending.actions,pending.goal),b=encodePosition(catanView(changed,actor),pending.actions,pending.goal);
  return {sameFeatures:canonical(a)===canonical(b),opponentsRedacted:before.state.players.players.filter(p=>p.id!==actor).every(p=>Object.values(p.resources).every(n=>n===0)&&p.developmentCards.length===0)};
 }
 if(m.op==='snapshot')return {revision:session.revision,view:catanView(session,learner)};
 throw Error('Unknown operation');
}
for await(const line of readline.createInterface({input:process.stdin,crlfDelay:Infinity})){
 try{const result=handle(JSON.parse(line));process.stdout.write(JSON.stringify({ok:true,result})+'\n');}
 catch(error){process.stdout.write(JSON.stringify({ok:false,error:error.stack})+'\n');}
}
