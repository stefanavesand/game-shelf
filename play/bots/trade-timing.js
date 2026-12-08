import {pendingTradeRecipients} from '../catan/rules/session.js';

export const BOT_OFFER_MS = 5000;
export const HUMAN_BOT_OFFER_MS = 15000;
export const HUMAN_TRADE_HEAD_START_MS = 8000;
export const BOT_RESPONSE_MIN_MS = 2500;
export const BOT_RESPONSE_MAX_MS = 4750;

export function botOfferCancellation(snapshot, offerId) {
  const offer = snapshot.offer;
  if (!offerId || offer?.id !== offerId || !snapshot.seats.some(seat => seat.id === offer.from && seat.kind === 'bot')) return null;
  return {actor: offer.from, action: {type: 'TRADE_CANCEL', offerId}};
}

export function eligibleTradeBot(snapshot, actor, offerId) {
  return !!actor && !!snapshot.offer && snapshot.offer.id === offerId &&
    snapshot.seats.some(seat => seat.id === actor && seat.kind === 'bot') &&
    pendingTradeRecipients(snapshot.offer).includes(actor);
}
