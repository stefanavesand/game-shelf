// Origin: stefanavesand/OpenCatan game/engine/base/turn.ts; see docs/provenance/CATAN_SOURCE.json.
import {isIslandVoyage} from './islands.js';
import { getHexVertices, vertexKey, getHexEdges, edgeKey } from './geometry.js';
import { RESOURCES } from './economy.js';
import { score, updateScores } from './scoring.js';
const TERRAIN = { hills: 'brick', forest: 'lumber', mountains: 'ore', fields: 'grain', pasture: 'wool' };
function pirateOwners(state, hex) {
    const edges = new Set(getHexEdges(hex).map(edgeKey));
    return state.board.roads.filter(route => route.type === 'ship' && edges.has(edgeKey(route.edge))).map(route => route.playerId);
}
export function piratePlacements(state, playerId) {
    if (!isIslandVoyage(state)) return [];
    return state.board.tiles.filter(tile => tile.terrain === 'water' &&
        (tile.coord.q !== state.board.pirateLocation?.q || tile.coord.r !== state.board.pirateLocation?.r) &&
        (!state.game.settings.friendlyRobber || !pirateOwners(state,tile.coord).some(id => id !== playerId && score(state,id) <= 2)))
        .map(tile => tile.coord);
}
export function victims(state, hex, playerId, pirate = false) {
    const corners = pirate ? null : new Set(getHexVertices(hex).map(vertexKey));
    const owners = pirate ? pirateOwners(state,hex) : state.board.buildings.filter(b => corners.has(vertexKey(b.vertex))).map(b => b.playerId);
    return [...new Set(owners)].filter(id => id !== playerId).filter(id => {
        const player = state.players.players.find(p => p.id === id);
        return (player.resourceCount ?? RESOURCES.reduce((n, r) => n + player.resources[r], 0)) > 0;
    });
}
export function stealTargets(state, playerId) {
    const pirate = state.game.stealWithPirate === true;
    return victims(state, pirate ? state.board.pirateLocation : state.board.robberLocation, playerId, pirate);
}
export function robberPlacements(state, playerId) {
    return state.board.tiles.filter(tile => {
        if (tile.terrain === 'water' || (tile.coord.q === state.board.robberLocation.q && tile.coord.r === state.board.robberLocation.r))
            return false;
        if (!state.game.settings.friendlyRobber)
            return true;
        const corners = new Set(getHexVertices(tile.coord).map(vertexKey));
        return !state.board.buildings.some(b => b.playerId !== playerId && corners.has(vertexKey(b.vertex)) && score(state, b.playerId) <= 2);
    }).map(tile => tile.coord);
}
export function isTurnAction(action) {
    return ['ROLL_DICE', 'DISCARD_RESOURCES', 'MOVE_ROBBER', 'MOVE_PIRATE', 'STEAL_RESOURCE', 'SKIP_STEAL'].includes(action.type);
}
/** Entropy is supplied by the host; network clients can never choose dice or a
 * stolen card. No RNG/time/UI/storage calls are made by this module. */
