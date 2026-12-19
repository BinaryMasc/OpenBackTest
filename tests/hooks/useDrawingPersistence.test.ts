import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { Chart, Overlay } from 'klinecharts';
import { useDrawingPersistence, type DrawingHandlers } from '../../src/hooks/useDrawingPersistence';
import { useChartStateStore, type StoredDrawing } from '../../src/store/useChartStateStore';
import type { Timeframe } from '../../src/types';

const MINUTE = 60_000;

function storedLine(id: string, value = 10): StoredDrawing {
  return { id, name: 'segment', points: [{ timestamp: MINUTE, value }, { timestamp: 5 * MINUTE, value }] };
}

/** Minimal chart that keeps created overlays by id. */
function createChart() {
  const overlays = new Map<string, Overlay>();
  const chart = {
    getDataList: vi.fn(() => [1, 2, 3].map(index => ({ timestamp: index * MINUTE }))),
    createOverlay: vi.fn((config: Overlay) => {
      overlays.set(config.id, { ...config });
      return config.id;
    }),
    removeOverlay: vi.fn(({ id, groupId }: { id?: string; groupId?: string }) => {
      overlays.forEach((overlay, key) => {
        if (key === id || overlay.groupId === groupId) overlays.delete(key);
      });
    }),
    getOverlayById: vi.fn((id: string) => overlays.get(id) ?? null),
  };
  return { chart, overlays };
}

describe('useDrawingPersistence', () => {
  let chart: ReturnType<typeof createChart>['chart'];
  let overlays: Map<string, Overlay>;
  const handlers: DrawingHandlers = { onSelected: vi.fn(), onPressedMoveEnd: vi.fn() };
  const handlersRef = { current: () => handlers };

  beforeEach(() => {
    useChartStateStore.setState({ drawings: {} });
    ({ chart, overlays } = createChart());
  });

  function render(initial: { storageKey: string | null; dataReady?: boolean; timeframe?: Timeframe }) {
    const onRestored = vi.fn();
    const hook = renderHook(props => useDrawingPersistence({
      chartRef: { current: chart as unknown as Chart },
      chartReady: true,
      dataReady: props.dataReady ?? true,
      chartId: 'chart-1',
      storageKey: props.storageKey,
      timeframe: props.timeframe ?? '1m',
      handlersRef,
      onRestored,
    }), { initialProps: initial });
    return { ...hook, onRestored };
  }

  it('restores the saved drawings with their handlers once data is ready', () => {
    useChartStateStore.getState().saveDrawings('BINANCE.BTCUSDT', 'chart-1', [storedLine('line-1')]);
    const { rerender, onRestored } = render({ storageKey: 'BINANCE.BTCUSDT', dataReady: false });
    expect(chart.createOverlay).not.toHaveBeenCalled();

    rerender({ storageKey: 'BINANCE.BTCUSDT', dataReady: true });

    expect(chart.removeOverlay).toHaveBeenCalledWith({ groupId: 'drawing_group' });
    expect(chart.createOverlay).toHaveBeenCalledWith(expect.objectContaining({
      id: 'line-1',
      name: 'segment',
      groupId: 'drawing_group',
      // The second point is two bars after the last loaded bar.
      points: [{ timestamp: MINUTE, value: 10 }, { dataIndex: 4, value: 10 }],
      onSelected: handlers.onSelected,
      onPressedMoveEnd: handlers.onPressedMoveEnd,
    }), 'candle_pane');
    expect(onRestored).toHaveBeenCalledTimes(1);
  });

  it('saves tracked drawings, skipping removed ones and other overlay groups', () => {
    const { result } = render({ storageKey: 'BINANCE.BTCUSDT' });
    overlays.set('line-1', { id: 'line-1', name: 'segment', groupId: 'drawing_group', points: [{ timestamp: MINUTE, value: 1 }] } as Overlay);
    overlays.set('range', { id: 'range', name: 'anchoredVWAPRange', groupId: 'indicator_range_group', points: [{ timestamp: MINUTE, value: 1 }] } as Overlay);

    act(() => {
      result.current.trackDrawing('line-1');
      result.current.trackDrawing('range');
      result.current.trackDrawing('removed');
      result.current.saveDrawings();
    });

    expect(useChartStateStore.getState().getDrawings('BINANCE.BTCUSDT', 'chart-1')).toEqual([
      { id: 'line-1', name: 'segment', points: [{ timestamp: MINUTE, value: 1 }], styles: undefined, extendData: undefined },
    ]);
  });

  it('switches to the drawings of another provider or symbol without mixing them', () => {
    const store = useChartStateStore.getState();
    store.saveDrawings('BINANCE.BTCUSDT', 'chart-1', [storedLine('binance-line')]);
    store.saveDrawings('CSV.BTCUSDT', 'chart-1', [storedLine('csv-line')]);
    const { rerender, result } = render({ storageKey: 'CSV.BTCUSDT' });
    expect(overlays.has('csv-line')).toBe(true);

    rerender({ storageKey: 'BINANCE.BTCUSDT' });
    expect(overlays.has('csv-line')).toBe(false);
    expect(overlays.has('binance-line')).toBe(true);

    act(() => result.current.saveDrawings());
    expect(useChartStateStore.getState().getDrawings('CSV.BTCUSDT', 'chart-1')).toEqual([expect.objectContaining({ id: 'csv-line' })]);
    expect(useChartStateStore.getState().getDrawings('BINANCE.BTCUSDT', 'chart-1')).toEqual([expect.objectContaining({ id: 'binance-line' })]);

    rerender({ storageKey: null });
    expect(overlays.size).toBe(0);
    act(() => result.current.saveDrawings());
    expect(useChartStateStore.getState().getDrawings('BINANCE.BTCUSDT', 'chart-1')).toHaveLength(1);
  });

  it('does not overwrite saved drawings before they are restored', () => {
    useChartStateStore.getState().saveDrawings('BINANCE.BTCUSDT', 'chart-1', [storedLine('line-1')]);
    const { result } = render({ storageKey: 'BINANCE.BTCUSDT', dataReady: false });

    act(() => result.current.saveDrawings());

    expect(useChartStateStore.getState().getDrawings('BINANCE.BTCUSDT', 'chart-1')).toHaveLength(1);
  });

  it('places future points again for a new timeframe', () => {
    useChartStateStore.getState().saveDrawings('BINANCE.BTCUSDT', 'chart-1', [storedLine('line-1')]);
    const { rerender } = render({ storageKey: 'BINANCE.BTCUSDT' });
    chart.getDataList.mockReturnValue([{ timestamp: 0 }]);

    rerender({ storageKey: 'BINANCE.BTCUSDT', timeframe: '5m' });

    expect(chart.createOverlay).toHaveBeenCalledTimes(2);
    expect(chart.createOverlay.mock.calls[1][0].points).toEqual([
      { dataIndex: 0, value: 10 },
      { dataIndex: 1, value: 10 },
    ]);
  });
});
