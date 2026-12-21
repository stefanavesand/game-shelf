import {test,expect} from './account-fixture.js';

test('closed storage handles recover on retry without replacing legacy games, journals or identities',async({page})=>{
 await page.goto('/game-shelf/play/#home');
 const result=await page.evaluate(async()=>{
  const {createLocalStorage}=await import('./local/client.js'),{createRelayStore,emptyRecord}=await import('./relay/store.js'),{createIdentityVault}=await import('./identity/vault.js');
  const stores=[
   {store:createLocalStorage({owner:()=> 'recovery-test'}),value:{schemaVersion:1,local:true,current:'saved-game',games:{'saved-game':{revision:12}}}},
   {store:createRelayStore({name:'recovery-test-journal'}),value:{...emptyRecord('alice','room'),cursor:12,outbox:[{mutationId:'keep-this-id'}]}},
   {store:createIdentityVault({name:'recovery-test-identity'}),value:{id:'keep-this-identity'}}
  ];
  const transaction=IDBDatabase.prototype.transaction,handles=new Set();let capture=true;
  IDBDatabase.prototype.transaction=function(...args){if(capture)handles.add(this);return transaction.apply(this,args);};
  try{
   const rows=[];
   for(const {store,value} of stores){
    handles.clear();await store.save(value);for(const handle of handles)handle.close();
    let error;try{await store.load('alice','room');}catch(e){error=e.code;}
    const saved=await store.load('alice','room');rows.push({error,saved});
   }
   capture=false;return rows;
  }finally{IDBDatabase.prototype.transaction=transaction;}
 });
 expect(result.map(r=>r.error)).toEqual(['STORAGE_FAILURE','STORAGE_FAILURE','STORAGE_FAILURE']);
 expect(result[0].saved.current).toBe('saved-game');expect(result[0].saved.games['saved-game'].revision).toBe(12);
 expect(result[1].saved.cursor).toBe(12);expect(result[1].saved.outbox).toEqual([{mutationId:'keep-this-id'}]);
 expect(result[2].saved.id).toBe('keep-this-identity');
});

test('an aborted write is not replayed and the saved record can be read on retry',async({page})=>{
 await page.goto('/game-shelf/play/#home');
 const result=await page.evaluate(async()=>{
  const {createRelayStore,emptyRecord}=await import('./relay/store.js'),store=createRelayStore({name:'recovery-abort-test'}),original={...emptyRecord('alice','room'),cursor:3};await store.save(original);
  const transaction=IDBDatabase.prototype.transaction;let abort=true;
  IDBDatabase.prototype.transaction=function(...args){const tx=transaction.apply(this,args);if(abort&&this.name==='recovery-abort-test'&&args[1]==='readwrite'){abort=false;queueMicrotask(()=>tx.abort());}return tx;};
  let error;try{await store.save({...original,cursor:4});}catch(e){error=e.code;}finally{IDBDatabase.prototype.transaction=transaction;}
  return {error,saved:await store.load('alice','room')};
 });
 expect(result.error).toBe('STORAGE_FAILURE');expect(result.saved.cursor).toBe(3);
});

test('Reconnect recovers the same offline game after its database handle closes',async({page,context})=>{
 await page.goto('/game-shelf/play/#home');await page.getByRole('button',{name:'New game',exact:true}).click();await page.getByLabel('Play mode',{exact:true}).selectOption('solo');await page.getByRole('button',{name:'Start solo game',exact:true}).click();await expect(page.locator('#board')).toBeVisible();
 const room=await page.evaluate(async()=>{const {client}=await import('./session.js');return (await client.inspect()).packet.roomId;});
 await context.setOffline(true);
 await page.evaluate(()=>{
  const transaction=IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction=function(...args){
   if(this.name==='game-shelf-offline-session-v1'){IDBDatabase.prototype.transaction=transaction;this.close();}
   return transaction.apply(this,args);
  };
  document.getElementById('refresh').click();
 });
 await expect(page.locator('.recovery')).toContainText('storage is unavailable');
 await page.getByRole('button',{name:'Reconnect',exact:true}).click();await expect(page.locator('.recovery')).toHaveCount(0);
 expect(await page.evaluate(async()=>{const {client}=await import('./session.js');return (await client.inspect()).packet.roomId;})).toBe(room);
 await expect(page.locator('#board')).toBeVisible();
});
