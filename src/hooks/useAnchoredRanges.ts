import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import type { Chart, DomPosition, OverlayCreate, OverlayEvent } from 'klinecharts';
import { CANDLE_PANE_ID } from '../lib/chart/constants';
import { OPEN_RANGE_END } from '../lib/chart/indicators/anchoredVWAP';
import { patchOverlayExtendData, type AnchoredRangeData, type AnchoredRangePart } from '../lib/chart/overlays';

type RangeHandlers = Pick<OverlayCreate,
  'onClick' | 'onDoubleClick' | 'onRightClick' | 'onSelected' | 'onDeselected' | 'onRemoved'
  | 'onMouseEnter' | 'onMouseLeave' | 'onPressedMoveStart' | 'onPressedMoving' | 'onPressedMoveEnd'>;

interface UseAnchoredRangesOptions {
  chartRef: React.RefObject<Chart | null>;
  /** Stored [start, end] timestamps of the indicator linked to a range overlay. */
  getRange: (overlayId: string) => [number, number] | null;
  /** Shows a range on the chart while it is being dragged. */
  onPreview: (overlayId: string, startTimestamp: number, endTimestamp: number) => void;
  /** Saves the range when a drag ends. */
  onCommit: (overlayId: string, startTimestamp: number, endTimestamp: number) => void;
  onEdit: (overlayId: string) => void;
  /** Overlay of the indicator whose properties are open. */
  editingOverlayId: string | null;
}

interface RangeDrag {
  overlayId: string;
  part: AnchoredRangePart;
  pointerIndex: number;
  startIndex: number;
  endIndex: number;
  original: [number, number];
  range: [number, number];
}

function patchRange(chart: Chart | null, overlayId: string, patch: AnchoredRangeData): void {
  const overlay = chart?.getOverlayById?.(overlayId);
  if (chart && overlay) patchOverlayExtendData(chart, overlay, { ...patch });
}

/** Last bar that opened at or before a timestamp, which is where the overlay draws it. */
export function findDataIndex(dataList: { timestamp: number }[], timestamp: number): number {
  const next = dataList.findIndex(data => data.timestamp > timestamp);
  return next < 0 ? dataList.length - 1 : Math.max(0, next - 1);
}

/** Overlay points for a range. An open end sits on the latest bar and is not drawn. */
export function getRangePoints(chart: Chart, range: [number, number]) {
  const dataList = chart.getDataList();
  return range.map(timestamp => {
    const dataIndex = findDataIndex(dataList, timestamp);
    const bar = dataList[dataIndex];
    // The exact anchor is kept, so it survives a visit to a higher timeframe.
    return { dataIndex, timestamp: timestamp === OPEN_RANGE_END ? bar.timestamp : timestamp, value: bar.close };
  });
}

/** Pointer interaction for the range overlays of the anchored indicators. */
export function useAnchoredRanges(options: UseAnchoredRangesOptions) {
  const { chartRef, editingOverlayId } = options;
  const latestRef = useRef(options);
  useLayoutEffect(() => {
    latestRef.current = options;
  });
  const dragRef = useRef<RangeDrag | null>(null);
  const selectedRangeRef = useRef<string | null>(null);

  useEffect(() => {
    if (!editingOverlayId) return;
    const chart = chartRef.current;
    patchRange(chart, editingOverlayId, { editing: true });
    return () => patchRange(chart, editingOverlayId, { editing: false });
  }, [chartRef, editingOverlayId]);

  const createRangeHandlers = useCallback((chart: Chart): RangeHandlers => {
    const setCursor = (cursor: string) => {
      const dom = chart.getDom?.(CANDLE_PANE_ID, 'main' as DomPosition);
      if (dom) dom.style.cursor = cursor;
    };
    const pointerIndex = (event: OverlayEvent): number | undefined => {
      if (event.x === undefined) return undefined;
      const point = chart.convertFromPixel([{ x: event.x }], { paneId: CANDLE_PANE_ID });
      return (Array.isArray(point) ? point[0] : point)?.dataIndex;
    };

    return {
      onMouseEnter: ({ overlay }) => {
        setCursor('ew-resize');
        patchRange(chart, overlay.id, { hovered: true });
        return true;
      },
      onMouseLeave: ({ overlay }) => {
        setCursor('crosshair');
        patchRange(chart, overlay.id, { hovered: false });
        return true;
      },
      onSelected: ({ overlay }) => {
        selectedRangeRef.current = overlay.id;
        patchRange(chart, overlay.id, { selected: true });
        return true;
      },
      onDeselected: ({ overlay }) => {
        if (selectedRangeRef.current === overlay.id) selectedRangeRef.current = null;
        patchRange(chart, overlay.id, { selected: false });
        return true;
      },
      onRemoved: ({ overlay }) => {
        if (selectedRangeRef.current === overlay.id) selectedRangeRef.current = null;
        if (dragRef.current?.overlayId === overlay.id) dragRef.current = null;
        setCursor('crosshair');
        return true;
      },
      onClick: ({ overlay, figureKey }) => {
        if (figureKey === 'move') latestRef.current.onEdit(overlay.id);
        return true;
      },
      onDoubleClick: ({ overlay }) => {
        latestRef.current.onEdit(overlay.id);
        return true;
      },
      // KlineCharts deletes an overlay on right click by default, which would orphan the indicator.
      onRightClick: () => true,
      onPressedMoveStart: event => {
        dragRef.current = null;
        const range = latestRef.current.getRange(event.overlay.id);
        const index = pointerIndex(event);
        const part = event.figureKey;
        if (!range || index === undefined || (part !== 'start' && part !== 'end' && part !== 'move')) return true;
        const dataList = chart.getDataList();
        dragRef.current = {
          overlayId: event.overlay.id,
          part,
          pointerIndex: index,
          startIndex: findDataIndex(dataList, range[0]),
          endIndex: findDataIndex(dataList, range[1]),
          original: range,
          range,
        };
        return true;
      },
      // Returning true replaces the default drag, which moves every point freely.
      onPressedMoving: event => {
        const drag = dragRef.current;
        const index = pointerIndex(event);
        const dataList = chart.getDataList();
        if (!drag || index === undefined || dataList.length === 0) return true;
        const last = dataList.length - 1;
        const isOpen = drag.original[1] === OPEN_RANGE_END;
        const delta = index - drag.pointerIndex;
        let [start, end] = drag.original;
        if (drag.part === 'end') {
          const next = Math.max(drag.startIndex, Math.min(last, drag.endIndex + delta));
          if (next !== drag.endIndex) end = Math.max(start, dataList[next].timestamp);
        } else {
          const movesEnd = drag.part === 'move' && !isOpen;
          const maxDelta = movesEnd ? last - drag.endIndex : (isOpen ? last : drag.endIndex) - drag.startIndex;
          const shift = Math.max(-drag.startIndex, Math.min(maxDelta, delta));
          if (shift !== 0) {
            start = dataList[drag.startIndex + shift].timestamp;
            if (movesEnd) end = dataList[drag.endIndex + shift].timestamp;
          }
        }
        if (start === drag.range[0] && end === drag.range[1]) return true;
        drag.range = [start, end];
        latestRef.current.onPreview(drag.overlayId, start, end);
        return true;
      },
      onPressedMoveEnd: () => {
        const drag = dragRef.current;
        dragRef.current = null;
        if (drag && (drag.range[0] !== drag.original[0] || drag.range[1] !== drag.original[1])) {
          latestRef.current.onCommit(drag.overlayId, drag.range[0], drag.range[1]);
        }
        return true;
      },
    };
  }, []);

  return { createRangeHandlers, selectedRangeRef };
}
