import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { subscribeIndicatorSeries, type SeriesSnapshot } from '../../src/services/indicatorSeries';
import { openInterestFeed } from '../../src/services/openInterest';
import { intrabarDeltaFeed } from '../../src/services/volumeDelta';

const FIVE = 300_000;
const NOW = Date.UTC(2026, 11, 31, 12, 2);
const signal = new AbortController().signal;

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/** Serves snapshots like Binance: the newest `limit` up to endTime, oldest first. */
function stubOpenInterest(oldest = 0) {
  const history: URLSearchParams[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const { pathname, searchParams } = new URL(input);
    if (pathname === '/fapi/v1/openInterest') return Response.json({ openInterest: '77.5', time: Date.now() });
    history.push(searchParams);
    const step = { '5m': FIVE, '1d': 86_400_000 }[searchParams.get('period')!]!;
    const end = Math.floor(Number(searchParams.get('endTime') ?? Date.now()) / step) * step;
    const rows = Array.from({ length: Number(searchParams.get('limit')) }, (_, i) => end - i * step)
      .filter(time => time >= oldest).reverse();
    return Response.json(rows.map(timestamp => ({ timestamp, sumOpenInterest: String(timestamp / step) })));
  }));
  return history;
}

describe('open interest feed', () => {
  it('pages back to the first bar, then only refreshes the live reading', async () => {
    const history = stubOpenInterest();
    const from = Math.floor(NOW / FIVE) * FIVE - 700 * FIVE;
    const load = openInterestFeed.open({ symbol: 'BTCUSDT', timeframe: '1m', from });
    const { points } = await load(signal);

    expect(history).toHaveLength(2);
    expect(points[0].time).toBeLessThanOrEqual(from);
    expect(points.at(-1)).toEqual({ time: NOW, value: 77.5 });
    const times = points.slice(0, -1).map(point => point.time);
    expect(times.every((time, i) => i === 0 || time - times[i - 1] === FIVE)).toBe(true);

    vi.setSystemTime(NOW + 15_000);
    expect((await load(signal)).points).toHaveLength(points.length + 1);
    expect(history).toHaveLength(2);

    // A new snapshot replaces the live readings before it.
    vi.setSystemTime(NOW + FIVE);
    expect((await load(signal)).points).toHaveLength(points.length + 1);
    expect(history).toHaveLength(3);
  });

  it('stops at the 30 days Binance keeps and uses daily snapshots for weekly bars', async () => {
    const history = stubOpenInterest(NOW - 30 * 86_400_000);
    const load = openInterestFeed.open({ symbol: 'ETHUSDT', timeframe: '1w', from: 0 });
    const { points } = await load(signal);
    expect(history).toHaveLength(1);
    expect(history[0].get('period')).toBe('1d');
    expect(points.length).toBeGreaterThan(28);
  });
});

describe('intrabar delta feed', () => {
  it('requests smaller candles once and then only the latest ones', async () => {
    const limits: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const params = new URL(input).searchParams;
      expect(params.get('interval')).toBe('1m');
      limits.push(params.get('limit')!);
      const minute = Math.floor(Date.now() / 60_000) * 60_000;
      return Response.json(Array.from({ length: Number(params.get('limit')) }, (_, i) => minute - i * 60_000).reverse()
        .map(time => [time, '1', '1', '1', '1', '10', 0, '0', 0, '7']));
    }));
    const load = intrabarDeltaFeed.open({ symbol: 'BTCUSDT', timeframe: '5m', from: NOW - 10 * 60_000 });
    const first = await load(signal);
    expect(first.points).toHaveLength(11);
    expect(first.points[0]).toEqual({ time: NOW - 10 * 60_000, value: 4 });
    vi.setSystemTime(NOW + 60_000);
    expect((await load(signal)).points).toHaveLength(12);
    expect(limits).toEqual(['11', '2']);
  });

  it('requests nothing on the 1m chart', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const load = intrabarDeltaFeed.open({ symbol: 'BTCUSDT', timeframe: '1m', from: 0 });
    expect(await load(signal)).toEqual({ points: [], message: 'Live · No wicks on 1m' });
    expect(fetch).not.toHaveBeenCalled();
  });
});

it('keeps points through a failed refresh, waits longer to retry, and stops on release', async () => {
  const points = [{ time: 1, value: 2 }];
  const load = vi.fn<(signal: AbortSignal) => Promise<SeriesSnapshot>>()
    .mockResolvedValueOnce({ points, message: 'Live' })
    .mockRejectedValueOnce(new Error('HTTP 429'))
    .mockResolvedValue({ points, message: 'Live' });
  const listener = vi.fn();
  const release = subscribeIndicatorSeries(
    { refreshMs: 1000, open: () => load }, { symbol: 'BTCUSDT', timeframe: '1h', from: 0 }, listener);
  await vi.advanceTimersByTimeAsync(1000);
  expect(listener).toHaveBeenLastCalledWith({ points, message: 'Data unavailable · HTTP 429 · retrying' });
  await vi.advanceTimersByTimeAsync(59_000);
  expect(load).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1000);
  expect(load).toHaveBeenCalledTimes(3);
  release();
  await vi.advanceTimersByTimeAsync(120_000);
  expect(load).toHaveBeenCalledTimes(3);
});

it('shares one poll between charts with the same bars and hands the latest points to new ones', async () => {
  const snapshot = { points: [{ time: 1, value: 2 }], message: 'Live' };
  const load = vi.fn(async (signal: AbortSignal) => { void signal; return snapshot; });
  const feed = { refreshMs: 1000, open: vi.fn(() => load) };
  const request = { symbol: 'BTCUSDT', timeframe: '1h' as const, from: 0 };
  const [first, second] = [vi.fn(), vi.fn()];
  const release = subscribeIndicatorSeries(feed, request, first);
  await vi.advanceTimersByTimeAsync(0);
  const releaseSecond = subscribeIndicatorSeries(feed, { ...request }, second);
  expect(second).toHaveBeenCalledWith(snapshot);
  expect(feed.open).toHaveBeenCalledTimes(1);
  const releaseOther = subscribeIndicatorSeries(feed, { ...request, timeframe: '4h' }, vi.fn());
  expect(feed.open).toHaveBeenCalledTimes(2);
  releaseOther();

  release();
  await vi.advanceTimersByTimeAsync(1000);
  expect(first).toHaveBeenCalledTimes(1);
  expect(second).toHaveBeenCalledTimes(2);
  releaseSecond();
  expect(load.mock.lastCall![0].aborted).toBe(true);

  // Releasing twice must not stop a newer poll with the same key.
  const third = subscribeIndicatorSeries(feed, request, vi.fn());
  releaseSecond();
  const calls = feed.open.mock.calls.length;
  subscribeIndicatorSeries(feed, request, vi.fn())();
  expect(feed.open).toHaveBeenCalledTimes(calls);
  third();
});
