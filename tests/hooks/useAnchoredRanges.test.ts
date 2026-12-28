import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Chart, OverlayCreate } from 'klinecharts';
import { isRangeExtended, useIndicators } from '../../src/hooks/useIndicators';
import { OPEN_RANGE_END } from '../../src/lib/chart/indicators/anchoredVWAP';
import { useChartStateStore } from '../../src/store/useChartStateStore';

vi.mock('klinecharts', () => ({
  LineType: { Solid: 'solid' },
  ActionType: { OnZoom: 'onZoom' },
  registerIndicator: vi.fn(),
}));

/** Ten bars, 1000 ms apart. A pixel is a bar, so an event at x = 3 points to timestamp 3000. */
function setup(name: 'AVWAP' | 'AVP', startTimestamp: number, endTimestamp: number) {
  const overlay = { id: 'range' } as OverlayCreate;
  const chart = {
    createIndicator: vi.fn(), overrideIndicator: vi.fn(), removeIndicator: vi.fn(), removeOverlay: vi.fn(),
    overrideOverlay: vi.fn((patch: OverlayCreate) => Object.assign(overlay, patch)),
    getOverlayById: vi.fn(() => overlay),
    getDataList: vi.fn(() => Array.from({ length: 10 }, (_, index) => ({ timestamp: index * 1000, close: 1 }))),
    convertFromPixel: vi.fn(([{ x }]: { x: number }[]) => [{ dataIndex: x }]),
  };
  const chartRef = { current: chart as unknown as Chart };
  const { result } = renderHook(() => useIndicators(chartRef, { symbol: 'ES' }));
  act(() => { result.current.addIndicator(name, { startTimestamp, endTimestamp, overlayId: 'range' }); });

  const event = (figureKey: string, x: number) => ({ overlay, figureKey, x }) as never;
  const range = () => {
    const { anchorStartTimestamp, anchorEndTimestamp } = result.current.instances[0];
    return [anchorStartTimestamp, anchorEndTimestamp];
  };
  const drag = (part: string, from: number, to: number) => {
    act(() => {
      overlay.onPressedMoveStart?.(event(part, from));
      overlay.onPressedMoving?.(event(part, to));
    });
    const preview = chart.overrideIndicator.mock.lastCall?.[0].calcParams.slice(0, 2);
    const savedDuringDrag = range();
    act(() => { overlay.onPressedMoveEnd?.(event(part, to)); });
    return { preview, savedDuringDrag };
  };
  return { result, overlay, event, range, drag };
}

beforeEach(() => useChartStateStore.setState({ bySymbol: {}, indicators: {} }));

it('resizes one edge at a time, previewing the drag before saving it', () => {
  const { range, drag } = setup('AVP', 2000, 5000);
  expect(drag('end', 5, 7)).toEqual({ preview: [2000, 7000], savedDuringDrag: [2000, 5000] });
  expect(range()).toEqual([2000, 7000]);
  drag('start', 2, 4);
  expect(range()).toEqual([4000, 7000]);
  // Edges stop at each other and at the data.
  drag('start', 4, 9);
  expect(range()).toEqual([7000, 7000]);
  drag('end', 7, 40);
  expect(range()).toEqual([7000, 9000]);
});

it('moves the whole range by its tag and keeps its length at the edge of the data', () => {
  const { range, drag } = setup('AVP', 2000, 5000);
  drag('move', 2, 3);
  expect(range()).toEqual([3000, 6000]);
  drag('move', 3, 30);
  expect(range()).toEqual([6000, 9000]);
});

it('moves the anchor of an open VWAP and can fix or reopen its end', () => {
  const { result, overlay, range, drag } = setup('AVWAP', 2000, OPEN_RANGE_END);
  drag('move', 2, 6);
  expect(range()).toEqual([6000, OPEN_RANGE_END]);

  const { id } = result.current.instances[0];
  act(() => result.current.setRangeExtended(id, false));
  expect(range()).toEqual([6000, 9000]);
  expect(overlay.extendData).toMatchObject({ openEnd: false });
  act(() => result.current.setRangeExtended(id, true));
  expect(isRangeExtended(result.current.instances[0])).toBe(true);
  expect(overlay.extendData).toMatchObject({ openEnd: true });
});

it('opens the properties from the tag and never deletes the range on right click', () => {
  const { result, overlay, event } = setup('AVWAP', 2000, OPEN_RANGE_END);
  act(() => result.current.setEditingInstanceId(null));
  act(() => { overlay.onClick?.(event('start', 2)); });
  expect(result.current.editingInstance).toBeNull();
  act(() => { overlay.onClick?.(event('move', 2)); });
  expect(result.current.editingInstance?.name).toBe('AVWAP');
  expect(overlay.onRightClick?.(event('start', 2))).toBe(true);

  act(() => { overlay.onSelected?.(event('start', 2)); });
  expect(result.current.selectedRangeRef.current).toBe('range');
});

it('brings back the settings of a removed range', () => {
  const { result } = setup('AVP', 2000, 5000);
  const { id } = result.current.instances[0];
  act(() => result.current.updateInstance(id, { color: '#123456', opacity: 0.3, calcParams: [2000, 5000, 60, 20, 80] }));
  act(() => result.current.removeIndicator(id));
  act(() => { result.current.addIndicator('AVP', { startTimestamp: 2000, endTimestamp: 5000, overlayId: 'range' }); });
  expect(result.current.instances).toEqual([
    expect.objectContaining({ color: '#123456', opacity: 0.3, calcParams: [2000, 5000, 60, 20, 80] }),
  ]);
});
