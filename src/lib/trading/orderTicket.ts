import type { ExecutionInstrument, ExecutionQuote, OrderRequest, OrderSide } from '../../services/execution';
import { floorToStep, roundToStep } from './precision';

export type TicketKind = 'market' | 'limit' | 'bbo' | 'stop';

/** Order entry fields as typed. Empty text means the field is not used. */
export interface OrderTicket {
  kind: TicketKind;
  quantity: string;
  price: string;
  bestPrice: 'join' | 'cross';
  postOnly: boolean;
  reduceOnly: boolean;
  takeProfit: string;
  stopLoss: string;
}

export type TicketResult = { order: OrderRequest; error?: undefined } | { order?: undefined; error: string };

/** Checks that TP and SL sit on the correct sides of the entry. */
export function getBracketError(
  position: 'long' | 'short',
  entry: number | undefined,
  takeProfit?: number | null,
  stopLoss?: number | null
): string | null {
  const direction = position === 'long' ? 1 : -1;
  const reference = entry ?? stopLoss ?? undefined;
  if (takeProfit && reference && (takeProfit - reference) * direction <= 0) {
    return `Take profit must be ${position === 'long' ? 'above' : 'below'} ${reference}.`;
  }
  if (stopLoss && entry && (stopLoss - entry) * direction >= 0) {
    return `Stop loss must be ${position === 'long' ? 'below' : 'above'} ${entry}.`;
  }
  return null;
}

/** Reads optional text as a price: undefined when empty, NaN when invalid. */
export function parsePrice(text: string, instrument?: ExecutionInstrument): number | undefined {
  if (!text.trim()) return undefined;
  const value = roundToStep(Number(text), instrument?.tickSize);
  return Number.isFinite(value) && value > 0 ? value : NaN;
}

/** Turns the ticket into a provider-neutral order, or explains why it cannot be sent. */
export function buildOrder(
  ticket: OrderTicket,
  side: OrderSide,
  symbol: string,
  instrument?: ExecutionInstrument,
  quote?: ExecutionQuote | null
): TicketResult {
  const quantity = floorToStep(Number(ticket.quantity), instrument?.quantityStep);
  if (!Number.isFinite(quantity) || quantity <= 0) return { error: 'Enter a valid order size.' };
  if (instrument?.minQuantity && quantity < instrument.minQuantity) {
    return { error: `The minimum size is ${instrument.minQuantity} ${instrument.baseAsset ?? ''}`.trimEnd() + '.' };
  }

  const market = side === 'buy' ? quote?.ask : quote?.bid;
  const usesPrice = ticket.kind === 'limit' || ticket.kind === 'stop';
  const price = usesPrice ? parsePrice(ticket.price, instrument) : undefined;
  if (usesPrice && !price) return { error: `Enter a valid ${ticket.kind === 'stop' ? 'trigger' : 'limit'} price.` };
  if (ticket.kind === 'stop' && market && (price! - market) * (side === 'buy' ? 1 : -1) <= 0) {
    return { error: `A ${side} stop must be ${side === 'buy' ? 'above' : 'below'} the market.` };
  }

  // A marketable limit fills near the market, so its bracket is checked there.
  const entry = ticket.kind === 'limit' && market
    ? side === 'buy' ? Math.min(price!, market) : Math.max(price!, market)
    : price ?? market;
  if (instrument?.minNotional && entry && !ticket.reduceOnly && quantity * entry < instrument.minNotional) {
    return { error: `The minimum order value is ${instrument.minNotional} ${instrument.marginAsset ?? ''}`.trimEnd() + '.' };
  }

  const canBracket = ticket.kind !== 'stop' && !ticket.reduceOnly;
  const takeProfitPrice = canBracket ? parsePrice(ticket.takeProfit, instrument) : undefined;
  const stopLossPrice = canBracket ? parsePrice(ticket.stopLoss, instrument) : undefined;
  if (Number.isNaN(takeProfitPrice) || Number.isNaN(stopLossPrice)) return { error: 'Enter valid TP/SL prices.' };
  const bracketError = getBracketError(side === 'buy' ? 'long' : 'short', entry, takeProfitPrice, stopLossPrice);
  if (bracketError) return { error: bracketError };

  const isLimit = ticket.kind === 'limit' || ticket.kind === 'bbo';
  return {
    order: {
      symbol,
      side,
      quantity,
      orderType: isLimit ? 'limit' : ticket.kind === 'stop' ? 'stop' : 'market',
      ...(ticket.kind === 'limit' && { limitPrice: price }),
      ...(ticket.kind === 'stop' && { stopPrice: price }),
      ...(ticket.kind === 'bbo' && { bestPrice: ticket.bestPrice }),
      ...(ticket.postOnly && isLimit && !(ticket.kind === 'bbo' && ticket.bestPrice === 'cross') && { postOnly: true }),
      ...(ticket.reduceOnly && { reduceOnly: true }),
      ...(takeProfitPrice && { takeProfitPrice }),
      ...(stopLossPrice && { stopLossPrice }),
    },
  };
}

/** One-line summary shown before a live order is sent. */
export function describeOrder(order: OrderRequest): string {
  const type = order.bestPrice ? 'BBO' : order.orderType.replace('-', ' ').toUpperCase();
  const price = order.limitPrice ?? order.stopPrice;
  return [
    `${order.side.toUpperCase()} ${type} ${order.quantity} ${order.symbol}`,
    order.bestPrice && (order.bestPrice === 'join' ? 'at the best price on its side' : 'at the best opposite price'),
    price !== undefined && `@ ${price}`,
    order.postOnly && 'post-only',
    order.reduceOnly && 'reduce-only',
    order.takeProfitPrice && `TP ${order.takeProfitPrice}`,
    order.stopLossPrice && `SL ${order.stopLossPrice}`,
  ].filter(Boolean).join(' · ').replace(' · @', ' @');
}
