import { TIMEFRAME_SECONDS, type Timeframe } from '../types';
import type { SeriesFeed, SeriesPoint } from './indicatorSeries';

const PAGE = 500;
/** Binance keeps 30 days of open interest history and rejects older requests. */
const RETENTION_MS = 30 * 86_400_000;

/** Binance has no snapshots below five minutes or above one day. */
const PERIODS: Record<Timeframe, Exclude<Timeframe, '1m' | '1w'>> = {
  '1m': '5m', '5m': '5m', '15m': '15m', '1h': '1h', '4h': '4h', '1d': '1d', '1w': '1d',
};

async function getJson(path: string, params: Record<string, string>, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(`https://fapi.binance.com/${path}?${new URLSearchParams(params)}`, { signal });
  if (!response.ok) throw new Error(`Binance open interest HTTP ${response.status}`);
  return response.json();
}

function toPoint(time: unknown, value: unknown): SeriesPoint {
  const point = { time: Number(time), value: Number(value) };
  if (!Number.isFinite(point.time) || !Number.isFinite(point.value)) throw new Error('Unexpected Binance open interest');
  return point;
}

/** Pages backwards from the latest snapshot until `since`, or as far as Binance keeps them. */
async function fetchHistory(symbol: string, timeframe: Timeframe, since: number, signal: AbortSignal): Promise<SeriesPoint[]> {
  const period = PERIODS[timeframe];
  const periodMs = TIMEFRAME_SECONDS[period] * 1000;
  const now = Date.now();
  const oldest = Math.max(since, now - RETENTION_MS + periodMs);
  let points: SeriesPoint[] = [];
  let end = now;
  while (end >= oldest) {
    const limit = Math.min(PAGE, Math.ceil((end - oldest) / periodMs) + 1);
    const rows = await getJson('futures/data/openInterestHist', {
      symbol, period, limit: String(limit), ...(points.length > 0 && { endTime: String(end) }),
    }, signal);
    if (!Array.isArray(rows)) throw new Error('Unexpected Binance open interest');
    const page = (rows as { timestamp: number; sumOpenInterest: string }[])
      .map(row => toPoint(row.timestamp, row.sumOpenInterest))
      .filter(point => !points.length || point.time < points[0].time);
    if (!page.length) break;
    points = [...page, ...points];
    end = page[0].time - 1;
    if (rows.length < limit) break;
  }
  return points;
}

/** Open interest in coins: periodic snapshots followed by live readings. */
export const openInterestFeed: SeriesFeed = {
  refreshMs: 15_000,
  open: ({ symbol, timeframe, from }) => {
    const periodMs = TIMEFRAME_SECONDS[PERIODS[timeframe]] * 1000;
    let history: SeriesPoint[] = [];
    let live: SeriesPoint[] = [];

    return async signal => {
      const last = history.at(-1);
      const [fresh, current] = await Promise.all([
        !last || Date.now() >= last.time + periodMs ? fetchHistory(symbol, timeframe, last?.time ?? from, signal) : [],
        getJson('fapi/v1/openInterest', { symbol }, signal) as Promise<{ time: number; openInterest: string }>,
      ]);
      if (fresh.length) history = [...history.filter(point => point.time < fresh[0].time), ...fresh];
      // Live readings only fill the time since the last published snapshot.
      const published = history.at(-1)?.time ?? 0;
      const latest = toPoint(current.time, current.openInterest);
      live = [...live.filter(point => point.time < latest.time), latest].filter(point => point.time > published);
      return { points: [...history, ...live], message: 'Live' };
    };
  },
};
