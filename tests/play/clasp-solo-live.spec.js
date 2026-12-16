import {test,expect} from './account-fixture.js';
test('LIVE: Solo via public CLASP creates and restores a client-owned Catan game',async({browser})=>{
 test.skip(process.env.GAME_SHELF_CLASP_SOLO_LIVE!=='1','Opt-in public relay execution.');test.setTimeout(90000);
 const context=await browser.newContext();let backend=0;
 await context.route(/https:\/\/(?:stefan-game-shelf\.lovable\.app|ppaixjqaixwnebhxfjeb\.supabase\.co)\//,route=>{backend++;return route.abort();});
 try{const page=await context.newPage();await page.goto('/game-shelf/play/#home');await page.getByRole('button',{name:'New game',exact:true}).click();await page.getByLabel('Play mode',{exact:true}).selectOption('solo-clasp');await page.getByLabel('Bot level',{exact:true}).selectOption('easy');await page.getByRole('button',{name:'Start solo game',exact:true}).click();await expect(page.locator('#board')).toBeVisible({timeout:60000});const before=await page.evaluate(async()=>{const {client}=await import('./session.js');return (await client.inspect()).packet.roomId;});await page.reload();await expect(page.locator('#board')).toBeVisible({timeout:30000});expect(await page.evaluate(async()=>{const {client}=await import('./session.js');return (await client.inspect()).packet.roomId;})).toBe(before);expect(backend).toBe(0);}finally{await context.close();}
});
