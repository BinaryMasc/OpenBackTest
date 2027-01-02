import { describe, expect, it, vi } from 'vitest';
import type { Indicator, IndicatorDrawParams, KLineData } from 'klinecharts';
import { averageFigures, formatPaneValue, movingAverage, PANE_OVERLAY_INDICATOR, type PaneOverlayData } from '../../../src/lib/chart/indicators/paneOverlay';

it('formats values of any size', () => {
  expect([0, 0.00042318, -0.5, 36.1649, 2399.24, 119_810, 5.65e9].map(formatPaneValue))
    .toEqual(['0', '0.000423', '-0.5', '36.16', '2,399.24', '119.81K', '5.65B']);
});

describe('movingAverage', () => {
  it('waits for a full period, then averages the window', () => {
    expect(movingAverage([1, 2, 3, 7], { type: 'MA', period: 2 })).toEqual([undefined, 1.5, 2.5, 5]);
  });
  it('seeds an EMA with the simple average', () => {
    expect(movingAverage([1, 2, 3, 6], { type: 'EMA', period: 3 })).toEqual([undefined, undefined, 2, 4]);
  });
  it.each(['MA', 'EMA'] as const)('restarts a %s after missing values', type => {
    expect(movingAverage([undefined, 4, 6, undefined, 8, 10], { type, period: 2 }))
      .toEqual([undefined, undefined, 5, undefined, undefined, 9]);
  });
});

function overlay(changes: Partial<PaneOverlayData> = {}) {
  const result = [{ dif: 2, dea: 1 }, { dif: 4, dea: 20_000 }];
  const extendData = {
    source: {
      calc: vi.fn(() => result), result,
      figures: [{ key: 'dif', title: 'DIF: ' }, { key: 'dea', title: 'DEA: ' }, { key: 'hidden' }],
    } as unknown as Indicator<Record<string, unknown>>,
    instance: { name: 'MACD', calcParams: [12, 26], averages: [{ type: 'MA', period: 2, color: 'blue' }] },
    visible: true, ...changes,
  } satisfies PaneOverlayData;
  const indicator = { extendData, result: [] as unknown[] };
  indicator.result = PANE_OVERLAY_INDICATOR.calc([] as KLineData[], indicator as never) as unknown[];
  const fillText = vi.fn();
  const ctx = { fillText, fillRect: vi.fn(), measureText: () => ({ width: 10 }) };
  const covered = PANE_OVERLAY_INDICATOR.draw!({ ctx, indicator } as unknown as IndicatorDrawParams<Record<string, unknown>>);
  return { result: indicator.result, texts: fillText.mock.calls.map(([text]) => text), covered };
}

describe('pane overlay', () => {
  it('averages the main line, names the pane, and leaves the lines to the chart', () => {
    const { result, texts, covered } = overlay();
    expect(result).toEqual([{ average0: undefined }, { average0: 3 }]);
    expect(averageFigures([{ type: 'MA', period: 2, color: 'blue' }])).toEqual([{ key: 'average0', type: 'line' }]);
    expect(texts).toEqual(['MACD 12, 26', 'DIF: 4  DEA: 20K', 'MA 2: 3']);
    expect(covered).toBe(false);
  });
  it('keeps only the name while the indicator is hidden', () => {
    expect(overlay({ visible: false })).toMatchObject({ result: [], texts: ['MACD 12, 26'] });
  });
  it('uses the description an indicator supplies', () => {
    expect(overlay({ describe: row => [{ text: `custom ${row.dif}` }] }).texts[1]).toBe('custom 4');
  });
});
