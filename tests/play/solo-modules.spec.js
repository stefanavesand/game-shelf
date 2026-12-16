import {test,expect} from './account-fixture.js';
const root='/game-shelf/play/';
async function open(browser,{relay=false}={}){
 const context=await browser.newContext();let backend=0;
 await context.route(/^https:\/\//,route=>{backend++;return route.abort();});
 if(relay)await context.addInitScript(()=>{
  const clients=new Set();window.claspFrames=0;
  window.CLASP={Clasp:class{
   constructor(){this.handlers={};this.connected=false;}
   onConnect(f){this.handlers.connect=f;}onDisconnect(f){this.handlers.disconnect=f;}
   async connect(){this.connected=true;clients.add(this);this.handlers.connect();}
   on(pattern,callback){this.prefix=pattern.slice(0,-2);this.listener=callback;}
   set(address,value){for(const c of clients)if(address.startsWith(c.prefix))queueMicrotask(()=>c.listener(structuredClone(value)));}
   emit(address,value){window.claspFrames++;for(const c of clients)if(address.startsWith(c.prefix))queueMicrotask(()=>c.listener(structuredClone(value)));}
   close(){clients.delete(this);this.connected=false;this.handlers.disconnect?.();}
  }};
 });
 const page=await context.newPage();await page.goto(root+'#home');await expect(page.getByRole('button',{name:'New game',exact:true})).toBeEnabled();return {context,page,backend:()=>backend};
}
async function start(page,mode){await page.getByRole('button',{name:'New game',exact:true}).click();await page.getByLabel('Play mode',{exact:true}).selectOption(mode);await page.getByLabel('Bot level',{exact:true}).selectOption('easy');await page.getByRole('button',{name:'Start solo game',exact:true}).click();await expect(page.locator('#board')).toBeVisible();await expect.poll(()=>page.evaluate(async()=>{const {client}=await import('./session.js');return (await client.inspect()).packet?.botWorkPending;}),{timeout:20000}).toBe(false);}
async function saved(page){return page.evaluate(async()=>{const {client}=await import('./session.js');const p=(await client.inspect()).packet;return {room:p.roomId,revision:p.revision,you:p.you,mode:p.playMode};});}

test('new Solo runs through loopback, creates no network requests and resumes offline after reload',async({browser})=>{
 const f=await open(browser);try{await expect(f.page.locator('#offline-status')).toHaveText('Ready for offline',{timeout:30000});await f.context.setOffline(true);await start(f.page,'solo');await expect(f.page.locator('#connection')).toHaveText('Local · saved');const before=await saved(f.page);expect(before.mode).toBe('solo');await f.page.reload();await expect(f.page.locator('#connection')).toHaveText('Local · saved');expect(await saved(f.page)).toEqual(before);expect(f.backend()).toBe(0);}finally{await f.context.close();}
});
test('Solo via CLASP uses signed relay frames, survives reload and offers connection measurements',async({browser})=>{
 const f=await open(browser,{relay:true});try{await start(f.page,'solo-clasp');await expect(f.page.locator('#connection')).toHaveText('Up to date');const before=await saved(f.page);expect(before.mode).toBe('solo-clasp');expect(before.you).toMatch(/^gskey1:/);expect(await f.page.evaluate(()=>window.claspFrames)).toBeGreaterThan(10);
 await f.page.locator('#room').click();await f.page.getByRole('button',{name:'Connection timing',exact:true}).click();await expect(f.page.getByText('message.append',{exact:true})).toBeAttached();await expect(f.page.locator('.connection-sample:visible')).not.toHaveCount(0);await f.page.getByRole('button',{name:'Close',exact:true}).click();await f.page.reload();await expect(f.page.locator('#connection')).toHaveText('Up to date');expect(await saved(f.page)).toEqual(before);expect(f.backend()).toBe(0);
 }finally{await f.context.close();}
});
test('offline and CLASP saved games retain their transport when switching and resuming',async({browser})=>{
 const f=await open(browser,{relay:true});try{await start(f.page,'solo');const offline=await saved(f.page);await f.page.locator('#room').click();await f.page.getByRole('button',{name:'Home',exact:true}).click();await start(f.page,'solo-clasp');const clasp=await saved(f.page);expect(clasp.room).not.toBe(offline.room);
 await f.page.evaluate(async room=>{const {client}=await import('./session.js');await client.resume(room,{botBudget:0});},offline.room);expect((await saved(f.page)).mode).toBe('solo');await f.page.reload();await expect(f.page.locator('#connection')).toHaveText('Local · saved');expect((await saved(f.page)).room).toBe(offline.room);
 await f.page.evaluate(async room=>{const {client}=await import('./session.js');await client.resume(room,{botBudget:0});},clasp.room);await f.page.reload();await expect(f.page.locator('#connection')).toHaveText('Up to date');expect((await saved(f.page)).room).toBe(clasp.room);expect(f.backend()).toBe(0);
 }finally{await f.context.close();}
});

test('new loopback Solo places human pieces and advances bots through individual shared-session revisions',async({browser})=>{
 test.setTimeout(60000);const f=await open(browser);try{await start(f.page,'solo');
 for(let i=0;i<2;i++){await expect(f.page.locator('#board [role=button]').first()).toBeVisible();await f.page.locator('#board [role=button]').first().click();await f.page.getByRole('button',{name:'Confirm',exact:true}).click();await expect(f.page.locator('#connection')).toHaveText('Local · saved');}
 await expect.poll(()=>f.page.evaluate(async()=>{const {client}=await import('./session.js');const p=(await client.inspect()).packet;return p.revision>2&&p.view.state.game.currentPlayerId===p.you&&!p.botWorkPending;}),{timeout:30000}).toBe(true);expect(f.backend()).toBe(0);
 }finally{await f.context.close();}
});

for(const mode of ['solo','solo-clasp'])test(`${mode} saves fence updates and incompatible cleanup targets their own module`,async({browser})=>{
 const f=await open(browser,{relay:mode==='solo-clasp'});try{await start(f.page,mode);const before=await saved(f.page),database=mode==='solo'?'game-shelf-offline-session-v1':'game-shelf-clasp-solo-v1';
 const result=await f.page.evaluate(async({database,before})=>navigator.locks.request('game-shelf-app-lifecycle',{mode:'exclusive'},async()=>{
  const {createRelayStore}=await import('./relay/store.js'),store=createRelayStore({name:database}),record=await store.load(before.you,before.room),engine=self.OFFLINE_ENGINE;
  record.outbox.push({message:{},request:null});await store.save(record);const pendingBlocked=!await self.GameShelfUpdateState.compatible(engine,{ignoreEnginePins:true});record.outbox=[];record.game.moduleDigest='previous-engine-fixture';await store.save(record);
  const found=await self.GameShelfUpdateState.incompatible(engine);const target=found.find(item=>item.roomId===before.room);await self.GameShelfUpdateState.discardIncompatible(engine,[target]);
  const index=await store.load(before.you,'@index'),removed=await store.load(before.you,before.room);return {pendingBlocked,kind:target.kind,abandoned:index.rooms[before.room].abandoned,snapshotKept:!!removed.game.state};
 }),{database,before});expect(result).toEqual({pendingBlocked:true,kind:mode==='solo'?'offline-session':'clasp-solo',abandoned:true,snapshotKept:true});
 }finally{await f.context.close();}
});
