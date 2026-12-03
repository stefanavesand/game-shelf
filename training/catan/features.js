// Economic feature contract v1. Browser-safe; no training or authority state.
import {RESOURCES} from '../../play/catan/rules/index.js';
import {getHexVertices,getHexEdges,getEdgeVertices,vertexKey,edgeKey} from '../../play/catan/rules/geometry.js';
import {bankRate} from '../../play/catan/rules/board.js';
export const FEATURE_SCHEMA='economic-candidates-v1';
export const ECONOMIC_TYPES=Object.freeze(['BUILD_ROAD','BUILD_SETTLEMENT','BUILD_CITY','BANK_TRADE','END_TURN']);
const terrains=['hills','forest','mountains','fields','pasture','desert'];
const cards=['knight','victoryPoint','roadBuilding','yearOfPlenty','monopoly'];
const types=ECONOMIC_TYPES;
const one=(value,values)=>values.map(v=>Number(v===value));
const pips=n=>n&&n!==7?6-Math.abs(7-n):0;
export function encode(view,actions){
 const s=view.state,board=s.board,players=s.players.players;
 const ids=[view.you,...players.filter(p=>p.id!==view.you).map(p=>p.id)];
 while(ids.length<4)ids.push(null);
 const owner=id=>id==null?0:ids.indexOf(id)+1;
 const tiles=[...board.tiles].sort((a,b)=>a.coord.r-b.coord.r||a.coord.q-b.coord.q);
 const vertices=[...new Map(tiles.flatMap(t=>getHexVertices(t.coord)).map(v=>[vertexKey(v),v])).values()].sort((a,b)=>vertexKey(a)<vertexKey(b)?-1:vertexKey(a)>vertexKey(b)?1:0);
 const edges=[...new Map(tiles.flatMap(t=>getHexEdges(t.coord)).map(e=>[edgeKey(e),e])).values()].sort((a,b)=>edgeKey(a)<edgeKey(b)?-1:edgeKey(a)>edgeKey(b)?1:0);
 if(vertices.length!==54||edges.length!==72)throw Error('Unsupported board topology');
 const own=players.find(p=>p.id===view.you);
 const production=vertex=>RESOURCES.map(r=>tiles.reduce((n,t)=>n+(RESOURCES[terrains.indexOf(t.terrain)]===r&&getHexVertices(t.coord).some(v=>vertexKey(v)===vertexKey(vertex))?pips(t.number)/36:0),0));
 // Terrain and resource orders match: brick, lumber, ore, grain, wool.
 const obs=[s.game.turn/200,(s.game.lastRoll?.total??0)/12,Number(s.game.settings.friendlyRobber)];
 for(const id of ids){const p=players.find(p=>p.id===id);obs.push(...(p?[p.victoryPoints/10,p.resourceCount/30,p.devCardCount/10,p.roadsRemaining/15,p.settlementsRemaining/5,p.citiesRemaining/4,p.armySize/10,p.longestRoadLength/15]:Array(8).fill(0)));}
 obs.push(...RESOURCES.map(r=>own.resources[r]/19),...RESOURCES.map(r=>s.game.bank[r]/19),...RESOURCES.map(r=>bankRate(s,view.you,r)/4));
 obs.push(...cards.map(type=>own.developmentCards.filter(c=>c.type===type&&!c.isPlayed).length/5));
 for(const t of tiles)obs.push(...one(t.terrain,terrains),t.number/12,Number(t.hasRobber));
 for(const v of vertices){const b=board.buildings.find(b=>vertexKey(b.vertex)===vertexKey(v));obs.push(...one(owner(b?.playerId),[0,1,2,3,4]),Number(b?.type==='city'));}
 for(const e of edges){const road=board.roads.find(r=>edgeKey(r.edge)===edgeKey(e));obs.push(...one(owner(road?.playerId),[0,1,2,3,4]));}
 for(const p of board.ports)obs.push(...one(p.type,['generic',...RESOURCES]));
 const features=actions.map(a=>{
  const v=a.vertex,e=a.edge;
  const f=[...one(a.type,types),...vertices.map(x=>Number(!!v&&vertexKey(x)===vertexKey(v))),...edges.map(x=>Number(!!e&&edgeKey(x)===edgeKey(e)))];
  f.push(...one(a.give?.resource,RESOURCES),...one(a.receive?.resource,RESOURCES),(a.give?.amount??0)/4,(a.receive?.amount??0));
  f.push(...(v?production(v):Array(5).fill(0)));
  if(e){const ends=getEdgeVertices(e);f.push(...RESOURCES.map((_,i)=>ends.reduce((n,v)=>n+production(v)[i],0)));}else f.push(...Array(5).fill(0));
  return f;
 });
 return {obs,features};
}
