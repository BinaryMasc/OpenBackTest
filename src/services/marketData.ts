import type { Candle, MarketSymbol } from '../types';
import type { ExecutionConnection } from './execution';
import type { Trade } from './orderFlow';

export interface MarketDataSubscription {
  close: () => void;
}

export type MarketDataConnectionStatus = 'connected' | 'disconnected';

export interface MarketDataConnectionOptions {
  credentials?: Record<string, string>;
  settings?: Record<string, string | number | boolean>;
  /**
   * Cancels a connection attempt that has not produced a connection yet.
   * Established connections continue to use their own `close` method.
   */
  signal?: AbortSignal;
}

/**
 * An active connection to a market-data provider.
 *
 * Order routing is deliberately not part of this contract. A provider that
 * supports it can expose a separate execution interface through the optional
 * connection hook without making chart data responsible for sending orders.
 */
export interface MarketDataConnection {
  readonly sourceId: string;
  readonly sourceName: string;

  listSymbols: () => Promise<MarketSymbol[]>;
  /**
   * Optional full names by symbol, for providers that load them separately.
   * They are requested after connecting, so they never delay the chart.
   */
  fetchSymbolNames?: () => Promise<ReadonlyMap<string, string>>;
  fetchHistoricalCandles: (symbol: string, interval?: string, limit?: number, signal?: AbortSignal) => Promise<Candle[]>;
  subscribeCandles: (
    symbol: string,
    interval: string,
    onCandle: (candle: Candle) => void
  ) => MarketDataSubscription;
  /** Optional individual trades for order-flow indicators. */
  subscribeTrades?: (
    symbol: string,
    onTrades: (trades: Trade[]) => void,
    onError?: (error: Error) => void
  ) => MarketDataSubscription;
  /**
   * Optional transport-level status notifications. Polling providers do not
   * need to implement this because their candle subscription owns the retry
   * loop, while socket-backed providers can report an unexpected disconnect.
   */
  subscribeStatus?: (
    onStatusChange: (status: MarketDataConnectionStatus) => void
  ) => MarketDataSubscription;
  /**
   * Providers that also expose broker execution can share their authenticated
   * connection with the live-account mode. Market-data-only providers leave
   * this undefined.
   */
  getExecutionConnection?: () => ExecutionConnection;
  close: () => void;
}

/**
 * Provider factory used by the application store. Providers can be added to
 * the registry without changing the chart or simulation code.
 */
export interface MarketDataSource {
  readonly id: string;
  readonly name: string;
  readonly requiresCredentials?: boolean;
  connect: (options?: MarketDataConnectionOptions) => Promise<MarketDataConnection>;
}
