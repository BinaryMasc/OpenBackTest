import { act, renderHook } from '@testing-library/react';
import type { Chart } from 'klinecharts';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useIndicators } from '../../src/hooks/useIndicators';
import { subscribeIndicatorSeries, type SeriesSnapshot } from '../../src/services/indicatorSeries';
import { useChartStateStore } from '../../src/store/useChartStateStore';
import type { Timeframe } from '../../src/types';

vi.mock('klinecharts', () => ({
  LineType: { Solid: 'solid' }, IndicatorSeries: { Normal: 'normal' }, registerIndicator: vi.fn(),
}));
vi.mock('../../src/services/indicatorSeries', () => ({ subscribeIndicatorSeries: vi.fn() }));

beforeEach(() => useChartStateStore.setState({ bySymbol: {}, indicators: {} }));
afterEach(() => vi.clearAllMocks());

it('feeds the indicator pane and reloads when the timeframe changes', () => {
  const release = vi.fn();
  let publish: (snapshot: SeriesSnapshot) => void = () => undefined;
  vi.mocked(subscribeIndicatorSeries).mockImplementation((_feed, _request, listener) => {
    publish = listener;
    return release;
  });
  const chart = {
    createIndicator: vi.fn((_indicator, _stack, pane: { id: string }) => pane.id),
    overrideIndicator: vi.fn(), removeIndicator: vi.fn(),
  };
  const chartRef = { current: chart as unknown as Chart };
  const context = { symbol: 'BTCUSDT', sourceId: 'binance', liveEdge: false };
  const { result, rerender } = renderHook(
    ({ timeframe }: { timeframe: Timeframe }) => useIndicators(chartRef, { symbol: 'BTCUSDT', context, timeframe, firstBarTime: 60_000 }),
    { initialProps: { timeframe: '1h' } as { timeframe: Timeframe } },
  );

  act(() => { result.current.addIndicator('CVD'); });
  const [instance] = result.current.instances;
  expect(instance.paneId).not.toBe('candle_pane');
  expect(chart.createIndicator.mock.calls[0][1]).toBe(false);
  expect(vi.mocked(subscribeIndicatorSeries).mock.calls[0][1]).toEqual({ symbol: 'BTCUSDT', timeframe: '1h', from: 60_000 });

  const points = [{ time: 60_000, value: 3 }];
  act(() => publish({ points, message: 'Live' }));
  expect(chart.overrideIndicator).toHaveBeenLastCalledWith(expect.objectContaining({
    name: 'CVD', visible: true, extendData: expect.objectContaining({ points, intervalMs: 3_600_000 }),
  }), instance.paneId);

  rerender({ timeframe: '4h' });
  expect(release).toHaveBeenCalledTimes(1);
  expect(chart.overrideIndicator).toHaveBeenLastCalledWith(expect.objectContaining({
    extendData: expect.objectContaining({ points: undefined, intervalMs: 14_400_000 }),
  }), instance.paneId);

  act(() => result.current.toggleVisibility(instance.id));
  expect(release).toHaveBeenCalledTimes(2);
});

it('stacks one overlay per pane, updates its averages, and removes it with the indicator', () => {
  const panes = new Map<string, { name: string }[]>();
  const chart = {
    createIndicator: vi.fn((indicator: { name: string }, _stack: boolean, { id }: { id: string }) => {
      panes.set(id, [...(panes.get(id) ?? []), indicator]);
      return id;
    }),
    getIndicatorByPaneId: (pane: string, name: string) => panes.get(pane)?.find(item => item.name === name) ?? null,
    removeIndicator: vi.fn((pane: string, name: string) => {
      panes.set(pane, (panes.get(pane) ?? []).filter(item => item.name !== name));
    }),
    overrideIndicator: vi.fn(),
  };
  const chartRef = { current: chart as unknown as Chart };
  const { result } = renderHook(() => useIndicators(chartRef, { symbol: 'ES' }));
  act(() => { result.current.addIndicator('RSI'); });
  const { id, paneId } = result.current.instances[0];
  expect(panes.get(paneId)!.map(item => item.name)).toEqual(['RSI', 'PANE_OVERLAY']);

  const averages = [{ type: 'EMA' as const, period: 9, color: '#ffffff' }];
  act(() => result.current.updateInstance(id, { averages }));
  expect(panes.get(paneId)).toHaveLength(2);
  expect(chart.overrideIndicator).toHaveBeenLastCalledWith(expect.objectContaining({
    name: 'PANE_OVERLAY', figures: [{ key: 'average0', type: 'line' }],
  }), paneId);
  expect(useChartStateStore.getState().getIndicators('chart-1', 'ES')[0].averages).toEqual(averages);

  act(() => result.current.removeIndicator(id));
  expect(panes.get(paneId)).toEqual([]);
});
