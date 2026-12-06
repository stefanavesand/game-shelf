// Device-local board framing. Zoom and pan never submit a game action.
export function createBoardNavigation() {
 let scope,zoom=1,x=0.5,y=0.5;
 const frames=new WeakMap();
 function paint(svg){
  const base=frames.get(svg);
  if(!base)return;
  const [left,top,width,height]=base,half=0.5/zoom;
  x=Math.max(half,Math.min(1-half,x));
  y=Math.max(half,Math.min(1-half,y));
  svg.setAttribute('viewBox',`${left+width*(x-half)} ${top+height*(y-half)} ${width/zoom} ${height/zoom}`);
  svg.dataset.zoomed=String(zoom>1);
 }
 function attach(svg,roomId){
  if(scope!==roomId){scope=roomId;zoom=1;x=0.5;y=0.5;}
  const bound=frames.has(svg);
  frames.set(svg,svg.getAttribute('viewBox').split(/\s+/).map(Number));
  paint(svg);
  if(bound)return;
  let drag=null,suppressClick=false;
  svg.addEventListener('pointerdown',event=>{
   suppressClick=false;
   if(zoom===1||!event.isPrimary||event.button!==0)return;
   drag={id:event.pointerId,x:event.clientX,y:event.clientY,moved:false};
  });
  svg.addEventListener('pointermove',event=>{
   if(drag?.id!==event.pointerId)return;
   const dx=event.clientX-drag.x,dy=event.clientY-drag.y;
   if(!drag.moved&&Math.hypot(dx,dy)<6)return;
   if(!drag.moved){drag.moved=true;svg.setPointerCapture(event.pointerId);}
   suppressClick=true;
   const scale=svg.getScreenCTM()?.a;
   if(scale){const [, ,width,height]=frames.get(svg);x-=dx/scale/width;y-=dy/scale/height;paint(svg);}
   drag.x=event.clientX;drag.y=event.clientY;
  });
  const stop=event=>{if(drag?.id===event.pointerId)drag=null;};
  svg.addEventListener('pointerup',stop);
  svg.addEventListener('pointercancel',stop);
  svg.addEventListener('click',event=>{if(suppressClick){suppressClick=false;event.stopImmediatePropagation();}},true);
  svg.addEventListener('keydown',event=>{
   if(zoom===1)return;
   const delta={ArrowLeft:[-0.1,0],ArrowRight:[0.1,0],ArrowUp:[0,-0.1],ArrowDown:[0,0.1]}[event.key];
   if(!delta)return;
   event.preventDefault();
   x+=delta[0];y+=delta[1];paint(svg);
  });
 }
 function toggle(svg){
  zoom=zoom===1?2:1;
  paint(svg);
  return zoom>1;
 }
 return {attach,toggle};
}
