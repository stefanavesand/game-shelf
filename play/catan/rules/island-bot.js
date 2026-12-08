import {hardIslandDecision,ISLAND_HARD_MODEL} from './island-hard.js';
import {botDecision as baseDecision,settlementValue} from './bot.js';
import {validRoads,validSettlements} from './board.js';
import {roadLength} from './scoring.js';
import {validSetupSettlements} from './setup.js';
import {getHexEdges,getEdgeVertices,getVertexEdges,edgeKey,vertexKey} from './geometry.js';
import {isIslandVoyage,isOverseasVertex} from './islands.js';

function overseasDistances(state, playerId) {
    const targets = validSetupSettlements({...state, game:{...state.game, setupState:null}})
        .filter(vertex => isOverseasVertex(state,vertex)).map(vertexKey);
    const distances = new Map(targets.map(key => [key,0]));
    const frontier = [...targets];
    const blocked = new Set(state.board.buildings.filter(b => b.playerId !== playerId).map(b => vertexKey(b.vertex)));
    const taken = new Set(state.board.roads.filter(route => route.playerId !== playerId || route.type !== 'ship').map(route => edgeKey(route.edge)));
    const graph = new Map();
    for (const tile of state.board.tiles.filter(t => t.terrain === 'water')) {
        for (const edge of getHexEdges(tile.coord)) {
            if (taken.has(edgeKey(edge))) continue;
            const [a,b] = getEdgeVertices(edge).map(vertexKey);
            if (blocked.has(a) || blocked.has(b)) continue;
            graph.set(a,new Set([...(graph.get(a) ?? []),b]));
            graph.set(b,new Set([...(graph.get(b) ?? []),a]));
        }
    }
    for (const vertex of frontier) {
        for (const next of graph.get(vertex) ?? []) {
            if (distances.has(next)) continue;
            distances.set(next,distances.get(vertex)+1);
            frontier.push(next);
        }
    }
    return distances;
}
const sailing = new Set(['PLACE_SHIP','BUILD_SHIP','MOVE_SHIP']);
function bestBy(items,score){
    return items.reduce((best,item)=>!best||score(item)>score(best)?item:best,null);
}

function productiveRoads(state, player, choices) {
    const roads = choices.filter(choice => choice.type === 'BUILD_ROAD');
    if (!roads.length) return new Set();
    const id = player.id;
    const available = new Set(validSettlements(state,id).map(vertexKey));
    const award = state.game.longestRoad;
    const awardLength = Math.max(5, (award?.value ?? 0) + 1);
    const add = (position, edge) => ({
        ...position, board:{...position.board, roads:[...position.board.roads,{type:'road', playerId:id, edge}]},
    });
    const opensSite = next => validSettlements(next,id).some(vertex => !available.has(vertexKey(vertex)));
    const candidates = roads.map(choice => [choice,add(state,choice.edge)]);
    const direct = candidates.filter(([,next]) =>
        (player.settlementsRemaining > 0 && opensSite(next)) ||
        (award?.playerId !== id && roadLength(next,id) >= awardLength)
    );
    if (direct.length || available.size || player.settlementsRemaining <= 0 || player.roadsRemaining < 2)
        return new Set(direct.map(([choice])=>choice));
    // Reserve longer land expansion for positions without a settlement site.
    return new Set(candidates.filter(([,next]) =>
        validRoads(next,id).some(edge => opensSite(add(next,edge)))
    ).map(([choice])=>choice));
}

export function botDecision(view,level,hardModel) {
    const {state,you,choices}=view;
    if(!isIslandVoyage(state))return baseDecision(view,level);
    if(level==='hard'&&hardModel===ISLAND_HARD_MODEL)return hardIslandDecision(view,()=>botDecision(view,'standard'));
    const own=state.players.players.find(p=>p.id===you);
    const sailingChoices=choices.filter(c=>sailing.has(c.type));
    const roads=state.game.phase==='main'?productiveRoads(state,own,choices):null;
    const base=choices.filter(c=>!sailing.has(c.type)&&c.type!=='MOVE_PIRATE'&&
        (!roads||c.type!=='BUILD_ROAD'||roads.has(c)));
    const overseas=choices.filter(c=>c.type==='BUILD_SETTLEMENT'&&isOverseasVertex(state,c.vertex));
    if(!own.islandBonus&&overseas.length)return bestBy(overseas,c=>settlementValue(view,c.vertex));

    if(state.game.phase==='robber-move'){
        const pirates=choices.filter(c=>c.type==='MOVE_PIRATE');
        const affected=choice=>{
            const edges=new Set(getHexEdges(choice.hex).map(edgeKey));
            return state.board.roads.filter(r=>r.type==='ship'&&edges.has(edgeKey(r.edge)))
                .reduce((sum,r)=>sum+(r.playerId===you?-4:1),0);
        };
        const pirate=bestBy(pirates,affected);
        if(pirate&&(!base.length||affected(pirate)>=2))return pirate;
    }

    const setup=state.game.phase.startsWith('setup-');
    if(!own.islandBonus&&own.settlementsRemaining>0&&(sailingChoices.length||setup)){
        const distances=overseasDistances(state,you);
        const siteDistance=vertex=>distances.get(vertexKey(vertex))??Infinity;
        const edgeDistance=edge=>Math.min(...getEdgeVertices(edge).map(siteDistance));
        const sites=choices.filter(c=>c.type==='PLACE_SETTLEMENT');
        if(sites.length&&level!=='easy'){
            const values=new Map(sites.map(site=>[site,settlementValue(view,site.vertex)+Math.max(0,12-3*siteDistance(site.vertex))]));
            return bestBy(sites,c=>values.get(c));
        }
        const nearest=Math.min(Infinity,...state.board.roads.filter(route=>route.type==='ship'&&route.playerId===you).map(route=>edgeDistance(route.edge)));
        const ships=sailingChoices.filter(c=>edgeDistance(c.edge)<nearest&&edgeDistance(c.edge)<=(level==='easy'?1:3));
        if(ships.length){
            const candidate=bestBy(ships,c=>-edgeDistance(c.edge));
            const direct=base.some(c=>c.type==='BUILD_SETTLEMENT'||(c.type==='BUILD_CITY'&&edgeDistance(candidate.edge)>0));
            if(!direct)return candidate;
        }
    }

    if(!base.length)return choices[0];
    const action=baseDecision({...view,choices:base},level);
    if(!own.islandBonus&&own.settlementsRemaining>0&&state.game.phase==='main'&&
        ['END_TURN','TRADE_OFFER'].includes(action.type)){
        const targets=validSetupSettlements(state).filter(v=>isOverseasVertex(state,v));
        const seaEdges=new Set(state.board.tiles.filter(t=>t.terrain==='water').flatMap(t=>getHexEdges(t.coord).map(edgeKey)));
        const fleet=state.board.roads.some(r=>r.type==='ship'&&r.playerId===you);
        const berth=state.board.buildings.some(b=>b.playerId===you&&getVertexEdges(b.vertex).some(edge=>seaEdges.has(edgeKey(edge))));
        if(targets.length&&(fleet||berth)){
            const trade=base.find(c=>c.type==='BANK_TRADE'&&['lumber','wool'].includes(c.receive.resource)&&!own.resources[c.receive.resource]&&
                own.resources[c.give.resource]-c.give.amount>=1);
            if(trade)return trade;
        }
    }
    return action;
}
