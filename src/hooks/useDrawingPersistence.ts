import { useCallback, useEffect, useRef, type RefObject } from 'react';
import type { Chart, OverlayCreate } from 'klinecharts';
import { TIMEFRAME_SECONDS, type Timeframe } from '../types';
import { CANDLE_PANE_ID, DRAWING_GROUP_ID } from '../lib/chart/constants';
import { restoreDrawingPoints, serializeDrawing } from '../lib/chart/drawings';
import type { StoredDrawing } from '../store/useChartStateStore';
import { useChartStateStore } from '../store/useChartStateStore';

export type DrawingHandlers = Partial<Pick<OverlayCreate,
  'onSelected' | 'onDeselected' | 'onDoubleClick' | 'onPressedMoveStart' | 'onPressedMoveEnd'>>;

interface UseDrawingPersistenceOptions {
  chartRef: RefObject<Chart | null>;
  chartReady: boolean;
  /** Drawings are restored once the chart has bars to place them on. */
  dataReady: boolean;
  chartId: string;
  /** Provider-symbol key such as "BINANCE.BTCUSDT", or null to keep nothing. */
  storageKey: string | null;
  timeframe: Timeframe;
  /** Event handlers for restored drawings. Read when the drawings are restored. */
  handlersRef: RefObject<(() => DrawingHandlers) | null>;
  /** Runs after the chart switches to another key's drawings. */
  onRestored?: () => void;
}

/**
 * Identifies the drawings on the chart. Points after the last bar are kept as
 * bar offsets, which depend on the timeframe, so a new timeframe restores them.
 */
function restoreToken(storageKey: string | null, timeframe: Timeframe): string | null {
  return storageKey ? `${storageKey}@${timeframe}` : null;
}

/**
 * Saves the chart's drawings for each provider and symbol, and puts them back
 * when that provider and symbol is shown again.
 */
export function useDrawingPersistence({
  chartRef,
  chartReady,
  dataReady,
  chartId,
  storageKey,
  timeframe,
  handlersRef,
  onRestored,
}: UseDrawingPersistenceOptions) {
  const drawingIdsRef = useRef(new Set<string>());
  const restoredKeyRef = useRef<string | null | undefined>(undefined);
  const storageKeyRef = useRef(storageKey);
  const timeframeRef = useRef(timeframe);
  const onRestoredRef = useRef(onRestored);

  useEffect(() => {
    storageKeyRef.current = storageKey;
    timeframeRef.current = timeframe;
    onRestoredRef.current = onRestored;
  }, [onRestored, storageKey, timeframe]);

  const trackDrawing = useCallback((overlayId: string) => {
    drawingIdsRef.current.add(overlayId);
  }, []);

  const saveDrawings = useCallback(() => {
    const chart = chartRef.current;
    const key = storageKeyRef.current;
    // Until the stored drawings are on the chart, saving would erase them.
    if (!chart || !key || restoredKeyRef.current !== restoreToken(key, timeframeRef.current)) return;
    const dataList = chart.getDataList();
    const intervalMs = TIMEFRAME_SECONDS[timeframeRef.current] * 1000;
    const drawings: StoredDrawing[] = [];
    drawingIdsRef.current.forEach(id => {
      const overlay = chart.getOverlayById(id);
      if (!overlay || overlay.groupId !== DRAWING_GROUP_ID) return;
      const drawing = serializeDrawing(overlay, dataList, intervalMs);
      if (drawing) drawings.push(drawing);
    });
    useChartStateStore.getState().saveDrawings(key, chartId, drawings);
  }, [chartId, chartRef]);

  useEffect(() => {
    if (!chartReady) restoredKeyRef.current = undefined;
  }, [chartReady]);

  useEffect(() => {
    const chart = chartRef.current;
    const token = restoreToken(storageKey, timeframe);
    if (!chart || !chartReady || !dataReady || restoredKeyRef.current === token) return;

    chart.removeOverlay({ groupId: DRAWING_GROUP_ID });
    drawingIdsRef.current.clear();
    restoredKeyRef.current = token;

    if (storageKey) {
      const dataList = chart.getDataList();
      const intervalMs = TIMEFRAME_SECONDS[timeframe] * 1000;
      const handlers = handlersRef.current?.() ?? {};
      for (const drawing of useChartStateStore.getState().getDrawings(storageKey, chartId)) {
        const id = chart.createOverlay({
          name: drawing.name,
          id: drawing.id,
          groupId: DRAWING_GROUP_ID,
          points: restoreDrawingPoints(drawing.points, dataList, intervalMs),
          styles: drawing.styles ?? undefined,
          extendData: drawing.extendData,
          ...handlers,
        } as OverlayCreate, CANDLE_PANE_ID);
        if (typeof id === 'string') drawingIdsRef.current.add(id);
      }
    }
    onRestoredRef.current?.();
  }, [chartId, chartReady, chartRef, dataReady, handlersRef, storageKey, timeframe]);

  return { trackDrawing, saveDrawings };
}
