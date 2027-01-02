import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BinanceService } from '../../../src/services/providers/binance';
import { useBacktestStore } from '../../../src/store/useBacktestStore';
import type { Candle } from '../../../src/types';

const START = Date.UTC(2027, 0, 1, 12);
let online = true;
let limits: number[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
  online = true;
  limits = [];
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    if (!online) throw new TypeError('Failed to fetch');
    const params = new URL(input).searchParams;
    const step = params.get('interval') === '1h' ? 3_600_000 : 60_000;
    const limit = Number(params.get('limit'));
    limits.push(limit);
    const end = Math.floor(Number(params.get('endTime') ?? Date.now()) / step);
    return Response.json(Array.from({ length: limit }, (_, i) => end - limit + 1 + i)
      .map(index => [index * step, String(index), String(index), String(index), String(index), '10', 0, '0', 0, '6']));
  }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it.each([['1m', 60, 600], ['1h', 3600, 5]] as const)('delivers every %s candle missed while offline', async (interval, seconds, missed) => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const received: Candle[] = [];
  const polling = BinanceService.startLiveCandlePolling('BTCUSDT', interval, candle => received.push(candle));
  await vi.advanceTimersByTimeAsync(1500);
  expect(limits).toEqual([2]);

  online = false;
  await vi.advanceTimersByTimeAsync(3000);
  vi.setSystemTime(START + missed * seconds * 1000);
  online = true;
  await vi.advanceTimersByTimeAsync(1500);
  const times = [...new Set(received.map(candle => candle.time))];
  expect(times.every((time, i) => i === 0 || time - times[i - 1] === seconds)).toBe(true);
  expect(times.at(-1)).toBe(START / 1000 + missed * seconds);
  expect(limits.slice(1)).toEqual([2, missed + 1]);

  // Normal polling continues with two candles.
  await vi.advanceTimersByTimeAsync(1500);
  expect(limits.at(-1)).toBe(2);
  polling.close();
});

it('retries the whole gap when recovering it fails', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const received: Candle[] = [];
  const polling = BinanceService.startLiveCandlePolling('BTCUSDT', '1m', candle => received.push(candle));
  await vi.advanceTimersByTimeAsync(1500);
  const before = received.length;
  vi.setSystemTime(START + 10 * 60_000);
  const serve = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementationOnce(serve).mockRejectedValueOnce(new TypeError('Failed to fetch'));
  await vi.advanceTimersByTimeAsync(1500);
  expect(received).toHaveLength(before);
  await vi.advanceTimersByTimeAsync(1500);
  expect(received.slice(before)).toHaveLength(11);
  polling.close();
});

it('leaves no invented candles in the minute chart', async () => {
  const history = await BinanceService.fetchHistoricalKlines('BTCUSDT', '1m', 50);
  useBacktestStore.getState().loadData(history, 'BTCUSDT', true);
  const polling = BinanceService.startLiveCandlePolling('BTCUSDT', '1m', useBacktestStore.getState().updateLiveCandle);
  await vi.advanceTimersByTimeAsync(1500);
  vi.setSystemTime(START + 60 * 60_000);
  await vi.advanceTimersByTimeAsync(1500);
  const { rawData } = useBacktestStore.getState();
  expect(rawData).toHaveLength(110);
  expect(rawData.every(candle => candle.volume === 10 && candle.close === candle.time / 60)).toBe(true);
  polling.close();
});
