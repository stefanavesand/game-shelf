// Original archipelago layout and ship rules.
import {edgeKey, getEdgeVertices, getHexEdges, getHexVertices, vertexKey} from './geometry.js';
import {generateBeginnerBoard} from './model.js';

export const ISLAND_SCENARIO = 'island-voyage';
export const RANDOM_ISLAND_SCENARIO = 'island-voyage-random';
export const isIslandScenario = id => id === ISLAND_SCENARIO || id === RANDOM_ISLAND_SCENARIO;
export const isIslandVoyage = state => isIslandScenario(state.game.settings?.scenario?.id);
const outerLand = [
    [-4, 1, 'forest', 5], [-4, 2, 'fields', 9],
    [4, -2, 'hills', 10], [4, -1, 'pasture', 4],
    [-1, -3, 'mountains', 11], [0, -4, 'pasture', 3],
    [1, 3, 'fields', 4], [0, 4, 'forest', 10],
].map(([q, r, terrain, number]) => ({id: `hex:${q}:${r}`, coord: {q, r}, terrain, number, hasRobber: false}));

export function islandTiles() {
    const land = [...generateBeginnerBoard(), ...outerLand];
    const occupied = new Set(land.map(t => t.id));
    const water = [];
    for (let r = -4; r <= 4; r++) {
        for (let q = -4; q <= 4; q++) {
            const id = `hex:${q}:${r}`;
            if (Math.abs(q + r) <= 4 && !occupied.has(id))
                water.push({id, coord: {q, r}, terrain: 'water', number: 0, hasRobber: false});
        }
    }
    return [...land, ...water];
}

export const isOutlyingIsland = coord => Math.max(Math.abs(coord.q), Math.abs(coord.r), Math.abs(coord.q + coord.r)) > 2;
export const isOverseasVertex = (state, vertex) => isIslandVoyage(state) && state.board.tiles.some(tile =>
    tile.terrain !== 'water' && isOutlyingIsland(tile.coord) && getHexVertices(tile.coord).some(v => vertexKey(v) === vertexKey(vertex))
);

export function validShips(state, playerId, movingShip) {
    if (!isIslandVoyage(state)) return [];
    const routes = state.board.roads.filter(route => route !== movingShip);
    const occupied = new Set(routes.map(route => edgeKey(route.edge)));
    const buildings = new Map(state.board.buildings.map(b => [vertexKey(b.vertex), b.playerId]));
    const shipVertices = new Set(routes.filter(r => r.type === 'ship' && r.playerId === playerId)
        .flatMap(r => getEdgeVertices(r.edge)).map(vertexKey));
    const pirate = state.board.pirateLocation;
    const blocked = new Set(pirate ? getHexEdges(pirate).map(edgeKey) : []);
    if (movingShip) blocked.add(edgeKey(movingShip.edge));
    const seaEdges = new Map(state.board.tiles.filter(t => t.terrain === 'water')
        .flatMap(t => getHexEdges(t.coord)).map(e => [edgeKey(e), e]));
    const setupVertex = state.game.setupState?.lastPlacedSettlement;
    return [...seaEdges].filter(([key, edge]) => !blocked.has(key) && !occupied.has(key) &&
        getEdgeVertices(edge).map(vertexKey).some(v => setupVertex
            ? v === vertexKey(setupVertex)
            : buildings.has(v) ? buildings.get(v) === playerId : shipVertices.has(v)))
        .map(([, edge]) => edge);
}

export function shipMoves(state, playerId) {
    if (!isIslandVoyage(state) || state.game.phase !== 'main' || state.game.shipMoved) return [];
    const ships = state.board.roads.filter(r => r.type === 'ship' && r.playerId === playerId);
    const pirate = state.board.pirateLocation;
    const blocked = new Set(pirate ? getHexEdges(pirate).map(edgeKey) : []);
    const ownBuildings = new Set(state.board.buildings.filter(b => b.playerId === playerId).map(b => vertexKey(b.vertex)));
    const ends = ships.flatMap(ship => getEdgeVertices(ship.edge).map(vertexKey));
    return ships.filter(ship => ship.builtTurn !== state.game.turn && !blocked.has(edgeKey(ship.edge)) &&
        getEdgeVertices(ship.edge).map(vertexKey).some(v => !ownBuildings.has(v) && ends.indexOf(v) === ends.lastIndexOf(v)))
        .flatMap(ship => validShips(state, playerId, ship).map(edge => ({type: 'MOVE_SHIP', from: ship.edge, edge})));
}
