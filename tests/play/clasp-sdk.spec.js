import {test,expect} from './account-fixture.js';
test('packaged CLASP SDK loads offline without a CDN request',async({browser})=>{
 const context=await browser.newContext();let external=0;await context.route(/^https:\/\//,route=>{external++;return route.abort();});
 try{const page=await context.newPage();await page.goto('/game-shelf/play/#home');await expect(page.locator('#offline-status')).toHaveText('Ready for offline',{timeout:30000});await context.setOffline(true);
 const result=await page.evaluate(async()=>{const {loadClasp}=await import('./network/clasp.js');const sdk=await loadClasp();return {constructor:typeof sdk,scripts:[...document.scripts].filter(s=>s.src.includes('clasp-core')).map(s=>({url:s.src,integrity:s.integrity}))};});
 expect(result.constructor).toBe('function');expect(result.scripts).toHaveLength(1);expect(new URL(result.scripts[0].url).pathname).toBe('/game-shelf/play/vendor/clasp-core-4.3.2.global.js');expect(result.scripts[0].integrity).toMatch(/^sha384-/);expect(external).toBe(0);
 }finally{await context.close();}
});
