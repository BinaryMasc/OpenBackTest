import type { Timeframe } from '../types';
import { createSharedPoll } from './sharedPoll';

export interface SeriesPoint {
  /** Unix time in milliseconds. */
  time: number;
  value: number;
}

export interface SeriesSnapshot {
  /** Ascending by time. */
  points: SeriesPoint[];
  message: string;
}

export interface SeriesRequest {
  symbol: string;
  timeframe: Timeframe;
  /** Start of the chart's first bar, in milliseconds. */
  from: number;
}

/** Supplies a time series that an indicator combines with the chart's bars. */
export interface SeriesFeed {
  refreshMs: number;
  /** Returns a loader that keeps its history, so each refresh only requests what is new. */
  open: (request: SeriesRequest) => (signal: AbortSignal) => Promise<SeriesSnapshot>;
}

const subscribe = createSharedPoll<SeriesSnapshot>();

/** Charts showing the same bars share a poll. A failed refresh keeps the points already shown. */
export function subscribeIndicatorSeries(
  feed: SeriesFeed, request: SeriesRequest, listener: (snapshot: SeriesSnapshot) => void,
): () => void {
  return subscribe(feed, `${request.symbol}:${request.timeframe}:${request.from}`, () => ({
    refreshMs: feed.refreshMs,
    timeoutMs: 30_000,
    retryMs: 60_000,
    load: feed.open(request),
    onError: (reason, previous) => ({
      points: previous?.points ?? [], message: `Data unavailable · ${reason} · retrying`,
    }),
  }), listener);
}
