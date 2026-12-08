import {bankRate, landEdges} from './board.js';
import {COSTS, RESOURCES} from './economy.js';
import {edgeKey, getEdgeVertices, getHexEdges, getHexVertices, getVertexEdges, vertexKey} from './geometry.js';
import {isOutlyingIsland} from './islands.js';
import {roadLength} from './scoring.js';
import {validSetupSettlements} from './setup.js';

export const ISLAND_HARD_MODEL = 'island-planner-v1';

const terrain = {hills:'brick', forest:'lumber', mountains:'ore', fields:'grain', pasture:'wool'};
const zero = () => Object.fromEntries(RESOURCES.map(resource => [resource, 0]));
const bestBy = (items, value) => items.map(item => ({item, value:value(item)}))
    .reduce((best, entry) => !best || entry.value > best.value ? entry : best, null)?.item;

function boardYields(board) {
    const sites = new Map(), overseas = new Set();
    for (const tile of board.tiles) {
        if (tile.terrain === 'water') continue;
        for (const vertex of getHexVertices(tile.coord)) {
            const key = vertexKey(vertex);
            if (isOutlyingIsland(tile.coord)) overseas.add(key);
            if (!sites.has(key)) sites.set(key, zero());
            const resource = terrain[tile.terrain];
            if (resource && tile.number) sites.get(key)[resource] += 6 - Math.abs(7 - tile.number);
        }
    }
    return {sites, overseas};
}

function productionValue(production) {
    const weights = {brick:0.91, lumber:1.04, ore:1.12, grain:1.24, wool:0.91};
    return RESOURCES.reduce((sum, resource) => {
        const pips = production[resource];
        return sum + weights[resource] * (Math.min(5,pips) + Math.max(0,pips-5)*0.45);
    }, 0);
}

const combined = (a,b) => Object.fromEntries(RESOURCES.map(r => [r,a[r]+b[r]]));

function setupSettlement(view, sites) {
    const {state,choices,you} = view;
    const sea = new Set(state.board.tiles.filter(t => t.terrain==='water').flatMap(t => getHexEdges(t.coord).map(edgeKey)));
    const owned = state.board.buildings.find(b => b.playerId === you);
    const value = (vertex, production) => productionValue(production) +
        (getVertexEdges(vertex).some(edge => sea.has(edgeKey(edge))) ? 1.65 : 0) +
        (state.board.ports.some(port => port.vertices.some(v => vertexKey(v)===vertexKey(vertex))) ? 0.6 : 0);
    if (owned) {
        const first = sites.get(vertexKey(owned.vertex));
        return bestBy(choices, choice => {
            const next = sites.get(vertexKey(choice.vertex));
            return value(choice.vertex,combined(first,next)) + productionValue(next)*0.13;
        });
    }
    const goesAgain = state.players.turnOrder.at(-1)===you;
    const pairs = choices.map(choice => {
        const key = vertexKey(choice.vertex), first = sites.get(key);
        const adjacent = new Set(getVertexEdges(choice.vertex).flatMap(getEdgeVertices).map(vertexKey));
        const partners = choices.filter(c => !adjacent.has(vertexKey(c.vertex)))
            .map(c => {
                const second = sites.get(vertexKey(c.vertex));
                return value(c.vertex,combined(first,second)) + (goesAgain ? productionValue(second)*0.23 : 0);
            }).sort((a,b)=>b-a);
        return {choice, value:value(choice.vertex,first)*(goesAgain ? 0.18 : 0.85) +
            (partners[goesAgain ? 0 : 6]??partners[0]??0)*(goesAgain ? 1 : 0.55)};
    });
    return bestBy(pairs, pair => pair.value)?.choice;
}

