import {recordRelayTiming} from '../relay/transport.js';
import {createRelayStore} from '../relay/store.js';
import {createHostAuthority} from './host.js';
import {createPeerTransport,serveHost} from './peer.js';
import {createLoopbackPair} from './loopback.js';
import {createClaspRawPair} from './clasp.js';
import {createSignedLink} from './signed-link.js';
import {createOnlineGameClient} from '../relay/game-client.js';
import {createKeyIdentityProvider} from '../identity/keys.js';
import {createIdentityVault} from '../identity/vault.js';
import {createSessionIdentity} from '../identity/provider.js';
import {PlayError} from '../core/errors.js';

// Both modes run the same Catan replica and host journal. Network resources are lazy:
// listing/inspecting saves and update checks do not connect to CLASP or create keys.
export function createSoloModule({identity,kind='offline',locks=globalThis.navigator?.locks,store=createRelayStore({name:kind==='offline'?'game-shelf-offline-session-v1':'game-shelf-clasp-solo-v1'}),hostStore=createRelayStore({name:kind==='offline'?'game-shelf-offline-host-v1':'game-shelf-clasp-host-v1'}),rawFactory=createClaspRawPair,keyFactory=options=>createKeyIdentityProvider(options),...gameOptions}={}){
 let cached=null;
 const capabilities={requiresInternet:kind==='clasp',pollIntervalMs:2500,updates:'request',atomicAdmission:true,commandReturnsCurrentState:true};
 async function binding(create=false){
  const owner=identity.profile();if(!owner)return null;
  if(cached?.owner!==owner.id){cached?.close();cached=null;}
  if(!cached){
   let keys=null;
   if(kind==='clasp'){
    keys=identity.sign&&identity.publicIdentity?identity:await keyFactory({vault:createIdentityVault({name:'game-shelf-clasp-key-v1:'+owner.id}),locks});
    if(!keys.profile()&&create){if(keys.publicIdentity())await keys.start();else await keys.enroll(owner.name);}
    if(!keys.profile())return null;
   }
   if(identity.profile()?.id!==owner.id)throw new PlayError('AUTH_CHANGED','Your player identity changed. Existing moves have been kept.');
   const principalId=keys?.profile().id||owner.id;
   const localIdentity={profile:()=>identity.profile()?.id===owner.id?{id:principalId,name:identity.profile().name}:null,authenticate:async()=>({profile:localIdentity.profile()})};
   const auth=createSessionIdentity(keys||localIdentity);
   let connection=null,peerTransport=null,serving=null,opening=null;
   const close=()=>{serving?.();peerTransport?.close();connection?.close();};
   async function connect(){
    if(peerTransport)return peerTransport;
    if(opening)return opening;
    opening=(async()=>{
     let pair;
     if(kind==='offline')pair=createLoopbackPair(principalId);
     else{
      const raw=await rawFactory(),peer=keys.publicIdentity();
      const client=createSignedLink({raw:raw.client,identity:keys,peer,context:raw.context,side:'client',remoteSide:'host'}),host=createSignedLink({raw:raw.host,identity:keys,peer,context:raw.context,side:'host',remoteSide:'client'});
      pair={client,host,close(){client.close();host.close();raw.close();}};
     }
     if(identity.profile()?.id!==owner.id){pair.close();throw new PlayError('AUTH_CHANGED','The original player identity is required.');}
     connection=pair;const authority=createHostAuthority({hostId:principalId,store:hostStore,locks});serving=serveHost({link:pair.host,hostId:principalId,authority});
     peerTransport=createPeerTransport({link:pair.client,principalId,hostId:principalId,requiresInternet:kind==='clasp',atomicAdmission:true,onTiming:kind==='clasp'?recordRelayTiming:null,timeoutMs:kind==='clasp'?20000:10000});return peerTransport;
    })();try{return await opening;}finally{opening=null;}
   }
   const transport={capabilities,request:async(body,p)=>{if(identity.profile()?.id!==owner.id)throw new PlayError('AUTH_CHANGED','The original player identity is required.');try{return await (await connect()).request(body,p);}catch(error){if(kind==='clasp'&&(!error.code||['NETWORK_UNAVAILABLE','unavailable','TRANSPORT_CLOSED'].includes(error.code))){close();serving=peerTransport=connection=null;}throw error;}}};
   const client=createOnlineGameClient({...gameOptions,auth,transport,store,locks});cached={owner:owner.id,client,close};
  }
  return cached.client;
 }
 const empty=()=>({state:{roomId:null,pending:null},packet:null});
 return {capabilities,
  async inspect(){return (await binding())?.inspect()??empty();},
  async games(artifact){return (await binding())?.games(artifact)??[];},
  async execute(op,args={},options){const client=await binding(op==='create');if(!client)throw new PlayError('AUTH_REQUIRED','Choose a player identity.');return client.execute(op,{...args,...(op==='create'?{mode:kind==='offline'?'solo':'solo-clasp'}:{})},options);},
  async refresh(options){return (await binding())?.refresh(options)??null;},
  async resume(roomId,options){return (await binding())?.resume(roomId,options)??null;},
  async abandon(roomId){return (await binding())?.abandon(roomId);},
  async canUpdate(artifact){return (await binding())?.canUpdate(artifact)??true;},
  close(){cached?.close();cached=null;}
 };
}
