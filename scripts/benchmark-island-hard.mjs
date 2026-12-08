import assert from 'node:assert/strict';
import {openSync,writeSync,closeSync} from 'node:fs';
import {createCatanModule,catanConfig} from '../play/catan/module.js';
import {CATAN_ARTIFACT} from '../play/catan/artifact.js';
import {eligibleActors,botDecision} from '../play/catan/rules/index.js';
import {ISLAND_HARD_MODEL} from '../play/catan/rules/island-hard.js';

const [countArg='12', startArg='100', playerArg='3', replayFile] = process.argv.slice(2);
const count=Number(countArg), start=Number(startArg), playerCount=Number(playerArg);
assert.ok(Number.isInteger(count)&&count>=1&&count<=1000);
assert.ok(Number.isInteger(start)&&start>=1&&start+count<=0xffffffff&&[3,4].includes(playerCount));
const module=createCatanModule(CATAN_ARTIFACT.compatibilityId);
const seats=Array.from({length:playerCount},(_,i)=>({id:'s'+i,name:'Seat '+(i+1)}));
const summary={playerCount,start,count,games:0,wins:0,bySeat:Array(playerCount).fill(0),controlBySeat:Array(playerCount).fill(0),winDifferenceBySeed:[],failures:[]};
const replayFd=replayFile?openSync(replayFile,'wx'):null;
function game(config, gameId, candidate) {
 let state=module.initialize(config,{gameId}), actions=[];
 for(let step=0;step<1800&&state.snapshot.state.game.phase!=='ended';step++){
  const actor=eligibleActors(state.snapshot)[0],view=module.view(state,actor);
  const action=actor===candidate?botDecision(view,'hard',ISLAND_HARD_MODEL):botDecision(view,'standard');
  state=module.apply(state,actor,{actor,action},{});
  actions.push({actor,action});
 }
 const winner=state.snapshot.state.game.winnerId;
 if(replayFd!==null)writeSync(replayFd,JSON.stringify({gameId,config,candidate,policy:candidate?ISLAND_HARD_MODEL:'island-normal',winner,actions,rulesDigest:CATAN_ARTIFACT.digest})+'\n');
 return winner;
}
for(let seed=start;seed<start+count;seed++){
 const config=catanConfig(seats,{seed,playerCount,scenario:{id:'island-voyage',version:1},friendlyRobber:true});
 const gameId='island-match-'+playerCount+'-'+seed;
 const order=module.initialize(config,{gameId}).snapshot.state.players.turnOrder;
 const control=game(config,gameId,null);
 if(control)summary.controlBySeat[order.indexOf(control)]++;
 else summary.failures.push({seed,control:true});
 let wins=0;
 for(const [position,candidate] of order.entries()){
  const winner=game(config,gameId,candidate);
  if(!winner){summary.failures.push({seed,position});continue;}
  summary.games++;
  if(winner===candidate){wins++;summary.wins++;summary.bySeat[position]++;}
 }
 summary.winDifferenceBySeed.push(wins-Number(Boolean(control)));
}
if(replayFd!==null)closeSync(replayFd);
console.log(JSON.stringify(summary));
if(summary.failures.length)process.exitCode=1;
