import {createDatabaseConnection} from '../core/idb.js';
import {PlayError} from '../core/errors.js';

// CryptoKeys are structured-cloned by IndexedDB. No key material goes into localStorage.
export function createIdentityVault({indexedDB=globalThis.indexedDB,name='game-shelf-key-identity-v1'}={}){
 const failure=()=>new PlayError('STORAGE_FAILURE','Player identity storage is unavailable. Existing identity data has been kept.');
 const connection=createDatabaseConnection({indexedDB,name,storeName:'identity',failure}),db=connection.get;
 async function operation(value){
  try{const database=await db();return await new Promise((resolve,reject)=>{
   const tx=database.transaction('identity',value===undefined?'readonly':'readwrite'),store=tx.objectStore('identity');
   const request=value===undefined?store.get('owner'):store.put(value,'owner');let found;
   request.onsuccess=()=>{found=request.result;};tx.oncomplete=()=>resolve(value===undefined?found??null:undefined);tx.onerror=tx.onabort=()=>reject(failure());
  });}catch{connection.invalidate();throw failure();}
 }
 return {lockName:'game-shelf-identity:'+name,load:()=>operation(),save:record=>operation(record),async close(){connection.close();}};
}
