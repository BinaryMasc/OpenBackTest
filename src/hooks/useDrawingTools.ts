import { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import type { Chart, Overlay, OverlayCreate, Point } from 'klinecharts';
import { CANDLE_PANE_ID, DRAWING_GROUP_ID, INDICATOR_RANGE_GROUP_ID } from '../lib/chart/constants';
import { resolveAppearance, toOverlayAppearance } from '../lib/chart/drawingAppearance';
import { useChartStyleStore } from '../store/useChartStyleStore';
import {
  clampAnchoredRangeToData,
  getAnchoredIndicatorForRangeOverlay,
  getAnchoredRangeLabel,
  patchOverlayExtendData,
} from '../lib/chart/overlays';

interface UseDrawingToolsOptions {
  chartRef: React.RefObject<Chart | null>;
  containerRef: React.RefObject<HTMLDivElement | null>;
  onOverlayCreated: (overlay: Overlay) => void;
  onOverlayChanged?: (overlay: Overlay) => void;
  onOverlaySelected: (overlay: Overlay | null) => void;
}

/** Styles and data of a new drawing, using the tool's last chosen appearance. */
function newDrawingAppearance(toolName: string) {
  const saved = useChartStyleStore.getState().drawingAppearances[toolName];
  return toOverlayAppearance(toolName, resolveAppearance(toolName, saved));
}

export function useDrawingTools({
  chartRef,
  containerRef,
  onOverlayCreated,
  onOverlayChanged,
  onOverlaySelected,
}: UseDrawingToolsOptions) {
  const [activeTool, setActiveTool] = useState<string | null>(null);
  const selectedForDeleteRef = useRef<string | null>(null);
  const drawingIdRef = useRef<string | null>(null);

  // The chart re-renders on every data tick, which hands this hook new
  // callbacks. Reading the latest values from a ref keeps the handlers and the
  // pencil listeners stable, so a long pencil stroke is not cut off mid-drag.
  const latestRef = useRef({ onOverlayCreated, onOverlayChanged, onOverlaySelected });
  useLayoutEffect(() => {
    latestRef.current = { onOverlayCreated, onOverlayChanged, onOverlaySelected };
  });

  /**
   * Selection, editing and move handlers shared by new, restored and redone
   * drawings, so every drawing behaves and saves the same way.
   */
  const createDrawingHandlers = useCallback((): Pick<OverlayCreate,
    'onSelected' | 'onDeselected' | 'onDoubleClick' | 'onPressedMoveEnd'> => ({
    onSelected: (event: { overlay: Overlay }) => {
      selectedForDeleteRef.current = event.overlay.id;
      const chart = chartRef.current;
      if (chart && event.overlay.name === 'trade') patchOverlayExtendData(chart, event.overlay, { selected: true });
      return true;
    },
    onDeselected: (event: { overlay: Overlay }) => {
      if (selectedForDeleteRef.current === event.overlay.id) {
        selectedForDeleteRef.current = null;
      }
      const chart = chartRef.current;
      if (chart && event.overlay.name === 'trade') patchOverlayExtendData(chart, event.overlay, { selected: false });
      return true;
    },
    onDoubleClick: (event: { overlay: Overlay }) => {
      latestRef.current.onOverlaySelected(event.overlay);
      return true;
    },
    onPressedMoveEnd: (event: { overlay: Overlay }) => {
      latestRef.current.onOverlayChanged?.(event.overlay);
      return true;
    },
  }), [chartRef]);

  /** Drops the active tool and any drawing that is still missing points. */
  const cancelDrawing = useCallback(() => {
    const drawingId = drawingIdRef.current;
    drawingIdRef.current = null;
    if (drawingId) chartRef.current?.removeOverlay({ id: drawingId });
    setActiveTool(null);
  }, [chartRef]);

  const handleToolClick = useCallback((toolName: string) => {
    const chart = chartRef.current;
    if (!chart) return;

    cancelDrawing();
    if (activeTool === toolName) return;

    setActiveTool(toolName);
    if (toolName === 'pencil') return;

    const overlayId = `overlay_${Date.now()}`;
    const anchoredIndicator = getAnchoredIndicatorForRangeOverlay(toolName);
    const isAnchoredRange = anchoredIndicator !== null;
    const config: OverlayCreate = {
      name: toolName,
      id: overlayId,
      groupId: isAnchoredRange ? INDICATOR_RANGE_GROUP_ID : DRAWING_GROUP_ID,
      // The indicator that owns an anchored range chooses its color.
      ...(anchoredIndicator
        ? { extendData: { label: getAnchoredRangeLabel(anchoredIndicator) } }
        : newDrawingAppearance(toolName)),
      ...(toolName === 'text' && { extendData: 'Text' }),
      onDrawEnd: (event: { overlay: Overlay }) => {
        drawingIdRef.current = null;
        const overlay = isAnchoredRange
          ? clampAnchoredRangeToData(chart, event.overlay)
          : event.overlay;
        if (!isAnchoredRange) {
          latestRef.current.onOverlaySelected(overlay);
          selectedForDeleteRef.current = overlay.id;
        }
        latestRef.current.onOverlayCreated(overlay);
        setActiveTool(null);
        return true;
      },
      // A right click while drawing removes the unfinished overlay.
      onRemoved: (event: { overlay: Overlay }) => {
        if (drawingIdRef.current === event.overlay.id) {
          drawingIdRef.current = null;
          setActiveTool(null);
        }
        return true;
      },
      // The indicator that owns an anchored range installs its own handlers.
      ...(!isAnchoredRange && createDrawingHandlers()),
    };

    drawingIdRef.current = overlayId;
    chart.createOverlay(config);
  }, [activeTool, cancelDrawing, chartRef, createDrawingHandlers]);

  useEffect(() => {
    const container = containerRef.current;
    const chart = chartRef.current;
    if (!container || !chart) return;
    if (activeTool !== 'pencil') return;

    let isDrawing = false;
    let pencilOverlayId: string | null = null;
    let currentPoints: Partial<Point>[] = [];

    const toPoint = (e: MouseEvent): Partial<Point> | undefined => {
      const rect = container.getBoundingClientRect();
      const converted = chart.convertFromPixel(
        [{ x: e.clientX - rect.left, y: e.clientY - rect.top }],
        { paneId: CANDLE_PANE_ID }
      );
      return Array.isArray(converted) ? converted[0] : converted;
    };

    // The pencil owns the pointer while it is active. KlineCharts listens on
    // an element inside the container, so stopping the event during capture
    // keeps it from selecting or dragging the overlays under the cursor.
    // This matters when a scaled y-axis leaves other drawings under the pen.
    const claim = (e: MouseEvent) => {
      e.stopPropagation();
      e.preventDefault();
    };

    const handleMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      claim(e);
      const point = toPoint(e);
      if (!point) return;
      chart.setScrollEnabled(false);
      isDrawing = true;
      currentPoints = [point];
      pencilOverlayId = chart.createOverlay(
        {
          name: 'pencil',
          groupId: DRAWING_GROUP_ID,
          points: currentPoints,
          ...newDrawingAppearance('pencil'),
          ...createDrawingHandlers(),
        },
        CANDLE_PANE_ID
      ) as string;
    };

    const handleMouseMove = (e: MouseEvent) => {
      claim(e);
      if (!isDrawing || !pencilOverlayId) return;
      const point = toPoint(e);
      if (!point) return;
      currentPoints.push(point);
      chart.overrideOverlay({ id: pencilOverlayId, points: currentPoints });
    };

    const finishStroke = () => {
      if (!isDrawing) return;
      const overlay = pencilOverlayId ? chart.getOverlayById(pencilOverlayId) : null;
      const isStroke = currentPoints.length > 1;
      isDrawing = false;
      pencilOverlayId = null;
      currentPoints = [];
      chart.setScrollEnabled(true);
      if (!overlay) return;
      if (!isStroke) {
        // A click without a drag leaves nothing visible to keep.
        chart.removeOverlay({ id: overlay.id });
        return;
      }
      // The pencil stays active for the next stroke, so the editor stays closed.
      selectedForDeleteRef.current = overlay.id;
      latestRef.current.onOverlayCreated(overlay);
    };

    const handleMouseUp = (e: MouseEvent) => {
      if (isDrawing) claim(e);
      finishStroke();
    };

    const capture = { capture: true };
    container.addEventListener('mousedown', handleMouseDown, capture);
    container.addEventListener('mousemove', handleMouseMove, capture);
    container.addEventListener('mouseup', handleMouseUp, capture);
    container.addEventListener('mouseleave', finishStroke);
    return () => {
      container.removeEventListener('mousedown', handleMouseDown, capture);
      container.removeEventListener('mousemove', handleMouseMove, capture);
      container.removeEventListener('mouseup', handleMouseUp, capture);
      container.removeEventListener('mouseleave', finishStroke);
      // Putting the pencil away mid-stroke keeps what was drawn.
      finishStroke();
    };
  }, [activeTool, chartRef, containerRef, createDrawingHandlers]);

  return { activeTool, handleToolClick, cancelDrawing, selectedForDeleteRef, setActiveTool, createDrawingHandlers };
}
