import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AxisTemplate, Chart } from 'klinecharts';

const registered = vi.hoisted(() => new Map<string, AxisTemplate>());

vi.mock('klinecharts', async () => {
  const actual = await vi.importActual<typeof import('klinecharts')>('klinecharts/dist/index.esm.js');
  return {
    ...actual,
    registerXAxis: vi.fn((axis: AxisTemplate) => registered.set(axis.name, axis)),
  };
});

import {
  buildTimeAxisTicks,
  registerFutureTimeAxis,
  timestampAtIndex,
  unregisterFutureTimeAxis,
} from '../../../src/lib/chart/timeAxis';

const MINUTE = 60_000;
const formatDate = (timestamp: number, pattern: string) => {
  const iso = new Date(timestamp).toISOString();
  const parts: Record<string, string> = {
    YYYY: iso.slice(0, 4),
    'YYYY-MM': iso.slice(0, 7),
    'MM-DD': iso.slice(5, 10),
    'HH:mm': iso.slice(11, 16),
    'YYYY-MM-DD HH:mm': `${iso.slice(0, 10)} ${iso.slice(11, 16)}`,
  };
  return parts[pattern];
};

describe('timestampAtIndex', () => {
  const timestamps = [0, MINUTE, 2 * MINUTE];

  it('returns loaded bar times and extrapolates later bars', () => {
    expect(timestampAtIndex(timestamps, 1, MINUTE)).toBe(MINUTE);
    expect(timestampAtIndex(timestamps, 5, MINUTE)).toBe(5 * MINUTE);
    expect(timestampAtIndex(timestamps, -1, MINUTE)).toBeNull();
    expect(timestampAtIndex([], 0, MINUTE)).toBeNull();
  });

  it('falls back to the spacing of the last two bars', () => {
    expect(timestampAtIndex([0, 5 * MINUTE], 3, 0)).toBe(15 * MINUTE);
  });
});

describe('buildTimeAxisTicks', () => {
  const timestamps = Array.from({ length: 100 }, (_, index) => Date.UTC(2026, 0, 1, 23) + index * MINUTE);
  const barSpace = 10;
  // The last bar (index 99) sits at x = 600, leaving 400px of empty margin.
  const toPixel = (index: number) => 600 + (index - 99) * barSpace;
  const base = {
    timestamps, barSpace, intervalMs: MINUTE, width: 1000, labelWidth: 60, toPixel, formatDate,
  };

  it('labels the empty margin after the last bar with future times', () => {
    const ticks = buildTimeAxisTicks({ ...base, realFrom: 39, realTo: 140 });
    const last = timestamps.at(-1)!;

    expect(ticks.some(tick => Number(tick.value) <= last)).toBe(true);
    const future = ticks.filter(tick => Number(tick.value) > last);
    expect(future.length).toBeGreaterThan(0);
    for (const tick of ticks) {
      expect(tick.coord).toBeGreaterThanOrEqual(0);
      expect(tick.coord).toBeLessThanOrEqual(1000);
      const index = (tick.coord - 600) / barSpace + 99;
      expect(tick.value).toBe(Date.UTC(2026, 0, 1, 23) + index * MINUTE);
    }
    // The bars after midnight start a new day.
    expect(ticks.map(tick => tick.text)).toContain('01-02');
  });

  it('spaces ticks so labels do not overlap', () => {
    const ticks = buildTimeAxisTicks({ ...base, realFrom: 39, realTo: 140, barSpace: 2, toPixel: index => 600 + (index - 99) * 2 });
    for (let i = 1; i < ticks.length; i++) {
      expect(ticks[i].coord - ticks[i - 1].coord).toBeGreaterThanOrEqual(60);
    }
  });

  it('shows the full date when only one tick fits', () => {
    const ticks = buildTimeAxisTicks({ ...base, realFrom: 95, realTo: 100, width: 620 });
    expect(ticks).toHaveLength(1);
    expect(ticks[0].text).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  });

  it('returns no ticks without bars', () => {
    expect(buildTimeAxisTicks({ ...base, timestamps: [], realFrom: 0, realTo: 10 })).toEqual([]);
  });
});

describe('registerFutureTimeAxis', () => {
  beforeEach(() => registered.clear());

  it('keeps the default ticks until the chart has bars, and after it is unregistered', () => {
    const chart = { getDataList: () => [] } as unknown as Chart;
    const name = registerFutureTimeAxis('chart-1', () => ({ chart, intervalMs: MINUTE }));
    const defaultTicks = [{ text: '00:00', coord: 10, value: 0 }];
    const params = { defaultTicks, bounding: { width: 100 } } as never;

    expect(name).toBe('future_time_chart-1');
    expect(registered.get(name)!.createTicks(params)).toBe(defaultTicks);

    unregisterFutureTimeAxis(name);
    expect(registered.get(name)!.createTicks(params)).toBe(defaultTicks);
  });

  it('falls back to the default ticks when the chart fails', () => {
    const chart = { getDataList: () => { throw new Error('disposed'); } } as unknown as Chart;
    const name = registerFutureTimeAxis('chart-2', () => ({ chart, intervalMs: MINUTE }));
    const defaultTicks = [{ text: '00:00', coord: 10, value: 0 }];
    expect(registered.get(name)!.createTicks({ defaultTicks, bounding: { width: 100 } } as never)).toBe(defaultTicks);
  });
});
