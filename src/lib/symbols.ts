import type { MarketSymbol } from '../types';

/**
 * Broker symbols may carry an exchange suffix (e.g. "NQZ5.CME") while the
 * chart uses the bare contract. Treat both spellings as the same instrument.
 */
export function sameSymbol(left: string, right: string): boolean {
  const normalizedLeft = left.trim().toUpperCase();
  const normalizedRight = right.trim().toUpperCase();
  return normalizedLeft === normalizedRight
    || normalizedLeft.split('.')[0] === normalizedRight.split('.')[0];
}

/** Full name of an instrument, such as "Bitcoin", when it adds something to the symbol. */
export function getSymbolName({ symbol, displayName }: MarketSymbol): string | undefined {
  return displayName && !sameSymbol(displayName, symbol) ? displayName : undefined;
}

/** Storage key for per-symbol state; empty symbols share a default bucket. */
export function getSymbolKey(symbol: string): string {
  return symbol.trim().toUpperCase() || '__default__';
}

/**
 * Storage key for state tied to one instrument from one data provider, such
 * as "BINANCE.BTCUSDT". Charts without a connected provider use "CSV".
 */
export function getProviderSymbolKey(sourceId: string | null | undefined, symbol: string): string {
  const provider = sourceId?.trim().toUpperCase() || 'CSV';
  return `${provider}.${getSymbolKey(symbol)}`;
}
