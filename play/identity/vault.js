import {PlayError} from '../core/errors.js';

// CryptoKeys are structured-cloned by IndexedDB. No key material goes into localStorage.
export function createIdentityVault({indexedDB=globalThis.indexedDB,name='game-shelf-key-identity-v1'}={}){
 let connection;
 const failure=()=>new PlayError('STORAGE_FAILURE','Player identity storage is unavailable. Existing identity data has been kept.');
 async function db(){
  if(!connection)connection=new Promise((resolve,reject)=>{
   if(!indexedDB){reject(failure());return;}
   const request=indexedDB.open(name,1);
   request.onupgradeneeded=()=>request.result.createObjectStore('identity');
   request.onerror=request.onblocked=()=>{connection=null;reject(failure());};
   request.onsuccess=()=>{const value=request.result;value.onversionchange=()=>{value.close();connection=null;};resolve(value);};
  });
  return connection;
 }
 async function operation(value){
  try{const database=await db();return await new Promise((resolve,reject)=>{
   const tx=database.transaction('identity',value===undefined?'readonly':'readwrite'),store=tx.objectStore('identity');
   const request=value===undefined?store.get('owner'):store.put(value,'owner');let found;
   request.onsuccess=()=>{found=request.result;};tx.oncomplete=()=>resolve(value===undefined?found??null:undefined);tx.onerror=tx.onabort=()=>reject(failure());
  });}catch{throw failure();}
 }
 return {lockName:'game-shelf-identity:'+name,load:()=>operation(),save:record=>operation(record),async close(){if(connection)(await connection).close();connection=null;}};
}
