import {createSoloModule} from './network/solo-client.js';
import {createStatisticsStore} from './core/statistics.js';
import {withSessionLock,withUpdateLock} from './lifecycle.js';
import {createOnlineGameClient} from './relay/game-client.js';
import {createLocalStorage,createLocalClient} from './local/client.js';
import {createGameSession} from './session-client.js';
import {createGoogleIdentityProvider} from './identity/google.js';
import {createSessionIdentity} from './identity/provider.js';

// The sole application composition point. Both choices are independent and injectable.
export function createApplicationSession({identity=createGoogleIdentityProvider(),transport,online,local,solo,clasp,statistics=createStatisticsStore(),sessionLock=withSessionLock,updateLock=withUpdateLock,...onlineOptions}={}){
 const auth=createSessionIdentity(identity);
 online??=createOnlineGameClient({...onlineOptions,auth,...(transport?{transport}:{})});
 local??=createLocalClient({storage:createLocalStorage({owner:()=>identity.profile()?.id})});
 solo??=createSoloModule({identity,kind:'offline',...onlineOptions});
 clasp??=createSoloModule({identity,kind:'clasp',...onlineOptions});
 return {identity,client:createGameSession({identity,online,local,solo,clasp,statistics,sessionLock,updateLock,...(onlineOptions.locks?{locks:onlineOptions.locks}:{})})};
}
export const {identity:identityProvider,client}=createApplicationSession();
