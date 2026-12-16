import {test as base,expect} from './account-fixture.js';
// Prepared-position regressions edit the legacy Solo database. Compose that
// compatibility reader explicitly, without changing bytes verified by the worker cache.
export const test=base.extend({browser:async({browser},use)=>{
 await use(new Proxy(browser,{get(target,key){if(key==='newContext')return async(...args)=>{
  const context=await target.newContext(...args);
  await context.addInitScript(()=>{
   if(!['http:','https:'].includes(location.protocol))return;
   // Hold the first save audit until composition is ready, before app boot reads sessions.
   let updateState;Object.defineProperty(window,'GameShelfUpdateState',{configurable:true,get:()=>updateState,set(value){updateState=value;const inspect=value.incompatible;value.incompatible=async(...args)=>{await window.legacySoloFixtureReady;return inspect(...args);};}});
   window.legacySoloFixtureReady=import('/game-shelf/play/session.js').then(async runtime=>{
    // The managed-authority UI fixture deliberately supplies its own session port.
    if(runtime.client.capabilities?.authority==='managed-server')return;
    const [{createGameSession},{createOnlineGameClient},{createLocalStorage,createLocalClient},{createSessionIdentity},{createStatisticsStore},{withSessionLock,withUpdateLock}]=await Promise.all([
     import('/game-shelf/play/session-client.js'),import('/game-shelf/play/relay/game-client.js'),import('/game-shelf/play/local/client.js'),import('/game-shelf/play/identity/provider.js'),import('/game-shelf/play/core/statistics.js'),import('/game-shelf/play/lifecycle.js')
    ]);
    const identity=runtime.identityProvider,auth=createSessionIdentity(identity),online=createOnlineGameClient({auth}),local=createLocalClient({storage:createLocalStorage({owner:()=>identity.profile()?.id})});
    const fixture=createGameSession({identity,online,local,statistics:createStatisticsStore(),sessionLock:withSessionLock,updateLock:withUpdateLock});
    Object.defineProperties(runtime.client,Object.getOwnPropertyDescriptors(fixture));
   });
  });return context;
 };const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;}}));
}});
export {expect};
