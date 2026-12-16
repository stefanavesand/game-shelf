import {canonical,clone,invariant,text,sequence} from '../relay/protocol.js';

// Client-owned ordered journal. The store must atomically persist each whole record.
// A single active host serializes requests; no automatic host election is implied.
export function createHostAuthority({hostId,store,locks=globalThis.navigator?.locks,id=()=>crypto.randomUUID()}={}){
 invariant(text(hostId)&&store?.load&&store?.save&&locks?.request,'INVALID_HOST','A host, durable store and exclusive lock are required.');
 const key='@host-authority';
 return {
  async request(body,principal){return locks.request('game-shelf-host:'+hostId,async()=>{
   invariant(text(principal)&&body?.protocolVersion===1,'INVALID_REQUEST','Invalid authenticated request.');
   canonical(body);invariant(new TextEncoder().encode(canonical(body)).length<=16384,'PAYLOAD_TOO_LARGE','Request exceeds 16 KiB.');
   const record=await store.load(hostId,key);record.authority??={schema:1,profiles:{},channels:{},receipts:{}};const state=record.authority;
   invariant(state.schema===1,'INVALID_SAVE','Unsupported host journal.');
   const packet=result=>({protocolVersion:1,ok:true,result});
   const own=(object,k)=>Object.hasOwn(object,k)?object[k]:null;
   const roomFor=()=>{const room=own(state.channels,body.channelId);invariant(room&&room.members.includes(principal),'channel_unavailable','This channel is unavailable.');return room;};
   const view=room=>({channelId:room.channelId,creatorId:room.creatorId,inviteToken:room.inviteToken,members:room.members.map(playerId=>({playerId,displayName:own(state.profiles,playerId)||'Player'})),latestSequence:room.messages.length});
   if(body.op==='capabilities')return packet({protocolVersions:[1],authority:'client-host',atomicAdmission:true,durability:'host-device'});
   if(body.op==='channel.read')return packet(view(roomFor()));
   if(body.op==='profile.get')return packet({playerId:principal,displayName:own(state.profiles,principal)||'Player'});
   if(body.op==='message.list'){
    const room=roomFor(),after=body.afterSequence,limit=body.limit??50;
    invariant(sequence(after)&&after<=room.messages.length&&Number.isInteger(limit)&&limit>0&&limit<=50,'INVALID_CURSOR','Invalid history cursor.');
    const messages=clone(room.messages.slice(after,after+limit)),next=after+messages.length;
    return packet({channelId:room.channelId,messages,highWatermark:room.messages.length,nextAfterSequence:next,hasMore:next<room.messages.length,earliestAvailableSequence:1});
   }
   invariant(['profile.set','channel.create','channel.join','message.append'].includes(body.op)&&text(body.mutationId),'INVALID_OPERATION','Unsupported host operation.');
   const {requestId:ignored,...semantic}=body,receiptKey=JSON.stringify([principal,body.mutationId]),fingerprint=canonical(semantic),prior=own(state.receipts,receiptKey);
   if(prior){invariant(prior.fingerprint===fingerprint,'mutation_id_conflict','The original request ID has a different body.');return {...clone(prior.packet),receipt:{...prior.packet.receipt,duplicate:true}};}
   let result,seq;
   const admissionProfile=['channel.create','channel.join'].includes(body.op)&&Object.hasOwn(body,'displayName');
   if(admissionProfile)invariant(typeof body.displayName==='string'&&body.displayName.trim().length>0&&body.displayName.length<=30,'INVALID_PROFILE','Invalid player name.');
   const profileOnAdmission=()=>{if(admissionProfile)Object.defineProperty(state.profiles,principal,{value:body.displayName.trim(),enumerable:true,writable:true,configurable:true});};
   if(body.op==='profile.set'){
    invariant(typeof body.displayName==='string'&&body.displayName.trim().length>0&&body.displayName.length<=30,'INVALID_PROFILE','Invalid player name.');
    Object.defineProperty(state.profiles,principal,{value:body.displayName.trim(),enumerable:true,writable:true,configurable:true});result={playerId:principal,displayName:body.displayName.trim()};
   }else if(body.op==='channel.create'){
    invariant(principal===hostId,'NOT_HOST','Create this channel on its host device.');const channelId=id(),inviteToken=id();invariant(!own(state.channels,channelId),'INVALID_CHANNEL','Channel ID collision.');
    profileOnAdmission();const room={channelId,inviteToken,creatorId:hostId,members:[hostId],messages:[]};Object.defineProperty(state.channels,channelId,{value:room,enumerable:true,writable:true,configurable:true});result=view(room);
   }else if(body.op==='channel.join'){
    const room=Object.values(state.channels).find(r=>r.inviteToken===body.inviteToken);invariant(room,'channel_unavailable','This invitation is unavailable.');
    profileOnAdmission();if(!room.members.includes(principal))room.members.push(principal);result=view(room);
   }else{
    const room=roomFor();invariant(body.expectedSequence===room.messages.length,'sequence_conflict','The journal advanced. Synchronize before retrying.');
    invariant(text(body.message?.schema)&&text(body.message?.type),'INVALID_MESSAGE','Invalid message envelope.');
    invariant(new TextEncoder().encode(canonical(body.message.payload)).length<=8192,'PAYLOAD_TOO_LARGE','Message exceeds 8 KiB.');
    seq=room.messages.length+1;const message={sequence:seq,senderId:principal,messageId:body.mutationId,message:clone(body.message)};room.messages.push(message);result={channelId:room.channelId,message};
   }
   const response={...packet(result),receipt:{mutationId:body.mutationId,op:body.op,outcome:'stored',duplicate:false,...(result.channelId?{channelId:result.channelId}:{}),...(seq?{sequence:seq}:{})}};
   Object.defineProperty(state.receipts,receiptKey,{value:{fingerprint,packet:response},enumerable:true,writable:true,configurable:true});
   await store.save(record); // No acknowledgement until the host's journal is committed.
   return clone(response);
  });}
 };
}