function routePaths(state, playerId, kind, edges, occupied, blocked) {
    const frontier = [], paths = new Map(), neighbors = new Map();
    const start = vertex => {
        const key = vertexKey(vertex);
        if (!blocked.has(key) && !paths.has(key)) {
            paths.set(key, []);
            frontier.push(key);
        }
    };
    for (const building of state.board.buildings) if (building.playerId===playerId) start(building.vertex);
    for (const route of state.board.roads) {
        if (route.playerId===playerId && route.type===kind)
            getEdgeVertices(route.edge).forEach(start);
    }
    const pirate = kind==='ship' && state.board.pirateLocation ?
        new Set(getHexEdges(state.board.pirateLocation).map(edgeKey)) : new Set();
    for (const edge of edges) {
        const key = edgeKey(edge);
        if (occupied.has(key) || pirate.has(key)) continue;
        const [a,b] = getEdgeVertices(edge).map(vertexKey);
        for (const [from,to] of [[a,b],[b,a]]) {
            if (blocked.has(from) || blocked.has(to)) continue;
            const list = neighbors.get(from) ?? [];
            list.push({to,edge});
            neighbors.set(from,list);
        }
    }
    for (const from of frontier) {
        const path = paths.get(from);
        if (path.length===3) continue;
        for (const {to,edge} of neighbors.get(from) ?? []) {
            if (paths.has(to)) continue;
            paths.set(to,[...path,edge]);
            frontier.push(to);
        }
    }
    return paths;
}

function settlementPlans(view, own, siteYields, production) {
    if (!own.settlementsRemaining) return [];
    const {state,you} = view;
    const occupied = new Set(state.board.roads.map(r => edgeKey(r.edge)));
    const blocked = new Set(state.board.buildings.filter(b => b.playerId!==you).map(b => vertexKey(b.vertex)));
    const enemies = new Set(state.board.roads.filter(r => r.playerId!==you).flatMap(r => getEdgeVertices(r.edge)).map(vertexKey));
    const sea = [...new Map(state.board.tiles.filter(t => t.terrain==='water').flatMap(t =>
        getHexEdges(t.coord).map(edge => [edgeKey(edge),edge]))).values()];
    const paths = [
        ['road',routePaths(state,you,'road',landEdges(state),occupied,blocked),own.roadsRemaining],
        ['ship',routePaths(state,you,'ship',sea,occupied,blocked),own.shipsRemaining],
    ];
    const plans = [];
    for (const vertex of validSetupSettlements(state)) {
        const key = vertexKey(vertex), site = siteYields.sites.get(key), bonus = !own.islandBonus && siteYields.overseas.has(key);
        const value = 5.2 + (bonus ? 8.5 : 0) + (productionValue(combined(production,site))-productionValue(production))*0.67;
        const contested = enemies.has(key) || getVertexEdges(vertex).some(edge => getEdgeVertices(edge).some(v => enemies.has(vertexKey(v))));
        for (const [kind,routes,pieces] of paths) {
            const path = routes.get(key);
            if (!path || path.length>pieces) continue;
            const action = path.length ? {type:kind==='ship'?'BUILD_SHIP':'BUILD_ROAD',edge:path[0]} : {type:'BUILD_SETTLEMENT',vertex};
            const cost = Object.fromEntries(RESOURCES.map(r => [r,(COSTS.settlement[r]??0)+path.length*(COSTS[kind][r]??0)]));
            plans.push({action,cost,value:value-(contested&&path.length ? 1.8 : 0),steps:path.length,points:bonus?3:1});
        }
    }
    return plans;
}

function choiceKey(choice) {
    return choice.edge ? choice.type+edgeKey(choice.edge) : choice.vertex ? choice.type+vertexKey(choice.vertex) : choice.type;
}

