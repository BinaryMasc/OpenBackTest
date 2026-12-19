import { describe, expect, it } from 'vitest';
import type { KLineData, Overlay } from 'klinecharts';
import { restoreDrawingPoints, serializeDrawing } from '../../../src/lib/chart/drawings';

const MINUTE = 60_000;
const dataList = [1, 2, 3].map(index => ({ timestamp: index * MINUTE, close: 10 })) as KLineData[];

function overlay(partial: Partial<Overlay>): Overlay {
  return { id: 'line-1', name: 'segment', points: [], styles: null, extendData: undefined, ...partial } as Overlay;
}

describe('serializeDrawing', () => {
  it('saves points, styles and data, and extrapolates times after the last bar', () => {
    const drawing = serializeDrawing(overlay({
      points: [{ dataIndex: 0, timestamp: MINUTE, value: 10 }, { dataIndex: 5, value: 12 }],
      styles: { line: { color: 'red' } },
      extendData: { rewardColor: '#00ff00', selected: true, showHandles: true },
    }), dataList, MINUTE);

    expect(drawing).toEqual({
      id: 'line-1',
      name: 'segment',
      points: [{ timestamp: MINUTE, value: 10 }, { timestamp: 6 * MINUTE, value: 12 }],
      styles: { line: { color: 'red' } },
      extendData: { rewardColor: '#00ff00' },
    });
  });

  it('keeps text drawings and skips drawings without usable points', () => {
    expect(serializeDrawing(overlay({
      name: 'text', points: [{ timestamp: MINUTE, value: 10 }], extendData: 'Note',
    }), dataList, MINUTE)).toMatchObject({ extendData: 'Note', styles: undefined });
    expect(serializeDrawing(overlay({ points: [] }), dataList, MINUTE)).toBeNull();
    expect(serializeDrawing(overlay({ points: [{ timestamp: MINUTE }] }), dataList, MINUTE)).toBeNull();
    expect(serializeDrawing(overlay({ points: [{ value: 1 }] }), dataList, MINUTE)).toBeNull();
  });
});

describe('restoreDrawingPoints', () => {
  it('keeps loaded times as timestamps and places later times after the last bar', () => {
    expect(restoreDrawingPoints([
      { timestamp: 2 * MINUTE, value: 10 },
      { timestamp: 6 * MINUTE, value: 12 },
    ], dataList, MINUTE)).toEqual([
      { timestamp: 2 * MINUTE, value: 10 },
      { dataIndex: 5, value: 12 },
    ]);
  });

  it('round-trips a future point', () => {
    const points = [{ timestamp: 9 * MINUTE, value: 1 }];
    const restored = restoreDrawingPoints(points, dataList, MINUTE);
    expect(serializeDrawing(overlay({ points: restored }), dataList, MINUTE)?.points).toEqual(points);
  });

  it('keeps timestamps when there are no bars yet', () => {
    expect(restoreDrawingPoints([{ timestamp: 5, value: 1 }], [], MINUTE)).toEqual([{ timestamp: 5, value: 1 }]);
  });
});
