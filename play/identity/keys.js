import {locked,PlayError} from '../core/errors.js';
import {KEY_SCHEMA,base64url,decode,playerName,keyId,checkRecord,fail} from './crypto.js';
import {createIdentityVault} from './vault.js';

const BACKUP_SCHEMA='game-shelf/encrypted-key-backup/1',ITERATIONS=600000;
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
function passwordBytes(password){if(typeof password!=='string'||password.length<12||password.length>1024)fail('INVALID_PASSWORD','Use a backup password of 12–1024 characters.');return encoder.encode(password);}
async function backupKey(password,salt,usage,webCrypto){
 const material=await webCrypto.subtle.importKey('raw',passwordBytes(password),'PBKDF2',false,['deriveKey']);
 return webCrypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:ITERATIONS,hash:'SHA-256'},material,{name:'AES-GCM',length:256},false,[usage]);
}

// Initialize asynchronously once, then profile() is synchronous for the UI contract.
export async function createKeyIdentityProvider({vault=createIdentityVault(),locks=globalThis.navigator?.locks,webCrypto=globalThis.crypto}={}){
 if(!webCrypto?.subtle||!webCrypto?.getRandomValues)fail('UNSUPPORTED_CRYPTO','This browser cannot create secure player identities.');
 if(!vault?.load||!vault?.save||!vault.lockName)throw new TypeError('An identity vault with an exclusive lock name is required.');
 const lock=work=>locked(vault.lockName,work,locks);
 let cached=await lock(async()=>checkRecord(await vault.load(),webCrypto));
 const profile=()=>cached?.active?{id:cached.id,name:cached.name}:null;
 const identity=()=>cached?{schema:KEY_SCHEMA,id:cached.id,name:cached.name,publicKey:cached.publicKey}:null;
 async function current({active=true}={}){
  const record=await checkRecord(await vault.load(),webCrypto);
  if(!record||(active&&!record.active))fail('AUTH_REQUIRED','Open your saved player identity to continue.');
  if(cached?.id!==record.id)fail('AUTH_CHANGED','Your player identity changed. Existing moves have been kept.');
  return record;
 }
 async function persist(record){await vault.save(record);cached=record;return profile();}
 const provider={
  id:'keys',label:'Device identity',requiresInternet:false,
  profile,publicIdentity:identity,
  async refresh(){return lock(async()=>{cached=await checkRecord(await vault.load(),webCrypto);return profile();});},
  async enroll(name){return lock(async()=>{
   name=playerName(name);if(await vault.load())fail('IDENTITY_EXISTS','A player identity is already saved. Open it or restore it on another installation.');
   let pair;try{pair=await webCrypto.subtle.generateKey({name:'Ed25519'},true,['sign','verify']);}catch{fail('UNSUPPORTED_CRYPTO','This browser does not support Ed25519 player identities.');}
   const publicKey=base64url(await webCrypto.subtle.exportKey('raw',pair.publicKey));
   return persist({schema:KEY_SCHEMA,id:await keyId(publicKey,webCrypto),name,publicKey,privateKey:pair.privateKey,active:true});
  });},
  async authenticate(){return lock(async()=>{const record=await current();cached=record;return {profile:profile()};});},
  async rename(name){return lock(async()=>persist({...await current(),name:playerName(name)}));},
  async sign(bytes){
   if(!(bytes instanceof Uint8Array)||bytes.byteLength>1024*1024)fail('INVALID_SIGNING_DATA','Signing requires at most 1 MiB of bytes.');
   // Snapshot caller-owned bytes before waiting on a lock.
   const data=bytes.slice();return lock(async()=>{const record=await current();return new Uint8Array(await webCrypto.subtle.sign('Ed25519',record.privateKey,data));});
  },
  isReturn:()=>false,
  async start(){await lock(async()=>persist({...await current({active:false}),active:true}));},
  finish:async()=>null,
  async signOut(){return lock(async()=>{await persist({...await current(),active:false});});},
  async exportBackup(password){return lock(async()=>{
   const record=await current(),salt=webCrypto.getRandomValues(new Uint8Array(16)),iv=webCrypto.getRandomValues(new Uint8Array(12));
   const key=await backupKey(password,salt,'encrypt',webCrypto);
   const plaintext=encoder.encode(JSON.stringify({schema:KEY_SCHEMA,name:record.name,publicKey:record.publicKey,privateKey:base64url(await webCrypto.subtle.exportKey('pkcs8',record.privateKey))}));
   const ciphertext=await webCrypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(BACKUP_SCHEMA)},key,plaintext);
   return JSON.stringify({schema:BACKUP_SCHEMA,kdf:'PBKDF2-SHA256',iterations:ITERATIONS,cipher:'AES-256-GCM',salt:base64url(salt),iv:base64url(iv),ciphertext:base64url(ciphertext)});
  });},
  async restoreBackup(backup,password){
   // Validate untrusted backup sizes/KDF work before crypto; never honor arbitrary iteration counts.
   if(typeof backup!=='string'||backup.length>16384)fail('INVALID_BACKUP','This identity backup cannot be read.');
   return lock(async()=>{
    const existing=await vault.load();let restored;
    try{
     const b=JSON.parse(backup);
     if(b.schema!==BACKUP_SCHEMA||b.kdf!=='PBKDF2-SHA256'||b.iterations!==ITERATIONS||b.cipher!=='AES-256-GCM')throw Error();
     const salt=decode(b.salt,{length:16}),iv=decode(b.iv,{length:12}),ciphertext=decode(b.ciphertext,{max:8192});
     const key=await backupKey(password,salt,'decrypt',webCrypto);
     const data=JSON.parse(decoder.decode(await webCrypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:encoder.encode(BACKUP_SCHEMA)},key,ciphertext)));
     if(data.schema!==KEY_SCHEMA)throw Error();
     const privateKey=await webCrypto.subtle.importKey('pkcs8',decode(data.privateKey,{max:256}),{name:'Ed25519'},true,['sign']);
     restored=await checkRecord({schema:KEY_SCHEMA,id:await keyId(data.publicKey,webCrypto),name:playerName(data.name),publicKey:data.publicKey,privateKey,active:true},webCrypto);
    }catch{throw new PlayError('INVALID_BACKUP','The backup or password is incorrect. Existing identity data has been kept.');}
    if(existing&&existing.id!==restored.id)fail('IDENTITY_EXISTS','This installation already has another identity. Restore on a new installation.');
    // Same identity may restore its backup, but an unreadable existing record is never replaced.
    if(existing)await checkRecord(existing,webCrypto);
    return persist(restored);
   });
  }
 };
 return provider;
}
