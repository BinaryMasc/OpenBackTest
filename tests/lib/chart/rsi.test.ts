import { expect, it } from 'vitest';
import type { Indicator, KLineData } from 'klinecharts';
import { calcRsi, RSI_INDICATOR } from '../../../src/lib/chart/indicators/rsi';

it('matches the published 14-period Wilder example', () => {
  const closes = [44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.10, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28,
    46.28, 46.00, 46.03, 46.41, 46.22, 45.64];
  const values = calcRsi(closes, 14);
  expect(values.slice(0, 14).every(value => value === undefined)).toBe(true);
  [70.46, 66.25, 66.48, 69.35, 66.29, 57.92].forEach((value, i) => expect(values[14 + i]).toBeCloseTo(value, 1));
});

it('reaches 100 on gains only, 0 on losses only, and stays neutral without movement', () => {
  const bars = Array.from({ length: 30 }, (_, i) => i);
  expect(calcRsi(bars.map(i => 100 + i * 0.1), 14).at(-1)).toBe(100);
  expect(calcRsi(bars.map(i => 100 - i * 0.1), 14).at(-1)).toBe(0);
  expect(calcRsi(bars.map(() => 100), 14).at(-1)).toBe(50);
  expect(calcRsi([], 14)).toEqual([]);
});

it('calculates one line per period', () => {
  const bars = [1, 2, 3, 2].map(close => ({ close })) as KLineData[];
  const rows = RSI_INDICATOR.calc(bars, { calcParams: [2, 3] } as unknown as Indicator<Record<string, number>>) as Record<string, number>[];
  expect(rows[1]).toEqual({});
  expect(rows[2]).toEqual({ rsi1: 100 });
  expect(rows[3].rsi1).toBeCloseTo(50);
  expect(rows[3].rsi2).toBeCloseTo(66.67, 1);
  expect(RSI_INDICATOR.regenerateFigures!([2, 3]).map(figure => figure.key)).toEqual(['rsi1', 'rsi2']);
});
