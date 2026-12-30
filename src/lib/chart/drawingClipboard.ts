import type { Chart, DomPosition, Overlay, OverlayCreate, Point } from 'klinecharts';
import type { StoredDrawing } from '../../store/useChartStateStore';
import { CANDLE_PANE_ID, DRAWING_GROUP_ID } from './constants';
import { restoreDrawingPoints, serializeDrawing } from './drawings';
import { findDataIndex } from './timeAxis';

/** Distance in pixels between a drawing and its pasted copy. */
const PASTE_OFFSET = 24;

/** Shared by every chart, so a drawing can be pasted into another one. */
let copiedDrawing: StoredDrawing | null = null;

/** Keeps a copy of a drawing. Returns false when the overlay cannot be copied. */
export function copyDrawing(chart: Chart, overlay: Overlay, intervalMs: number): boolean {
  if (overlay.groupId !== DRAWING_GROUP_ID) return false;
  const drawing = serializeDrawing(overlay, chart.getDataList(), intervalMs);
  if (!drawing) return false;
  copiedDrawing = drawing;
  return true;
}

interface PlacedPoint {
  dataIndex: number;
  value: number;
}

/** How far to move one axis: a small offset, or to the center if that would be out of view. */
function getShift(pixels: number[], size: number): number {
  const min = Math.min(...pixels);
  const max = Math.max(...pixels);
  const isVisible = max + PASTE_OFFSET >= 0 && min + PASTE_OFFSET <= size;
  return isVisible ? PASTE_OFFSET : size / 2 - (min + max) / 2;
}

/**
 * Places the copied points on a chart. All points move by the same number of
 * bars and the same price, so the drawing keeps its exact size.
 */
function placePoints(chart: Chart, points: PlacedPoint[]): PlacedPoint[] {
  const pane = { paneId: CANDLE_PANE_ID };
  const size = chart.getSize(CANDLE_PANE_ID, 'main' as DomPosition);
  const converted = chart.convertToPixel(points, pane);
  const pixels = Array.isArray(converted) ? converted : [converted];
  const xs = pixels.map(pixel => pixel.x ?? 0);
  const ys = pixels.map(pixel => pixel.y ?? 0);
  if (!size) return points;

  const barSpace = chart.getBarSpace();
  const shiftX = getShift(xs, size.width);
  // An offset of less than half a bar would leave the copy on top of the original.
  const bars = shiftX === PASTE_OFFSET ? Math.max(1, Math.round(shiftX / barSpace)) : Math.round(shiftX / barSpace);
  const firstIndex = Math.min(...points.map(point => point.dataIndex));
  const indexShift = Math.max(bars, -firstIndex);

  const moved = chart.convertFromPixel([{ y: ys[0] }, { y: ys[0] + getShift(ys, size.height) }], pane);
  const [from, to] = Array.isArray(moved) ? moved : [];
  const valueShift = (to?.value ?? 0) - (from?.value ?? 0);
  return points.map(point => ({
    dataIndex: point.dataIndex + indexShift,
    value: point.value + valueShift,
  }));
}

/** Describes a new overlay with the copied drawing, or null when there is nothing to paste. */
export function createPastedDrawing(chart: Chart, intervalMs: number): OverlayCreate | null {
  const dataList = chart.getDataList();
  if (!copiedDrawing || dataList.length === 0) return null;
  const { name, styles, extendData } = structuredClone(copiedDrawing);
  const points = restoreDrawingPoints(copiedDrawing.points, dataList, intervalMs).map(point => ({
    dataIndex: point.dataIndex ?? findDataIndex(dataList, point.timestamp ?? 0),
    value: point.value ?? 0,
  }));
  return {
    name,
    groupId: DRAWING_GROUP_ID,
    points: placePoints(chart, points).map((point): Partial<Point> => ({
      ...point,
      // Bars that have not formed yet have no timestamp in KlineCharts.
      ...(point.dataIndex < dataList.length && { timestamp: dataList[point.dataIndex].timestamp }),
    })),
    styles: (styles as OverlayCreate['styles']) ?? undefined,
    extendData,
  };
}
