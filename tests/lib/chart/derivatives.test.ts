import { describe, expect, it, vi } from 'vitest';
import type { IndicatorDrawParams } from 'klinecharts';
import { calcCumulativeDelta, calcOpenInterest, cumulativeDelta, openInterest } from '../../../src/lib/chart/indicators/derivatives';
import { supportsIndicator } from '../../../src/lib/chart/indicatorDefinition';

const bar = (timestamp: number, volume: number, takerBuyVolume?: number) =>
  ({ timestamp, open: 1, high: 1, low: 1, close: 1, volume, takerBuyVolume });

describe('cumulative delta candles', () => {
  it('opens each candle at the previous total', () => {
    expect(calcCumulativeDelta([bar(0, 10, 8), bar(100, 10, 1)])).toEqual([
      { open: 0, high: 6, low: 0, close: 6 },
      { open: 6, high: 6, low: -2, close: -2 },
    ]);
  });

  it('extends wicks along the intrabar path and never beyond the bar', () => {
    const points = [{ time: 0, value: 9 }, { time: 50, value: -12 }, { time: 100, value: 500 }];
    expect(calcCumulativeDelta([bar(0, 10, 3.5)], { points, intervalMs: 100 }))
      .toEqual([{ open: 0, high: 9, low: -3, close: -3 }]);
  });

  it('draws only the body when the start of the intrabar path is missing', () => {
    const points = [{ time: 50, value: 40 }, { time: 100, value: 5 }, { time: 150, value: -3 }];
    expect(calcCumulativeDelta([bar(0, 10, 6), bar(100, 10, 6)], { points, intervalMs: 100 })).toEqual([
      { open: 0, high: 2, low: 0, close: 2 },
      { open: 2, high: 7, low: 2, close: 4 },
    ]);
  });

  it('skips bars without split volume and keeps the total through empty bars', () => {
    expect(calcCumulativeDelta([bar(0, 10, 8), bar(100, 0), bar(200, 5)])).toEqual([
      { open: 0, high: 6, low: 0, close: 6 }, { open: 6, high: 6, low: 6, close: 6 }, {},
    ]);
  });

  it('draws rising and falling candles in their colors', () => {
    const fills: [string, number[]][] = [];
    const ctx = { fillStyle: '', globalAlpha: 1, fillRect: (...rect: number[]) => fills.push([ctx.fillStyle, rect]) };
    const covered = cumulativeDelta.template.draw!({
      ctx, visibleRange: { from: 0, to: 9 }, barSpace: { gapBar: 4 },
      xAxis: { convertToPixel: (index: number) => index * 10 }, yAxis: { convertToPixel: (value: number) => 100 - value },
      indicator: {
        result: [{ open: 0, high: 8, low: -1, close: 6 }, {}, { open: 6, high: 6, low: 2, close: 2 }],
        extendData: { color: 'up', opacity: 0.5, settings: { downColor: 'down' } },
      },
    } as unknown as IndicatorDrawParams);
    expect(covered).toBe(true);
    expect(fills).toEqual([
      ['up', [-2, 94, 4, 6]], ['up', [-0.5, 92, 1, 2]], ['up', [-0.5, 100, 1, 1]],
      ['down', [18, 94, 4, 4]], ['down', [19.5, 94, 1, 0]], ['down', [19.5, 98, 1, 0]],
    ]);
  });
});

describe('open interest', () => {
  it('uses the last reading known at each close, without later ones', () => {
    const points = [{ time: 200, value: 5 }, { time: 250, value: 6 }, { time: 401, value: 9 }];
    expect(calcOpenInterest([bar(0, 1), bar(100, 1), bar(200, 1), bar(300, 1)], { points, intervalMs: 100 }))
      .toEqual([{}, 5, 6, 6].map(value => typeof value === 'number' ? { value, coins: value, notional: value } : {}));
  });

  it('leaves bars empty when readings stop', () => {
    const minute = 60_000;
    const bars = [0, 15, 16].map(index => bar(index * minute, 1));
    expect(calcOpenInterest(bars, { points: [{ time: 0, value: 5 }], intervalMs: minute }).map(row => row.coins))
      .toEqual([5, 5, undefined]);
  });

  it('values coins at each close and puts notional on the axis only without coins', () => {
    const calc = (settings?: Record<string, unknown>) =>
      calcOpenInterest([{ ...bar(0, 1), close: 50_000 }], { points: [{ time: 0, value: 120_000 }], settings })[0];
    expect(calc()).toEqual({ value: 120_000, coins: 120_000, notional: 6e9 });
    expect(calc({ showCoins: false }).value).toBe(6e9);
    expect(calc({ showCoins: false, showNotional: false }).value).toBeUndefined();
    const instance = { color: 'gold', settings: { notionalColor: 'purple' } };
    expect(openInterest.describeValues!({ ...calc() }, 'BTCUSDT', instance))
      .toEqual([{ text: '120K BTC', color: 'gold' }, { text: '$6B', color: 'purple' }]);
    expect(openInterest.describeValues!({}, 'BTCUSDT', instance)).toEqual([]);
  });

  it.each([
    [{}, [['purple', [[10, 92], [20, 26]]], ['gold', [[10, 95], [20, 94]]]], ['$30', '$10']],
    [{ showNotional: false }, [['gold', [[10, 95], [20, 94]]]], []],
    [{ showCoins: false }, [['purple', [[10, 95], [20, 94]]]], []],
  ])('draws the enabled lines with settings %o', (settings, lines, labels) => {
    const drawn: [string, number[][]][] = [];
    let path: number[][] = [];
    const ctx = {
      strokeStyle: '', setLineDash: vi.fn(), fillText: vi.fn(),
      beginPath: () => { path = []; }, lineTo: (...point: number[]) => path.push(point),
      stroke: () => drawn.push([ctx.strokeStyle, path]),
    };
    openInterest.template.draw!({
      ctx, visibleRange: { from: 0, to: 3 }, bounding: { width: 200, height: 100 },
      xAxis: { convertToPixel: (index: number) => index * 10 }, yAxis: { convertToPixel: (value: number) => 100 - value },
      indicator: {
        result: [{}, { value: 5, coins: 5, notional: 10 }, { value: 6, coins: 6, notional: 30 }],
        extendData: { color: 'gold', settings: { notionalColor: 'purple', ...settings } },
      },
    } as unknown as IndicatorDrawParams);
    expect(drawn).toEqual(lines);
    expect(ctx.fillText.mock.calls.map(([text]) => text)).toEqual(labels);
  });
});

it('supports Binance BTC and ETH perpetuals, also away from the live edge', () => {
  vi.stubGlobal('fetch', vi.fn());
  const supports = (symbol: string, sourceId: string | null = 'binance') => [cumulativeDelta, openInterest]
    .map(definition => supportsIndicator(definition, { symbol, sourceId, liveEdge: false }));
  for (const symbol of ['BTCUSDT', 'ETHUSDT', 'BTCUSDC', 'ETHUSDC']) expect(supports(symbol)).toEqual([true, true]);
  for (const symbol of ['SOLUSDT', 'BTCDOMUSDT']) expect(supports(symbol)).toEqual([false, false]);
  expect(supports('BTCUSDT', null)).toEqual([false, false]);
  expect(supports('BTCUSDT', 'rithmic')).toEqual([false, false]);
  vi.unstubAllGlobals();
});
