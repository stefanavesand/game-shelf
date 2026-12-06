import {isIslandVoyage} from '../catan/rules/islands.js';
import {botModelLabel} from '../bots/experimental/policy.js';
import {esc,button} from './html.js';
import {activityMarkup,activityEntry} from './activity.js';
const colors={red:'#b82923',blue:'#1469ac',orange:'#b58117',green:'#397252'};
// One stable component tree: only CSS placement responds to the viewport.
export function gameScreen({view:v,heading,description,actor,actors,resources,placements,actions,recovery,cards,offer,continueOffer,entries,flowActions='',saving=false,experimentalSeats=[],experimentalBot}){
 const g=v.state.game,roll=g.lastRoll,voyage=isIslandVoyage(v.state);
 const modelLabel=botModelLabel(experimentalBot);
 const mixed=experimentalSeats.length===1;
 const players=v.state.players.players.map(p=>{
  const bot=v.seats.find(s=>s.id===p.id&&s.kind==='bot');
  const label=bot?(experimentalSeats.includes(p.id)?modelLabel:mixed?'Standard':
   bot.level==='easy'?'Easy':bot.level==='hard'?'Hard':'Normal'):'';
  return `<button type="button" id="player-${esc(p.id)}" data-action="player:${esc(p.id)}" aria-label="${esc(p.name)}${label?' · '+label:''} score breakdown, ${g.finalScores?.[p.id]??p.victoryPoints} VP" data-player="${esc(p.id)}" class="player ${actors.includes(p.id)?'is-acting':''} ${p.id===v.you?'you':''}" style="--player-color:${colors[p.color]||colors.red}" title="${esc(p.name)}${label?' · '+label:''} · ${p.resourceCount} resources · ${p.devCardCount} cards"><strong>${esc(p.name)}${p.id===v.you?' · You':''}</strong>${label?`<span class="bot-policy-label">${label}</span>`:''}<span class="player-points">${g.finalScores?.[p.id]??p.victoryPoints} VP</span>${bot?'<span class="bot-tag" aria-label="Bot">Bot</span>':''}</button>`;
 }).join('');
 const records=entries??v.history.map(h=>{const e=activityEntry(v,h);if(h.revision===v.revision&&h.message==='roll dice')e.roll=g.lastRoll;return e;});
 const feed=activityMarkup(records);
 return `<section class="game-screen" aria-label="Game"><div class="players" style="--seats:${v.seats.length}" aria-label="Players">${players}</div><p class="actor-status sr-only" role="status">${esc(actor)}</p><div class="table-layout"><div class="board-column"><section class="board-wrap"><svg id="board" role="group" ${voyage?'tabindex="0" aria-label="Island board and legal placement choices. Use arrow keys to pan when zoomed."':'aria-label="Island board and legal placement choices"'}></svg>${voyage?'<button type="button" class="board-zoom" id="board-zoom" data-action="board-zoom" aria-pressed="false" aria-label="Zoom board" title="Zoom board">±</button>':''}</section></div><aside class="action-panel" aria-label="Your hand and turn actions"><section class="activity-panel"><h2>Game activity</h2><div id="activity-feed" class="activity-feed" role="region" aria-label="Game activity and current action" tabindex="0" data-scope="${esc(v.id+':'+v.you)}">${feed||'<p class="activity-empty">Your game is ready. Confirmed moves will appear here.</p><div class="motion-caption" hidden><span class="motion-message"></span><span class="motion-detail"></span><span class="motion-bank" hidden>Bank</span></div>'}<section class="action-entry" data-entry="action" aria-label="Current action" aria-busy="${saving}"><div class="turn-line"><h1>${esc(saving?'Saving your move…':heading)}</h1><p>${esc(saving?'Waiting for confirmation. Your choice is kept until it is saved.':description)}</p></div><div class="flow-controls">${placements||flowActions}${offer||''}${continueOffer||''}</div>${recovery?`<div class="game-recovery">${recovery}</div>`:''}</section></div><button type="button" id="activity-jump" data-action="activity-latest" hidden>New events ↓</button></section><section class="hand-panel" aria-label="Your hand and main actions"><div class="hand-strip">${resources}</div><div class="control-slot"><div class="action-buttons">${actions}</div></div></section></aside></div></section>`;
}
