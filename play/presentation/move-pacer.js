import {MOTION_DEFAULTS,motionInterval} from './motion-settings.js';
import {BOT_RESPONSE_MIN_MS,BOT_RESPONSE_MAX_MS,HUMAN_BOT_OFFER_MS,HUMAN_TRADE_HEAD_START_MS} from '../bots/trade-timing.js';
import {pendingTradeRecipients} from '../catan/rules/session.js';

// Foreground pacing leaves headless games and the replicated rules deterministic.
export const BOT_ACTION_MS=MOTION_DEFAULTS.gapMs;
export const DICE_ACTION_MS=motionInterval('roll dice');
export function createMovePacer({now=Date.now,delay=BOT_ACTION_MS,random=Math.random,storage=globalThis.localStorage}={}){
 let key=null,due=0,changed=0,trade=null,tradeRetry=0;
 function observeTrade(packet){
  const offer=packet?.view?.offer;
  if(!offer||!packet.botTradeCoordinator){trade=null;tradeRetry=0;return;}
  const token=JSON.stringify([packet.roomId,offer.id]);
  if(trade?.token===token)return;
  const storeKey='game-shelf-bot-trade-v3:'+packet.roomId;
  let stored;try{stored=JSON.parse(storage?.getItem(storeKey)||'null');}catch{}
  if(stored?.token===token){trade=stored;tradeRetry=0;return;}
  const started=now(),bots=packet.view.seats.filter(seat=>seat.kind==='bot');
  const botOffer=bots.some(seat=>seat.id===offer.from);
  const pending=pendingTradeRecipients(offer);
  const humanPending=packet.view.seats.some(seat=>seat.kind==='human'&&pending.includes(seat.id));
  const responses=bots.filter(seat=>pending.includes(seat.id))
    .map(seat=>({actor:seat.id,at:started+(humanPending?HUMAN_TRADE_HEAD_START_MS:0)+BOT_RESPONSE_MIN_MS+
      Math.floor(Math.max(0,Math.min(1,random()))*(BOT_RESPONSE_MAX_MS-BOT_RESPONSE_MIN_MS))}))
    .sort((a,b)=>a.at-b.at);
  trade={token,expires:botOffer?started+(humanPending?HUMAN_BOT_OFFER_MS:0):null,responses};
  tradeRetry=0;
  try{storage?.setItem(storeKey,JSON.stringify(trade));}catch{}
 }
 function observe(packet){
  observeTrade(packet);
  const next=packet?.ok&&packet.view?`${packet.roomId}:${packet.revision}`:null;
  if(next!==key){tradeRetry=0;key=next;changed=now();due=changed+Math.max(delay,motionInterval(packet?.view?.history?.at(-1)?.message));}
 }
 function nextTrade(packet){
  if(!trade)return null;
  const offer=packet.view.offer;
  const pending=pendingTradeRecipients(offer);
  // Release bot responses and cancellation as soon as the last human has replied.
  const waitingForHuman=packet.view.seats.some(seat=>seat.kind==='human'&&pending.includes(seat.id));
  if(waitingForHuman&&trade.expires!==null&&now()>=trade.expires)return {at:trade.expires,expireOfferId:offer.id};
  const response=trade.responses.find(item=>pending.includes(item.actor));
  if(response)return {at:waitingForHuman?response.at:now(),tradeActor:response.actor,tradeOfferId:offer.id};
  return trade.expires===null?null:{at:waitingForHuman?trade.expires:now(),expireOfferId:offer.id};
 }
 return {
  observe,
  hasTradeWork(packet){observe(packet);return !!nextTrade(packet);},
  remaining(packet){observe(packet);const next=nextTrade(packet);return Math.max(0,(next?Math.max(next.at,tradeRetry):due)-now());},
  takeTrade(packet){
   observe(packet);const next=nextTrade(packet);
   if(!next||now()<Math.max(next.at,tradeRetry))return null;
   tradeRetry=now()+delay;const {at,...command}=next;return command;
  },
  takeBudget(packet){observe(packet);if(trade||!packet?.botWorkPending||now()<due)return 0;due=now()+delay;return 1;},
  recentlyChanged(){return now()-changed<15000;},
  reset(){key=null;due=changed=0;}
 };
}
