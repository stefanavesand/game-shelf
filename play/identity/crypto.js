import {PlayError} from '../core/errors.js';

export const KEY_SCHEMA='game-shelf/key-identity/1';
export const fail=(code,message)=>{throw new PlayError(code,message);};
export function base64url(bytes){
 let binary='';for(const byte of new Uint8Array(bytes))binary+=String.fromCharCode(byte);
 return btoa(binary).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
}
export function decode(value,{length,max=4096}={}){
 if(typeof value!=='string'||value.length>max||!value||!/^[A-Za-z0-9_-]+$/.test(value))fail('INVALID_KEY_DATA','Invalid encoded identity data.');
 let bytes;try{bytes=Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')+'='.repeat((4-value.length%4)%4)),c=>c.charCodeAt(0));}catch{fail('INVALID_KEY_DATA','Invalid encoded identity data.');}
 if((length!==undefined&&bytes.length!==length)||base64url(bytes)!==value)fail('INVALID_KEY_DATA','Invalid encoded identity data.');
 return bytes;
}
export function playerName(name){
 if(typeof name!=='string'||!name.trim()||name.trim().length>30)fail('INVALID_PROFILE','Choose a player name of 1–30 characters.');
 return name.trim();
}
export async function keyId(publicKey,webCrypto=globalThis.crypto){
 const bytes=typeof publicKey==='string'?decode(publicKey,{length:32}):new Uint8Array(publicKey);
 if(bytes.length!==32)fail('INVALID_KEY_DATA','Invalid public identity key.');
 return 'gskey1:'+base64url(await webCrypto.subtle.digest('SHA-256',bytes));
}
export async function publicIdentity(publicKey,name,webCrypto=globalThis.crypto){return {schema:KEY_SCHEMA,id:await keyId(publicKey,webCrypto),publicKey,name:playerName(name)};}
export async function checkRecord(record,webCrypto=globalThis.crypto){
 if(record===null||record===undefined)return null;
 if(record.schema!==KEY_SCHEMA||typeof record.active!=='boolean'||record.privateKey?.type!=='private'||record.privateKey.algorithm?.name!=='Ed25519'||!record.privateKey.usages?.includes('sign')||!record.privateKey.extractable)fail('INVALID_IDENTITY','Saved identity could not be verified. It has been kept.');
 const profile=await publicIdentity(record.publicKey,record.name,webCrypto);
 if(profile.id!==record.id)fail('INVALID_IDENTITY','Saved identity has an invalid public key.');
 const key=await webCrypto.subtle.importKey('raw',decode(record.publicKey,{length:32}),{name:'Ed25519'},false,['verify']);
 const challenge=webCrypto.getRandomValues(new Uint8Array(32));
 if(!await webCrypto.subtle.verify('Ed25519',key,await webCrypto.subtle.sign('Ed25519',record.privateKey,challenge),challenge))fail('INVALID_IDENTITY','The saved public and private keys do not match.');
 return {...record,name:profile.name};
}
