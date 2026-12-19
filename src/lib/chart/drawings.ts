import type { KLineData, Overlay, Point } from 'klinecharts';
import type { StoredDrawing, StoredDrawingPoint } from '../../store/useChartStateStore';
import { timestampAtIndex } from './timeAxis';

/** Selection state the chart adds to extendData; it is not part of the drawing. */
const TRANSIENT_EXTEND_KEYS = new Set(['selected', 'showHandles']);

function toPlainData(value: unknown): unknown {
  if (value === undefined || value === null) return undefined;
  return JSON.parse(JSON.stringify(value)) as unknown;
}

function withoutTransientState(extendData: unknown): unknown {
  if (!extendData || typeof extendData !== 'object' || Array.isArray(extendData)) return extendData;
  return Object.fromEntries(
    Object.entries(extendData as Record<string, unknown>).filter(([key]) => !TRANSIENT_EXTEND_KEYS.has(key)),
  );
}

/**
 * Converts a drawing to saved points. A point after the last bar has no
 * timestamp in KlineCharts, so its time is extrapolated from the bar interval.
 */
export function serializeDrawing(
  overlay: Overlay,
  dataList: readonly KLineData[],
  intervalMs: number,
): StoredDrawing | null {
  const timestamps = dataList.map(bar => bar.timestamp);
  const points: StoredDrawingPoint[] = [];
  for (const point of overlay.points) {
    if (typeof point.value !== 'number' || !Number.isFinite(point.value)) return null;
    const timestamp = typeof point.timestamp === 'number'
      ? point.timestamp
      : typeof point.dataIndex === 'number'
        ? timestampAtIndex(timestamps, point.dataIndex, intervalMs)
        : null;
    if (timestamp === null || !Number.isFinite(timestamp)) return null;
    points.push({ timestamp, value: point.value });
  }
  if (points.length === 0) return null;
  return {
    id: overlay.id,
    name: overlay.name,
    points,
    styles: toPlainData(overlay.styles),
    extendData: toPlainData(withoutTransientState(overlay.extendData)),
  };
}

/**
 * Converts saved points to chart points. Times within the loaded bars stay
 * timestamps, so they follow the data; later times become bar offsets past
 * the last bar, because KlineCharts would snap them to the last bar.
 */
export function restoreDrawingPoints(
  points: readonly StoredDrawingPoint[],
  dataList: readonly KLineData[],
  intervalMs: number,
): Partial<Point>[] {
  const lastIndex = dataList.length - 1;
  const lastTimestamp = dataList[lastIndex]?.timestamp;
  return points.map(({ timestamp, value }) => {
    if (lastTimestamp === undefined || timestamp <= lastTimestamp || !(intervalMs > 0)) {
      return { timestamp, value };
    }
    return { dataIndex: lastIndex + Math.round((timestamp - lastTimestamp) / intervalMs), value };
  });
}
