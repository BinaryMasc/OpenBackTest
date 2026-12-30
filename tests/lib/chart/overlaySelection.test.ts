import { expect, it, vi } from 'vitest';
import type { Chart, Overlay } from 'klinecharts';
import { selectOverlay } from '../../../src/lib/chart/overlaySelection';

it('clears the previous selection before selecting an overlay', () => {
  const setClickInstanceInfo = vi.fn();
  const chart = { getChartStore: () => ({ getOverlayStore: () => ({ setClickInstanceInfo }) }) } as unknown as Chart;
  const overlay = { id: 'one' } as Overlay;
  selectOverlay(chart, overlay);
  expect(setClickInstanceInfo.mock.calls.map(([info]) => info.instance)).toEqual([null, overlay]);
});

it('does nothing when KlineCharts has no such internals', () => {
  expect(() => selectOverlay({} as Chart, { id: 'one' } as Overlay)).not.toThrow();
});
