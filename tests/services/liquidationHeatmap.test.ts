import { afterEach, expect, it, vi } from 'vitest';
import {
  buildLiquidationHeatmap, joinBars, loadLiquidationHeatmap,
  type FlowBar, type LiquidationHeatmap, type OpenInterest,
} from '../../src/services/liquidationHeatmap';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const HOUR = 3_600_000;
const bar = (index: number, low: number, high: number, buyShare = 0.5): FlowBar =>
  ({ time: index * HOUR, duration: HOUR, low, high, buyShare });
const venue = (...sizes: number[]) => new Map([[HOUR, new Map(sizes.map((size, i) => [i * HOUR, size])) as OpenInterest]]);

/** Estimated notional between two prices at one step. */
function notional({ cells, rows, minPrice, rowRatio }: LiquidationHeatmap, step: number, from = 0, to = Infinity) {
  let sum = 0;
  for (let row = 0; row < rows; row++) {
    const price = minPrice * rowRatio ** (row + 0.5);
    if (price >= from && price < to) sum += cells[step * rows + row];
  }
  return sum;
}

it('places new positions at leveraged liquidation prices, weighted by taker side', () => {
  const map = buildLiquidationHeatmap([bar(0, 100, 100, 0.75)], [venue(1000, 1010)]);
  // 10 coins at $100 is $1,000 of new exposure.
  expect(notional(map, 0)).toBeCloseTo(1000, 1);
  expect(notional(map, 0, 0, 100)).toBeCloseTo(750, 1);
  // 10x longs with a 0.5% maintenance margin liquidate 9.5% below entry.
  expect(notional(map, 0, 90.4, 90.6)).toBeCloseTo(750 * 0.35, 1);
  expect(notional(map, 0, 109.4, 109.6)).toBeCloseTo(250 * 0.35, 1);
});

it('clears levels from the bar that trades through them without changing earlier steps', () => {
  const map = buildLiquidationHeatmap([bar(0, 100, 100), bar(1, 96, 100), bar(2, 100, 100)], [venue(1000, 1010, 1010, 1010)]);
  const between = (step: number) => notional(map, step, 96.1, 100);
  expect(between(0)).toBeGreaterThan(0);
  expect(between(1)).toBe(0);
  expect(between(2)).toBe(0);
  expect(notional(map, 2, 90, 91)).toBeCloseTo(notional(map, 0, 90, 91), 3);
});

it('shrinks only the venue whose open interest falls and ignores gaps in its history', () => {
  const bars = [bar(0, 100, 100), bar(1, 100, 100)];
  expect(notional(buildLiquidationHeatmap(bars, [venue(1000, 1010, 505)]), 1)).toBeCloseTo(500, 1);
  expect(notional(buildLiquidationHeatmap(bars, [venue(1000, 1010, 505), venue(1000, 1010, 1010)]), 1)).toBeCloseTo(1500, 1);
  expect(notional(buildLiquidationHeatmap(bars, [venue(1000, 1010)]), 1)).toBeCloseTo(1000, 1);
});

it('joins hourly and five-minute bars on an hour boundary without overlap', () => {
  const fine = Array.from({ length: 24 }, (_, i) => ({ ...bar(0, 1, 1), time: 1.5 * HOUR + i * 300_000, duration: 300_000 }));
  const joined = joinBars([0, 1, 2, 3].map(i => bar(i, 1, 1)), fine);
  expect(joined.slice(0, 3).map(({ time, duration }) => [time, duration])).toEqual([
    [0, HOUR], [HOUR, HOUR], [2 * HOUR, 300_000],
  ]);
});

function stubVenues(now: number, failing: string[] = []) {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const url = new URL(input);
    if (failing.some(host => url.hostname.includes(host))) return new Response(null, { status: 500 });
    const hourly = /interval(Time)?=1h|period=1h/.test(url.search);
    const step = hourly ? HOUR : 300_000;
    if (url.pathname.endsWith('klines')) {
      return Response.json(hourly ? [[now - HOUR, '100', '100', '100', '100', '10', 0, 0, 0, '5']] : []);
    }
    if (url.pathname.endsWith('openInterestHist')) {
      return Response.json([[now - step, 1000], [now, 1010]].map(([timestamp, size]) => ({ timestamp, sumOpenInterest: String(size) })));
    }
    if (url.hostname.includes('bybit')) {
      return Response.json({ retCode: 0, result: { list: Number(url.searchParams.get('endTime')) === now
        ? [[now, 1010], [now - step, 1000]].map(([time, size]) => ({
          timestamp: String(time), openInterest: String(size * 2), singleOpenInterest: String(size),
        })) : [] } });
    }
    if (url.pathname.endsWith('contract_stats')) {
      // The bar opening now is still forming and must be ignored.
      return Response.json([[now - 2 * step, 200_000], [now - step, 202_000], [now, 999_999]]
        .map(([time, size]) => ({ time: time / 1000, open_interest: size })));
    }
    return Response.json({ quanto_multiplier: '0.01' });
  }));
}

it('normalizes every venue to one-sided coins at the same timestamps', async () => {
  stubVenues(1000 * HOUR);
  const { heatmap, venues } = await loadLiquidationHeatmap('BTCUSDT', new AbortController().signal);
  expect(venues).toEqual(['Binance', 'Bybit', 'Gate']);
  // Each venue reports the same 10-coin increase in its own units.
  expect(notional(heatmap, 0)).toBeCloseTo(3000, 0);
});

it('continues with the remaining venues and fails when none has open interest', async () => {
  stubVenues(1000 * HOUR, ['bybit', 'gate']);
  const signal = new AbortController().signal;
  expect((await loadLiquidationHeatmap('BTCUSDT', signal)).venues).toEqual(['Binance']);
  stubVenues(1000 * HOUR, ['binance']);
  await expect(loadLiquidationHeatmap('BTCUSDT', signal)).rejects.toThrow('HTTP 500');
});
