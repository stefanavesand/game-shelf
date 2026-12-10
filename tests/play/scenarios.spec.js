import {test,expect} from './account-fixture.js';

test('scenario choice preserves game configuration and Random Island resumes offline unchanged',async({browser})=>{
 const context=await browser.newContext({viewport:{width:390,height:844}});try{const page=await context.newPage();await page.goto('/game-shelf/play/#home');await page.getByRole('button',{name:'New game',exact:true}).click();await expect(page.getByLabel('Scenario',{exact:true})).toHaveValue('classic');await page.getByLabel('Scenario',{exact:true}).selectOption('random-island');await expect(page.locator('.scenario-preview')).toContainText('Red numbers never share an edge');await page.getByLabel('Game size').selectOption('4');await page.getByLabel('Play mode').selectOption('solo');await expect(page.getByLabel('Scenario',{exact:true})).toHaveValue('random-island');await expect(page.getByLabel('Game size')).toHaveValue('4');await page.getByRole('button',{name:'Start solo game',exact:true}).click();await expect(page.locator('#board')).toBeVisible();
 const read=()=>page.evaluate(async()=>{const {client}=await import('./session.js');const {packet:p}=await client.inspect();return {room:p.roomId,settings:p.view.state.game.settings,tiles:p.view.state.board.tiles,ports:p.view.state.board.ports,seats:p.members.length};});const before=await read();expect(before.settings.scenario).toEqual({id:'random-island',version:1});expect(before.seats).toBe(4);expect(before.tiles).toHaveLength(19);expect(before.ports).toHaveLength(9);
 await expect(page.locator('#offline-status')).toContainText('Ready for offline',{timeout:30000});await context.setOffline(true);await page.reload();await expect(page.locator('#board')).toBeVisible();const after=await read();expect(after).toEqual(before);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 }finally{await context.close();}
});