export function applyTurn(input, action, playerId, randomInt) {
    const fail = (error) => ({ success: false, error });
    const player = input.players.players.find(p => p.id === playerId);
    if (!player)
        return fail('Unknown player');
    if (action.type !== 'DISCARD_RESOURCES' && playerId !== input.game.currentPlayerId)
        return fail('Not your turn');
    const state = structuredClone(input);
    const actor = state.players.players.find(p => p.id === playerId);
    const afterRobber = () => state.game.lastRoll ? 'main' : 'roll';
    switch (action.type) {
        case 'ROLL_DICE': {
            if (input.game.phase !== 'roll' || input.game.lastRoll)
                return fail('Cannot roll dice in this phase');
            const die1 = randomInt(6) + 1, die2 = randomInt(6) + 1;
            state.game.lastRoll = { die1, die2, total: die1 + die2 };
            if (die1 + die2 === 7) {
                state.game.pendingDiscard = state.players.players.filter(p => RESOURCES.reduce((sum, r) => sum + p.resources[r], 0) > state.game.settings.discardLimit).map(p => p.id);
                state.game.discardAmounts = Object.fromEntries(state.game.pendingDiscard.map(id => {
                    const hand = state.players.players.find(p => p.id === id).resources;
                    return [id, Math.floor(RESOURCES.reduce((sum, r) => sum + hand[r], 0) / 2)];
                }));
                state.game.phase = state.game.pendingDiscard.length ? 'discard' : 'robber-move';
            }
            else {
                for (const resource of RESOURCES) {
                    const payouts = new Map();
                    for (const tile of state.board.tiles) {
                        if (tile.number !== die1 + die2 || TERRAIN[tile.terrain] !== resource
                            || (tile.coord.q === state.board.robberLocation.q && tile.coord.r === state.board.robberLocation.r))
                            continue;
                        const corners = new Set(getHexVertices(tile.coord).map(vertexKey));
                        for (const building of state.board.buildings)
                            if (corners.has(vertexKey(building.vertex))) {
                                payouts.set(building.playerId, (payouts.get(building.playerId) ?? 0) + (building.type === 'city' ? 2 : 1));
                            }
                    }
                    const needed = [...payouts.values()].reduce((sum, count) => sum + count, 0);
                    if (needed > state.game.bank[resource] && payouts.size > 1)
                        continue;
                    for (const [id, amount] of payouts) {
                        const granted = Math.min(amount, state.game.bank[resource]);
                        const recipient = state.players.players.find(p => p.id === id);
                        recipient.resources[resource] += granted;
                        recipient.totalResourcesCollected += granted;
                        state.game.bank[resource] -= granted;
                    }
                }
                state.game.phase = 'main';
            }
            break;
        }
        case 'DISCARD_RESOURCES': {
            if (input.game.phase !== 'discard' || !input.game.pendingDiscard.includes(playerId))
                return fail('You do not need to discard');
            const resources = action.resources;
            if (!resources || typeof resources !== 'object' || Object.entries(resources).some(([r, n]) => !RESOURCES.includes(r) || !Number.isSafeInteger(n) || n < 0))
                return fail('Invalid discard resources');
            const count = RESOURCES.reduce((sum, r) => sum + (resources[r] ?? 0), 0);
            const expected = input.game.discardAmounts?.[playerId] ?? Math.floor(RESOURCES.reduce((sum, r) => sum + actor.resources[r], 0) / 2);
            if (count !== expected || RESOURCES.some(r => (resources[r] ?? 0) > actor.resources[r]))
                return fail(`Must discard exactly ${expected} owned cards`);
            for (const resource of RESOURCES) {
                actor.resources[resource] -= resources[resource] ?? 0;
                state.game.bank[resource] += resources[resource] ?? 0;
            }
            state.game.pendingDiscard = state.game.pendingDiscard.filter(id => id !== playerId);
            delete state.game.discardAmounts?.[playerId];
            if (!state.game.pendingDiscard.length)
                state.game.phase = 'robber-move';
            break;
        }
        case 'MOVE_ROBBER': {
            if (input.game.phase !== 'robber-move')
                return fail('Cannot move robber in this phase');
            const hex = action.hex;
            const tile = hex && state.board.tiles.find(t => t.coord.q === hex.q && t.coord.r === hex.r && t.terrain !== 'water');
            if (!tile || (hex.q === state.board.robberLocation.q && hex.r === state.board.robberLocation.r))
                return fail('Invalid robber location');
            if (!robberPlacements(state, playerId).some(v => v.q === hex.q && v.r === hex.r))
                return fail('Friendly robber protects this player');
            if (isIslandVoyage(state)) state.game.stealWithPirate = false;
            state.board.robberLocation = hex;
            state.board.tiles.forEach(t => { t.hasRobber = t.id === tile.id; });
            state.game.phase = victims(state, hex, playerId).length ? 'robber-steal' : afterRobber();
            break;
        }
        case 'MOVE_PIRATE': {
            const hex = action.hex;
            if (input.game.phase !== 'robber-move' || !hex ||
                !piratePlacements(input,playerId).some(tile => tile.q === hex.q && tile.r === hex.r))
                return fail('Choose an eligible sea hex for the pirate.');
            state.board.pirateLocation = hex;
            state.board.tiles.forEach(tile => { tile.hasPirate = tile.coord.q === hex.q && tile.coord.r === hex.r; });
            state.game.stealWithPirate = true;
            state.game.phase = stealTargets(state,playerId).length ? 'robber-steal' : afterRobber();
            break;
        }
        case 'STEAL_RESOURCE': {
            if (input.game.phase !== 'robber-steal' || !stealTargets(input, playerId).includes(action.victimId))
                return fail('Invalid steal target');
            const victim = state.players.players.find(p => p.id === action.victimId);
            const cards = RESOURCES.flatMap(r => Array(victim.resources[r]).fill(r));
            const stolen = cards[randomInt(cards.length)];
            victim.resources[stolen]--;
            actor.resources[stolen]++;
            actor.timesRobbed++;
            victim.timesWasRobbed++;
            state.game.phase = afterRobber();
            break;
        }
        case 'SKIP_STEAL':
            if (input.game.phase !== 'robber-steal' || stealTargets(input, playerId).length)
                return fail('Choose an eligible victim');
            state.game.phase = afterRobber();
            break;
        default: return fail('Unsupported turn action');
    }
    updateScores(state);
    return { success: true, state };
}
