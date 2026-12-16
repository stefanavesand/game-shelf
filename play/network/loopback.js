import {clone,invariant} from '../relay/protocol.js';

// A trusted in-process duplex connection. It supplies the same interface as a verified network link.
export function createLoopbackPair(principalId){
 const listeners=[new Set(),new Set()];let closed=false;
 const endpoint=index=>({authenticated:true,
  subscribe(listener){listeners[index].add(listener);return ()=>listeners[index].delete(listener);},
  async send(to,payload){invariant(!closed&&to===principalId,'NETWORK_UNAVAILABLE','The local connection is unavailable.');const packet=clone(payload);await Promise.resolve();for(const listener of listeners[1-index])listener({from:principalId,payload:clone(packet)});}
 });
 return {client:endpoint(0),host:endpoint(1),close(){closed=true;listeners.forEach(set=>set.clear());}};
}
