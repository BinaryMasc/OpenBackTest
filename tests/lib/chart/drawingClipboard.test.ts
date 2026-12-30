import '../../localStorageStub';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Chart, Overlay } from 'klinecharts';
import { copyDrawing, createPastedDrawing } from '../../../src/lib/chart/drawingClipboard';
import { DRAWING_GROUP_ID, INDICATOR_RANGE_GROUP_ID } from '../../../src/lib/chart/constants';

const MINUTE = 60_000;

/** A 1000 x 500 pane with 8px bars, where one price unit takes 10px and y = 0 is `top`. */
function createChart(bars = 100, top = 150): Chart {
  type Pair = { dataIndex?: number; value?: number; x?: number; y?: number };
  return {
    getDataList: () => Array.from({ length: bars }, (_, index) => ({ timestamp: index * MINUTE })),
    getSize: () => ({ width: 1000, height: 500 }),
    getBarSpace: () => 8,
    convertToPixel: vi.fn((points: Pair[]) => points.map(p => ({ x: p.dataIndex! * 8, y: (top - p.value!) * 10 }))),
    convertFromPixel: vi.fn((pixels: Pair[]) => pixels.map(p => ({ value: top - p.y! / 10 }))),
  } as unknown as Chart;
}

function createDrawing(points: Overlay['points'], extra: Partial<Overlay> = {}): Overlay {
  return { id: 'original', name: 'rect', groupId: DRAWING_GROUP_ID, points, styles: { line: { color: 'red' } }, ...extra } as Overlay;
}

const POINTS = [
  { timestamp: 10 * MINUTE, dataIndex: 10, value: 140 },
  { timestamp: 20 * MINUTE, dataIndex: 20, value: 130 },
];

describe('drawing clipboard', () => {
  beforeEach(() => {
    copyDrawing(createChart(), createDrawing(POINTS), MINUTE);
  });

  it('pastes an offset copy that keeps its size and appearance', () => {
    const pasted = createPastedDrawing(createChart(), MINUTE);

    expect(pasted).toMatchObject({ name: 'rect', groupId: DRAWING_GROUP_ID, styles: { line: { color: 'red' } } });
    expect(pasted?.id).toBeUndefined();
    expect(pasted?.points).toEqual([
      { dataIndex: 13, timestamp: 13 * MINUTE, value: expect.closeTo(137.6) },
      { dataIndex: 23, timestamp: 23 * MINUTE, value: expect.closeTo(127.6) },
    ]);
  });

  it('gives points after the last bar an index instead of a timestamp', () => {
    expect(createPastedDrawing(createChart(22), MINUTE)?.points).toEqual([
      expect.objectContaining({ dataIndex: 13, timestamp: 13 * MINUTE }),
      { dataIndex: 23, value: expect.closeTo(127.6) },
    ]);
  });

  it('centers the copy when it would land outside the visible prices', () => {
    const [start, end] = createPastedDrawing(createChart(100, 1000), MINUTE)!.points!;

    expect((start.value! + end.value!) / 2).toBeCloseTo(975);
    expect(start.value! - end.value!).toBeCloseTo(10);
  });

  it('drops the selection state and ignores overlays that are not drawings', () => {
    const chart = createChart();
    copyDrawing(chart, createDrawing(POINTS, { name: 'trade', extendData: { selected: true, riskColor: 'blue' } }), MINUTE);
    expect(copyDrawing(chart, createDrawing(POINTS, { groupId: INDICATOR_RANGE_GROUP_ID }), MINUTE)).toBe(false);

    expect(createPastedDrawing(chart, MINUTE)).toMatchObject({ name: 'trade', extendData: { riskColor: 'blue' } });
    expect(createPastedDrawing(chart, MINUTE)?.extendData).not.toHaveProperty('selected');
  });

  it('pastes nothing on a chart without bars', () => {
    expect(createPastedDrawing(createChart(0), MINUTE)).toBeNull();
  });
});
