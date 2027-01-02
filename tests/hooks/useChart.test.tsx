import { act, render } from '@testing-library/react';
import { init } from 'klinecharts';
import { beforeEach, expect, it, vi } from 'vitest';
import { useChart } from '../../src/hooks/useChart';
import { useChartStateStore } from '../../src/store/useChartStateStore';
import type { Timeframe } from '../../src/types';
import { EMPTY_SERIES, type VisibleSeries } from '../../src/utils/series';

vi.mock('klinecharts', () => ({
  init: vi.fn(), dispose: vi.fn(),
  TooltipShowRule: { None: 'none' },
  ActionType: { OnZoom: 'onZoom', OnScroll: 'onScroll', OnVisibleRangeChange: 'onVisibleRangeChange' },
}));
vi.mock('../../src/lib/chart/overlays', () => ({ registerCustomOverlays: vi.fn() }));
vi.mock('../../src/lib/chart/customIndicators', () => ({
  registerCustomIndicators: vi.fn(), CUSTOM_INDICATORS_LIST: [], CUSTOM_INDICATOR_PARAMS: {},
}));
vi.mock('../../src/lib/chart/timeAxis', () => ({
  registerFutureTimeAxis: () => 'axis', unregisterFutureTimeAxis: vi.fn(), X_AXIS_PANE_ID: 'x_axis_pane',
}));

interface ChartProps { series: VisibleSeries; symbol?: string; timeframe?: Timeframe }

function Chart({ series, symbol = 'BTCUSDT', timeframe = '1h' }: ChartProps) {
  const { containerRef } = useChart({ containerId: 'chart-1', symbol, series, timeframe });
  return <div ref={containerRef} />;
}

const bars = Array.from({ length: 50 }, (_, i) => ({ timestamp: i, open: 1, high: 1, low: 1, close: 1 }));
const loaded: VisibleSeries = { bars, count: bars.length, last: bars[49] };

/** Reports its range on every load, like the library. */
function mockChart() {
  let data: unknown[] = [];
  const listeners = new Set<() => void>();
  const chart = {
    setStyles: vi.fn(), setPaneOptions: vi.fn(), resize: vi.fn(), setBarSpace: vi.fn(), scrollToDataIndex: vi.fn(),
    scrollToRealTime: vi.fn(),
    unsubscribeAction: vi.fn(), subscribeAction: (_type: string, listener: () => void) => listeners.add(listener),
    getBarSpace: () => 8, getVisibleRange: () => ({ to: data.length }), getDataList: () => data,
    applyNewData: (next: unknown[]) => { data = next; listeners.forEach(listener => listener()); },
  };
  vi.mocked(init).mockReturnValue(chart as never);
  return chart;
}

const savedView = () => useChartStateStore.getState().getView('BTCUSDT', 'chart-1', '1h');

beforeEach(() => {
  vi.useFakeTimers();
  useChartStateStore.setState({ bySymbol: {} });
  return () => { vi.useRealTimers(); };
});

it('opens a new chart at the latest bar instead of a view saved while it was empty', () => {
  const chart = mockChart();
  const { rerender } = render(<Chart series={EMPTY_SERIES} />);
  expect(savedView()).toBeUndefined();
  rerender(<Chart series={loaded} />);
  act(() => { vi.runAllTimers(); });
  expect(chart.scrollToDataIndex).not.toHaveBeenCalled();
  expect(savedView()).toEqual({ barSpace: 8, lastVisibleIndex: 50 });
});

it('keeps and restores the saved view while the data is loading', () => {
  useChartStateStore.getState().saveView('BTCUSDT', 'chart-1', '1h', { barSpace: 12, lastVisibleIndex: 30 });
  const chart = mockChart();
  const { rerender } = render(<Chart series={EMPTY_SERIES} />);
  rerender(<Chart series={loaded} />);
  act(() => { vi.runAllTimers(); });
  expect(chart.setBarSpace).toHaveBeenCalledWith(12);
  expect(chart.scrollToDataIndex).toHaveBeenCalledWith(30);
});

it('restores the saved view when loading a symbol also changes the timeframe', () => {
  useChartStateStore.getState().saveView('BTCUSDT', 'chart-1', '1h', { barSpace: 12, lastVisibleIndex: 30 });
  const chart = mockChart();
  const { rerender } = render(<Chart series={EMPTY_SERIES} symbol="" timeframe="1m" />);
  rerender(<Chart series={EMPTY_SERIES} />);
  rerender(<Chart series={loaded} />);
  act(() => { vi.runAllTimers(); });
  expect(chart.setBarSpace).toHaveBeenCalledWith(12);
  expect(chart.scrollToDataIndex).toHaveBeenCalledWith(30);
});

it('moves to the latest bar when the user picks another timeframe', () => {
  useChartStateStore.getState().saveView('BTCUSDT', 'chart-1', '1h', { barSpace: 12, lastVisibleIndex: 30 });
  const chart = mockChart();
  const { rerender } = render(<Chart series={loaded} timeframe="1m" />);
  rerender(<Chart series={loaded} />);
  act(() => { vi.runAllTimers(); });
  expect(chart.scrollToRealTime).toHaveBeenCalled();
  expect(chart.scrollToDataIndex).not.toHaveBeenCalled();
});
