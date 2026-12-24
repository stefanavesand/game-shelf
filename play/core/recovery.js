// Retry synchronization, never the UI command that failed. Persisted intents keep
// their original IDs. Authentication, compatibility and integrity need attention.
export function createRecovery({now=Date.now}={}){
 let failures=0,at=0;
 const allowed=error=>['NETWORK_UNAVAILABLE','unavailable','BOT_FAILURE'].includes(error?.code)||
  error?.code==='STORAGE_FAILURE'&&!/integrity|corrupt|invalid|incompatible/i.test(error.message||'');
 return {allowed,
  failed(error){if(!allowed(error))return;failures++;at=now()+Math.max(error.retryAfterMs||0,Math.min(30000,1000*2**Math.min(5,failures-1)));},
  succeeded(){failures=0;at=0;},remaining:()=>Math.max(0,at-now())};
}