test('Island Voyage offers Hard, places a starting ship and survives an offline reload',async({browser})=>{
 const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
 try{
  const page=await context.newPage();
  await page.goto('/game-shelf/play/#home');
  await page.getByRole('button',{name:'New game',exact:true}).click();
  await page.getByLabel('Scenario',{exact:true}).selectOption('island-voyage');
  await page.getByLabel('Bot level',{exact:true}).selectOption('hard');
  await page.getByLabel('Play mode').selectOption('solo');
  await page.getByRole('button',{name:'Start solo game',exact:true}).click();
  const board=page.locator('#board'),zoom=page.getByRole('button',{name:'Zoom board'});
  await expect(page.getByRole('button',{name:/Hard score breakdown/})).toHaveCount(2);
  await expect(board).toBeVisible();
  const seams=await board.locator('[data-board-seam]').evaluateAll(lines=>lines.map(line=>line.dataset.boardSeam));
  expect(seams.length).toBeGreaterThan(100);
  expect(new Set(seams).size).toBe(seams.length);
  expect(await board.evaluate(svg=>{
   const gesture=new Event('gesturestart',{bubbles:true,cancelable:true});
   return !svg.dispatchEvent(gesture)&&getComputedStyle(svg.parentElement).touchAction==='none';
  })).toBe(true);
  await page.getByRole('button',{name:'Open menu'}).click();
  await page.getByRole('button',{name:'Help & rules',exact:true}).click();
  await expect(page.getByLabel('Rules',{exact:true})).toHaveValue('island');
  await page.getByLabel('Topic',{exact:true}).selectOption({label:'Shipping and moving ships'});
  await expect(page.locator('#help-content')).toContainText('Build ships on edges touching sea');
  await page.getByLabel('Rules',{exact:true}).selectOption('basic');
  await expect(page.getByRole('option',{name:'Shipping and moving ships',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'Close panel'}).click();
  const frame=await board.evaluate(svg=>{
   const box=svg.viewBox.baseVal;
   const sea=[...svg.querySelectorAll('[data-motion-tile]')].filter(tile=>!tile.querySelector('image'));
   return sea.some(tile=>{
    const bounds=tile.querySelector(':scope > polygon').getBBox();
    return bounds.x<box.x || bounds.x+bounds.width>box.x+box.width;
   });
  });
  expect(frame).toBe(true);
  const overview=await board.getAttribute('viewBox');
  await zoom.click();
  await expect(zoom).toHaveAttribute('aria-pressed','true');
  await expect(board).not.toHaveAttribute('viewBox',overview);
  await zoom.click();
  await expect(board).toHaveAttribute('viewBox',overview);
  const choices=board.getByRole('button',{name:/Board location/});
  await expect(choices.first()).toBeVisible({timeout:30000});
  const coast=await page.evaluate(async()=>{
   const {client}=await import('./session.js');
   const {getHexEdges,getVertexEdges,edgeKey}=await import('./catan/rules/geometry.js');
   const {packet:{view}}=await client.inspect();
   const coastEdges=new Set(view.state.board.tiles.filter(t=>t.terrain==='water').flatMap(t=>getHexEdges(t.coord).map(edgeKey)));
   return view.choices.findIndex(c=>c.type==='PLACE_SETTLEMENT'&&getVertexEdges(c.vertex).some(edge=>coastEdges.has(edgeKey(edge))));
  });
  expect(coast).toBeGreaterThanOrEqual(0);
  await choices.nth(coast).press('Enter');
  await page.getByRole('button',{name:'Confirm',exact:true}).click();
  await page.getByRole('button',{name:'Choose a ship',exact:true}).click();
  await board.getByRole('button',{name:/Board location.*Ship/}).first().press('Enter');
  await page.getByRole('button',{name:'Confirm',exact:true}).click();
  const myShip=()=>page.evaluate(async()=>{
   const {client}=await import('./session.js');
   const {packet:{view}}=await client.inspect();
   return view.state.board.roads.find(r=>r.type==='ship'&&r.playerId===view.you)??null;
  });
  await expect.poll(myShip).not.toBeNull();
  const before=await myShip();
  await expect(page.locator('#offline-status')).toContainText('Ready for offline',{timeout:30000});
  await context.setOffline(true);
  await page.reload();
  await expect(board).toBeVisible();
  expect(await myShip()).toEqual(before);
  await expect(board.locator('[data-ship]').first()).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  for(const viewport of [{width:820,height:1180},{width:1180,height:820}]){
   await page.setViewportSize(viewport);
   await expect(board).toBeVisible();
   await expect(zoom).toBeInViewport();
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
 }finally{await context.close();}
});

test('new game dropdowns keep their DOM identity and remember settings across reload',async({browser})=>{
 const context=await browser.newContext({viewport:{width:820,height:1180},hasTouch:true,isMobile:true});
 try{
  const page=await context.newPage();
  const options={'Scenario':'island-voyage-random','Robber rule':'normal','Game size':'4','Play mode':'solo','Bot level':'hard'};
  async function open(){await page.goto('/game-shelf/play/#home');await page.getByRole('button',{name:'New game',exact:true}).click();}
  await open();
  for(const [label,value] of Object.entries(options)){
   const select=page.getByLabel(label,{exact:true}),node=await select.elementHandle();
   await select.focus();
   await select.selectOption(value);
   expect(await node.evaluate(el=>el.isConnected&&document.activeElement===el)).toBe(true);
  }
  await expect(page.locator('.scenario-preview')).toContainText('Example layout');
  await page.goto('/game-shelf/play/#home');
  await page.reload();
  await page.getByRole('button',{name:'New game',exact:true}).click();
  for(const [label,value] of Object.entries(options))await expect(page.getByLabel(label,{exact:true})).toHaveValue(value);
  await page.getByRole('button',{name:'Start solo game',exact:true}).click();
  await expect(page.locator('#board')).toBeVisible();
  const read=()=>page.evaluate(async()=>{
   const {client}=await import('./session.js'),{packet}=await client.inspect();
   return {settings:packet.view.state.game.settings,tiles:packet.view.state.board.tiles,ports:packet.view.state.board.ports};
  });
  const before=await read();
  expect(before.settings).toMatchObject({scenario:{id:'island-voyage-random',version:1},friendlyRobber:false,playerCount:4,victoryPoints:12});
  await expect(page.locator('#offline-status')).toContainText('Ready for offline',{timeout:30000});
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#board')).toBeVisible();
  expect(await read()).toEqual(before);
 }finally{await context.close();}
});
