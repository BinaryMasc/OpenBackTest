import type { MarketSymbol } from '../types';
import type { MarketDataConnection } from './marketData';

/** One executed trade. The side is the aggressor: 'buy' lifted the offer, 'sell' hit the bid. */
export interface Trade {
  /** Unix time in milliseconds. */
  time: number;
  price: number;
  /** Coins or contracts. */
  size: number;
  side: 'buy' | 'sell';
}

export interface OrderFlowInstrument {
  sourceId: string | null;
  symbol: string;
  assetType?: MarketSymbol['assetType'];
}

export interface OrderFlowSink {
  /** Batches may arrive out of order, but every trade must be delivered exactly once. */
  onTrades: (trades: Trade[]) => void;
  onStatus: (status: string) => void;
}

/**
 * Supplies trades for the instruments it recognizes, independently of the chart's
 * candle feed. Add one to orderFlowRegistry.ts to enable every order-flow indicator
 * for a new market.
 */
export interface OrderFlowSource {
  readonly id: string;
  readonly name: string;
  /** Ranks trades for big-trade filters and labels, such as USD notional or contracts. */
  readonly measure: { unit: 'USD' | 'contracts'; of: (trade: Pick<Trade, 'price' | 'size'>) => number };
  supports: (instrument: OrderFlowInstrument) => boolean;
  /** Deliver trades until the signal aborts. The source owns history and reconnection. */
  start: (
    instrument: OrderFlowInstrument,
    connection: MarketDataConnection | null,
    sink: OrderFlowSink,
    signal: AbortSignal,
  ) => void;
}
