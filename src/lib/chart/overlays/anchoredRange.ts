import type { Chart, Overlay, OverlayCreateFiguresCallbackParams, OverlayFigure, OverlayTemplate } from 'klinecharts';
import { CHART_FONT_FAMILY } from '../fonts';
import { OPEN_RANGE_END } from '../indicators/anchoredVWAP';
import { hexToRgba } from '../utils';
import { highContrastLabelStyles, isFiniteNumber } from './shared';

export const ANCHORED_VWAP_RANGE_OVERLAY = 'anchoredVWAPRange';
export const ANCHORED_VOLUME_PROFILE_RANGE_OVERLAY = 'anchoredVolumeProfileRange';

export type AnchoredIndicatorName = 'AVWAP' | 'AVP';

export function isAnchoredIndicator(name: string): name is AnchoredIndicatorName {
  return name === 'AVWAP' || name === 'AVP';
}

export function getAnchoredRangeLabel(name: AnchoredIndicatorName): string {
  return name === 'AVWAP' ? 'VWAP' : 'VP';
}

/** State an anchored range overlay needs to draw itself. */
export interface AnchoredRangeData {
  label?: string;
  color?: string;
  /** The range follows the latest bar, so only its start is drawn and draggable. */
  openEnd?: boolean;
  hovered?: boolean;
  selected?: boolean;
  editing?: boolean;
}

export type AnchoredRangePart = 'start' | 'end' | 'move';

/** Ordered [start, end] timestamps of a range overlay. A lone or open anchor runs to the latest bar. */
export function getOverlayTimestampRange(overlay: Pick<Overlay, 'points'> & { extendData?: unknown }): [number, number] | null {
  const first = overlay.points?.[0]?.timestamp;
  const second = overlay.points?.[1]?.timestamp;
  if (!isFiniteNumber(first)) return null;
  if (overlay.points.length === 1 || (overlay.extendData as AnchoredRangeData | undefined)?.openEnd) {
    return [first, OPEN_RANGE_END];
  }
  if (!isFiniteNumber(second)) return null;
  return [Math.min(first, second), Math.max(first, second)];
}

/** Merges `patch` into an overlay's object-shaped extendData. */
export function patchOverlayExtendData(chart: Chart, overlay: Pick<Overlay, 'id' | 'extendData'>, patch: Record<string, unknown>): void {
  const current = overlay.extendData && typeof overlay.extendData === 'object'
    ? overlay.extendData as Record<string, unknown>
    : {};
  chart.overrideOverlay({ id: overlay.id, extendData: { ...current, ...patch } });
}

export function getAnchoredIndicatorForRangeOverlay(name: string): AnchoredIndicatorName | null {
  if (name === ANCHORED_VWAP_RANGE_OVERLAY) return 'AVWAP';
  if (name === ANCHORED_VOLUME_PROFILE_RANGE_OVERLAY) return 'AVP';
  return null;
}

export function getRangeOverlayForAnchoredIndicator(name: string): string | null {
  if (name === 'AVWAP') return ANCHORED_VWAP_RANGE_OVERLAY;
  if (name === 'AVP') return ANCHORED_VOLUME_PROFILE_RANGE_OVERLAY;
  return null;
}

export function isAnchoredRangeOverlay(name: string): boolean {
  return getAnchoredIndicatorForRangeOverlay(name) !== null;
}

