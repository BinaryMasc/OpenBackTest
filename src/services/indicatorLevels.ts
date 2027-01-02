import type { LiquidationHeatmap } from './liquidationHeatmap';
import { createSharedPoll } from './sharedPoll';

/** A price level from the latest public snapshot. colorKey refers to an indicator setting. */
export interface IndicatorLevel {
  price: number;
  label: string;
  colorKey?: string;
  visibleWhen?: string;
  notionalUsd?: number;
}

export interface LevelFeed {
  refreshMs: number;
  load: (symbol: string, signal: AbortSignal) => Promise<IndicatorLevel[] | LevelSnapshot>;
}

export interface LevelSnapshot {
  levels: IndicatorLevel[];
  heatmap?: LiquidationHeatmap;
  message: string;
  attribution?: { text: string; url: string };
}

const subscribe = createSharedPoll<LevelSnapshot>();

/** Charts displaying the same instrument share a poll. A failed refresh clears the levels. */
export function subscribeIndicatorLevels(feed: LevelFeed, symbol: string, listener: (snapshot: LevelSnapshot) => void) {
  return subscribe(feed, symbol, () => ({
    refreshMs: feed.refreshMs,
    timeoutMs: 20_000,
    load: async signal => {
      const result = await feed.load(symbol, signal);
      return Array.isArray(result)
        ? { levels: result, message: result.length ? 'Live' : 'No qualifying levels' }
        : result;
    },
    onError: reason => ({ levels: [], message: `Data unavailable · ${reason} · retrying` }),
  }), listener);
}
