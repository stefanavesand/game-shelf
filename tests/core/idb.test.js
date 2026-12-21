import test from 'node:test';
import assert from 'node:assert/strict';
import {createDatabaseConnection} from '../../play/core/idb.js';
const failure=()=>Error('storage unavailable');
test('a rejected open is cleared so a later explicit attempt can succeed',async()=>{
 let opens=0;const handle={close(){},createObjectStore(){}};
 const connection=createDatabaseConnection({name:'test',storeName:'records',failure,indexedDB:{open(){const req={};queueMicrotask(()=>{if(++opens===1)req.onerror();else{req.result=handle;req.onsuccess();}});return req;}}});
 await assert.rejects(connection.get(),/storage unavailable/);assert.equal(await connection.get(),handle);assert.equal(opens,2);
});
test('a blocked open cannot replace the handle from a successful retry',async()=>{
 const requests=[],closed=[];const connection=createDatabaseConnection({name:'test',storeName:'records',failure,indexedDB:{open(){const req={};requests.push(req);return req;}}});
 const first=connection.get();requests[0].onblocked();await assert.rejects(first);
 const second=connection.get(),current={close(){closed.push('current');}};requests[1].result=current;requests[1].onsuccess();assert.equal(await second,current);
 requests[0].result={close(){closed.push('late');}};requests[0].onsuccess();assert.deepEqual(closed,['late']);assert.equal(await connection.get(),current);
 current.onclose();const third=connection.get();assert.equal(requests.length,3);requests[2].result={close(){}};requests[2].onsuccess();await third;
});
