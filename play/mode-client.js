import {PlayError,locked} from './core/errors.js';
import {createRelayStore} from './relay/store.js';

// A persisted mode selection is committed before the first send, so an unknown
// creation outcome resumes through its original adapter after reload.
export function createModeClient({identity,online,local:legacy,solo,clasp,statistics,selection=createRelayStore({name:'game-shelf-play-mode-v1'}),locks=globalThis.navigator?.locks,sessionLock=work=>work(),updateLock=work=>work()}={}){
 const modules={friends:online,'legacy-solo':legacy,solo,'solo-clasp':clasp};let current='friends',currentOwner=null,statisticsError=null;
 const owner=()=>identity.profile()?.id;
 const missing=()=>({state:{roomId:null,pending:null},packet:null});
 async function selected(p){
  const legacyView=await legacy.inspect(),record=await selection.load(p,'@mode');
  const mode=legacy.isLocal()?'legacy-solo':record.playMode||'friends';
  if(!modules[mode])throw new PlayError('UNSUPPORTED_VERSION','This saved play mode needs a compatible app.');
  current=mode;currentOwner=p;return {mode,view:mode==='legacy-solo'?legacyView:null};
 }
 async function choose(p,mode){
  const record=await selection.load(p,'@mode');record.playMode=mode;await selection.save(record);
  if(mode!=='legacy-solo')await legacy.selectOnline();current=mode;currentOwner=p;
 }
 const run=work=>{const p=owner();if(!p)throw new PlayError('AUTH_REQUIRED','Choose a player identity to play.');return locked('game-shelf-play-mode:'+p,async()=>{if(owner()!==p)throw new PlayError('AUTH_CHANGED','Your player identity changed.');const value=await work(p);if(owner()!==p)throw new PlayError('AUTH_CHANGED','Your player identity changed. Existing moves have been kept.');return value;},locks);};
 async function list(artifact){const rows=[];for(const [mode,client]of Object.entries(modules))for(const game of await client.games(artifact))rows.push({...game,...(mode==='legacy-solo'?{}:{mode:mode==='friends'?game.mode:mode})});return rows;}
 async function noPending(p){const {mode,view}=await selected(p),state=(view||await modules[mode].inspect()).state;if(state?.pending)throw new PlayError('PENDING_DELIVERY','Resolve the original move before changing play mode.');}
 async function observe(result,p){if((result?.packet||result)?.view)try{await statistics.record(p,result?.packet||result);statisticsError=null;}catch(error){statisticsError=error;}return result;}
 const client={
  isLocal:()=>owner()===currentOwner&&['solo','legacy-solo'].includes(current),
  get capabilities(){const active=modules[current]?.capabilities||{requiresInternet:current==='legacy-solo'?false:true,pollIntervalMs:2500};return {...active,remoteRequiresInternet:online.capabilities?.requiresInternet??true,commandReturnsCurrentState:true};},
  inspect:()=>!owner()?Promise.resolve(missing()):run(async p=>{const {mode,view}=await selected(p);return observe(view||await modules[mode].inspect(),p);}),
  games:artifact=>!owner()?Promise.resolve([]):run(()=>list(artifact)),
  execute:(op,args={},options)=>sessionLock(()=>run(async p=>{
   if(op==='create'||op==='join'){
    const mode=op==='join'?'friends':args.mode==='solo'?'solo':args.mode==='solo-clasp'?'solo-clasp':'friends';
    const selectedMode=await selected(p),active=selectedMode.view||await modules[selectedMode.mode].inspect();
    if(active.state?.pending&&!(mode===selectedMode.mode&&active.state.pending.body?.op===op))throw new PlayError('PENDING_DELIVERY','Resolve the original move before starting another game.');
    // Also protect a pending creation in the destination module.
    if((await modules[mode].inspect()).state?.pending&&mode!==selectedMode.mode)throw new PlayError('PENDING_DELIVERY','Resolve the pending game in this play mode first.');
    await choose(p,mode);args={...args,name:identity.profile().name};
   }else await selected(p);
   return observe(await modules[current].execute(op,args,options),p);
  })),
  refresh:options=>sessionLock(()=>run(async p=>{const {mode}=await selected(p);return observe(await modules[mode].refresh(options),p);})),
  resume:(roomId,options)=>sessionLock(()=>run(async p=>{
   const matches=[];for(const [mode,module]of Object.entries(modules))if((await module.games()).some(g=>g.roomId===roomId))matches.push(mode);
   if(matches.length!==1)throw new PlayError('ROOM_SWITCH','Choose a uniquely identified saved game.');const before=await selected(p),view=before.view||await modules[before.mode].inspect();if(before.mode!==matches[0]||view.state?.roomId!==roomId)await noPending(p);await choose(p,matches[0]);return observe(await modules[matches[0]].resume(roomId,options),p);
  })),
  abandon:roomId=>updateLock(()=>run(async()=>{for(const module of Object.values(modules))if((await module.games()).some(g=>g.roomId===roomId))return module.abandon(roomId);throw new PlayError('ROOM_SWITCH','Choose a saved game.');})),
  canUpdate:artifact=>!owner()?Promise.resolve(true):run(async()=>{for(const module of Object.values(modules))if(!await module.canUpdate(artifact))return false;return true;}),
  statistics:async()=>{if(statisticsError){await client.inspect();if(statisticsError)throw statisticsError;}return statistics.list(owner());}
 };
 return client;
}