export function hardIslandDecision(view, fallback) {
    const {state,you,choices} = view, phase = state.game.phase;
    if (view.offer || !['setup-settlement-1','setup-settlement-2','main','road-building'].includes(phase)) return fallback();
    const own = state.players.players.find(p => p.id===you), siteYields = boardYields(state.board);
    if (phase.startsWith('setup-settlement')) {
        // With the first pick in a four-seat game, secure the strongest available
        // production site before the six intervening opponent placements.
        if (state.players.turnOrder.length===4 && state.players.turnOrder[0]===you)
            return fallback();
        return setupSettlement(view,siteYields.sites) ?? fallback();
    }
    const production = state.board.buildings.filter(b => b.playerId===you).reduce((total, b) => {
        const site = siteYields.sites.get(vertexKey(b.vertex));
        return combined(total,b.type==='city'?combined(site,site):site);
    },zero());
    const legal = new Map(choices.filter(c => ['BUILD_ROAD','BUILD_SHIP','BUILD_SETTLEMENT','BUILD_CITY','BUY_DEVELOPMENT_CARD'].includes(c.type))
        .map(choice => [choiceKey(choice),choice]));
    const plans = settlementPlans(view,own,siteYields,production);
    if (phase === 'road-building') {
        const route = bestBy(plans.filter(p => legal.has(choiceKey(p.action))),p => p.value/(1+p.steps));
        return route ? planAction(route,legal) : fallback();
    }
    for (const building of state.board.buildings) {
        if (!own.citiesRemaining || building.playerId!==you || building.type!=='settlement') continue;
        const site = siteYields.sites.get(vertexKey(building.vertex));
        plans.push({action:{type:'BUILD_CITY',vertex:building.vertex},cost:COSTS.city,
            value:5.7+(productionValue(combined(production,site))-productionValue(production))*0.82,steps:0,points:1});
    }
    if (state.game.developmentDeckCount) {
        const army = state.game.largestArmy?.playerId===you ? 0 : Math.min(3,own.armySize);
        plans.push({action:{type:'BUY_DEVELOPMENT_CARD'},cost:COSTS.development,value:3.0+army*0.62,steps:0,points:0});
    }
    const rivals = state.players.players.filter(p=>p.id!==you);
    const threshold = Math.max(5,1+Math.max(0,...rivals.map(p=>p.longestRoadLength)));
    if (state.game.longestRoad?.playerId!==you && own.longestRoadLength>=threshold-1) {
        for (const action of legal.values()) {
            if (!['BUILD_ROAD','BUILD_SHIP'].includes(action.type)) continue;
            const kind = action.type==='BUILD_SHIP'?'ship':'road';
            const next = {...state,board:{...state.board,roads:[...state.board.roads,{edge:action.edge,type:kind,playerId:you}]}};
            if (roadLength(next,you)>=threshold) plans.push({action,cost:COSTS[kind],value:9.1,steps:0,points:2});
        }
    }
    const winning = plans.find(plan => !plan.steps && own.victoryPoints+plan.points>=state.game.settings.victoryPoints &&
        legal.has(choiceKey(plan.action)));
    if (winning) return planAction(winning,legal);
    const deficit = (hand,cost) => RESOURCES.reduce((sum,r) => sum + Math.max(0,(cost[r]??0)-hand[r]) *
        (1+2/(2+production[r])),0);
    const ending = Math.max(own.victoryPoints,...rivals.map(p=>p.victoryPoints))>=9;
    const utility = (plan,hand) => (plan.value+(ending?plan.points*2:0)) /
        (2.1+deficit(hand,plan.cost)*0.92+plan.steps*0.85);
    const target = bestBy(plans,p=>utility(p,own.resources));
    const special = choices.find(c=>c.type==='PLAY_KNIGHT' && own.armySize>=2 &&
        state.game.largestArmy?.playerId!==you && own.armySize+1>(state.game.largestArmy?.value??2));
    if (special) return special;
    if (!target) return fallback();
    if (target.action.type==='BUILD_SHIP' && state.game.longestRoad?.playerId!==you) {
        const destination = edgeKey(target.action.edge);
        const move = choices.find(c => c.type==='MOVE_SHIP' && edgeKey(c.edge)===destination);
        if (move) return move;
    }
    const action = planAction(target,legal);
    if (action) return action;
    const afterTrade = trade => ({...own.resources,
        [trade.give.resource]:own.resources[trade.give.resource]-trade.give.amount,
        [trade.receive.resource]:own.resources[trade.receive.resource]+trade.receive.amount});
    const trades = choices.filter(c => c.type==='BANK_TRADE' && c.give.amount===bankRate(state,you,c.give.resource));
    const trade = bestBy(trades,c=>utility(target,afterTrade(c)));
    if (trade && utility(target,afterTrade(trade))>utility(target,own.resources)+0.01) return trade;
    const fallbackAction = fallback();
    if (['PLAY_KNIGHT','PLAY_ROAD_BUILDING','PLAY_YEAR_OF_PLENTY','PLAY_MONOPOLY'].includes(fallbackAction.type)) return fallbackAction;
    return choices.find(c=>c.type==='END_TURN') ?? fallbackAction;
}
const planAction = (plan,legal) => legal.get(choiceKey(plan.action));
