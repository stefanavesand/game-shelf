// A suspended browser may terminate an IndexedDB connection without a version change.
// Failed operations invalidate the handle for the next explicit attempt; writes are
// never replayed here because their commit outcome may be unknown.
export function createDatabaseConnection({indexedDB,name,storeName,failure,upgrade}){
 let pending=null,active=null;
 function invalidate(){const value=active;active=null;pending=null;try{value?.close();}catch{}}
 async function get(){
  if(!pending)pending=new Promise((resolve,reject)=>{
   let request,settled=false;
   const fail=()=>{if(settled)return;settled=true;reject(failure());};
   try{
    request=indexedDB.open(name,1);
    request.onupgradeneeded=()=>upgrade?upgrade(request.result):request.result.createObjectStore(storeName);
    request.onerror=request.onblocked=fail;
    request.onsuccess=()=>{
     const value=request.result;
     // A blocked request may succeed after its caller has already been rejected.
     if(settled){value.close();return;}
     settled=true;active=value;
     value.onversionchange=value.onclose=()=>{if(active===value)invalidate();};
     resolve(value);
    };
   }catch{fail();}
  });
  const task=pending;
  try{return await task;}catch(error){if(pending===task)invalidate();throw error;}
 }
 return {get,invalidate,close:invalidate};
}