/** Snaps a newly drawn range to existing candles. */
export function clampAnchoredRangeToData(chart: Chart, overlay: Overlay): Overlay {
  const dataList = chart.getDataList();
  if (dataList.length === 0 || overlay.points.length === 0) return overlay;

  const lastIndex = dataList.length - 1;
  const pointIndexes = overlay.points.map(point => {
    if (typeof point.dataIndex === 'number' && Number.isFinite(point.dataIndex)) {
      return point.dataIndex;
    }
    if (typeof point.timestamp === 'number' && Number.isFinite(point.timestamp)) {
      const index = dataList.findIndex(candle => candle.timestamp >= point.timestamp!);
      return index >= 0 ? index : lastIndex;
    }
    return 0;
  });
  const points = overlay.points.map((point, index) => {
    const dataIndex = Math.max(0, Math.min(lastIndex, Math.round(pointIndexes[index])));
    return {
      ...point,
      dataIndex,
      timestamp: dataList[dataIndex].timestamp,
    };
  });
  const changed = points.some((point, index) =>
    point.dataIndex !== overlay.points[index].dataIndex || point.timestamp !== overlay.points[index].timestamp,
  );
  if (!changed) return overlay;

  chart.overrideOverlay({ id: overlay.id, points });
  return chart.getOverlayById(overlay.id) ?? { ...overlay, points };
}

const RANGE_HIT_HALF_WIDTH = 6;

/**
 * Draws the edges of an anchored range and a tag at its start. Only the edges
 * and the tag take pointer events, so the chart can be panned through the range.
 */
function createAnchoredRangeFigures(
  { coordinates, bounding, overlay }: OverlayCreateFiguresCallbackParams,
  defaultLabel: string,
  defaultColor: string,
): OverlayFigure[] {
  if (coordinates.length === 0) return [];
  const data = (overlay.extendData ?? {}) as AnchoredRangeData;
  const accent = data.color ?? defaultColor;
  const active = !!(data.hovered || data.selected || data.editing);
  const top = 0;
  const bottom = bounding.height;
  const hasEnd = coordinates.length > 1 && !data.openEnd;
  const left = hasEnd ? Math.min(coordinates[0].x, coordinates[1].x) : coordinates[0].x;
  const right = hasEnd ? Math.max(coordinates[0].x, coordinates[1].x) : left;
  const figures: OverlayFigure[] = [];

  if (hasEnd && active) {
    figures.push({
      type: 'polygon',
      ignoreEvent: true,
      attrs: { coordinates: [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }] },
      styles: { style: 'fill', color: hexToRgba(accent, 0.08) },
    });
  }

  const edges: [AnchoredRangePart, number][] = hasEnd ? [['start', left], ['end', right]] : [['start', left]];
  for (const [part, x] of edges) {
    figures.push({
      type: 'line',
      ignoreEvent: true,
      attrs: { coordinates: [{ x, y: top }, { x, y: bottom }] },
      styles: { color: hexToRgba(accent, active ? 1 : 0.45), style: 'dashed', dashedValue: [4, 4], size: active ? 2 : 1 },
    }, {
      // A thin line is hard to grab, so an invisible strip around it takes the pointer.
      key: part,
      type: 'polygon',
      attrs: {
        coordinates: [
          { x: x - RANGE_HIT_HALF_WIDTH, y: top }, { x: x + RANGE_HIT_HALF_WIDTH, y: top },
          { x: x + RANGE_HIT_HALF_WIDTH, y: bottom }, { x: x - RANGE_HIT_HALF_WIDTH, y: bottom },
        ],
      },
      styles: { style: 'fill', color: 'transparent' },
    });
  }

  figures.push({
    key: 'move',
    type: 'text',
    attrs: { x: left, y: bottom - 6, text: data.label ?? defaultLabel, align: 'left', baseline: 'bottom' },
    styles: { ...highContrastLabelStyles(accent, 11), family: CHART_FONT_FAMILY },
  });
  return figures;
}

export const anchoredVWAPRange: OverlayTemplate = {
  name: ANCHORED_VWAP_RANGE_OVERLAY,
  // One click places the anchor. Sessions with a fixed end still supply two points.
  totalStep: 2,
  needDefaultXAxisFigure: true,
  createPointFigures: params => createAnchoredRangeFigures(params, 'VWAP', '#2196F3'),
};

export const anchoredVolumeProfileRange: OverlayTemplate = {
  name: ANCHORED_VOLUME_PROFILE_RANGE_OVERLAY,
  totalStep: 3,
  needDefaultXAxisFigure: true,
  createPointFigures: params => createAnchoredRangeFigures(params, 'VP', '#FF9800'),
};
