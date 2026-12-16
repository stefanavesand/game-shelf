import {createModeClient} from './mode-client.js';
import {PlayError} from './core/errors.js';

// Composition is fixed for this session: never hot-swap an unresolved game's identity or journal.
export function createGameSession(options={}){if(options.solo&&options.clasp)return createModeClient(options);return createLegacyGameSession(options);}
function createLegacyGameSession({identity,online,local,statistics,sessionLock=work=>work(),updateLock=work=>work()}={}){
const account=()=>identity.profile();
let statisticsError=null;
async function observe(value,owner){if(owner&&owner===account()?.id&&(value?.packet||value)?.view){try{await statistics.record(owner,value?.packet||value);statisticsError=null;}catch(e){statisticsError=e;}}return value;}
const empty=()=>({state:{roomId:null,pending:null},packet:null});
const client={
 isLocal:()=>!!account()&&local.isLocal(),
 get capabilities(){return {...online.capabilities,requiresInternet:local.isLocal()?false:online.capabilities.requiresInternet,remoteRequiresInternet:online.capabilities.requiresInternet,commandReturnsCurrentState:true};},
 async inspect(){if(!account())return empty();const value=await local.inspect();return local.isLocal()?value:online.inspect();},
 async games(artifact){if(!account())return [];const games=await local.games(artifact);let remote=[];try{remote=await online.games(artifact);}catch(error){if(!games.length)throw error;}return [...games,...remote];},
 async execute(op,args={},options){if(['create','join'].includes(op))args={...args,name:account()?.name};if(op==='create'&&args.mode==='solo')return local.execute(op,args,options);if(op==='command'&&local.isLocal())return local.execute(op,args,options);const result=await online.execute(op,args,options);if(result?.ok)await local.selectOnline();return result;},
 refresh:options=>local.isLocal()?local.refresh(options):online.refresh(options),
 async resume(roomId,options){const result=await local.resume(roomId,options);if(result)return result;const remote=await online.resume(roomId,options);if(remote.ok)await local.selectOnline();return remote;},
 async abandon(roomId){if((await local.games()).some(g=>g.roomId===roomId))return local.abandon(roomId);return online.abandon(roomId);},
 canUpdate:async artifact=>await local.canUpdate(artifact)&&await online.canUpdate(artifact)
};

// Fence all operations that may persist state or schedule bots against activation.
for(const method of ['execute','refresh','resume']){
 const operation=client[method].bind(client);
 client[method]=(...args)=>sessionLock(async()=>{if(!account())throw new PlayError('AUTH_REQUIRED','Choose a player identity to play.');const owner=account().id;return observe(await operation(...args),owner);});
}

// Cleanup must work without opening an incompatible engine or passing its fence.
const abandon=client.abandon.bind(client);
client.abandon=roomId=>updateLock(async()=>{if(!account())throw new PlayError('AUTH_REQUIRED','Choose a player identity.');await abandon(roomId);return true;});

const inspect=client.inspect.bind(client);
client.inspect=async()=>{const owner=account()?.id;return observe(await inspect(),owner);};
client.statistics=async()=>{if(statisticsError)throw statisticsError;return statistics.list(account()?.id);};

return client;
}
