import { useRef, useCallback, useState } from 'react';
import type { Chart, Overlay, OverlayCreate, Point } from 'klinecharts';

type OverlayPoints = Partial<Point>[];

type HistoryAction =
  | { type: 'ADD' | 'REMOVE'; overlayId: string; config: OverlayCreate }
  | { type: 'MOVE'; overlayId: string; before: OverlayPoints; after: OverlayPoints };

/** Puts an overlay at the given points. */
type MoveOverlay = (overlayId: string, points: OverlayPoints) => void;

const MAX_HISTORY = 50;

/** KlineCharts edits points in place while dragging, so history never shares them. */
export function clonePoints(points: readonly Partial<Point>[]): OverlayPoints {
  return points.map(point => ({ ...point }));
}

/** Everything needed to recreate an overlay, including its event handlers. */
function snapshotOverlay(overlay: Overlay): OverlayCreate {
  return {
    name: overlay.name,
    id: overlay.id,
    groupId: overlay.groupId,
    points: clonePoints(overlay.points),
    styles: overlay.styles,
    extendData: overlay.extendData,
    onPressedMoveStart: overlay.onPressedMoveStart,
    onPressedMoveEnd: overlay.onPressedMoveEnd,
    onSelected: overlay.onSelected,
    onDeselected: overlay.onDeselected,
    onDoubleClick: overlay.onDoubleClick,
  };
}

/** Removes an overlay, first recording its latest state so it comes back unchanged. */
function removeRecorded(chart: Chart, action: Extract<HistoryAction, { config: OverlayCreate }>): void {
  const overlay = chart.getOverlayById?.(action.overlayId);
  if (overlay) action.config = snapshotOverlay(overlay);
  chart.removeOverlay({ id: action.overlayId });
}

function recreate(chart: Chart, config: OverlayCreate): Overlay | null {
  chart.createOverlay({ ...config, points: clonePoints(config.points ?? []) });
  return chart.getOverlayById?.(config.id!) ?? null;
}

function applyMove(chart: Chart, overlayId: string, points: OverlayPoints, moveOverlay?: MoveOverlay): void {
  if (moveOverlay) moveOverlay(overlayId, clonePoints(points));
  else chart.overrideOverlay({ id: overlayId, points: clonePoints(points) });
}

export function useUndoRedo() {
  const undoStack = useRef<HistoryAction[]>([]);
  const redoStack = useRef<HistoryAction[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  const updateFlags = useCallback(() => {
    setCanUndo(undoStack.current.length > 0);
    setCanRedo(redoStack.current.length > 0);
  }, []);

  const recordAction = useCallback((action: HistoryAction) => {
    undoStack.current.push(action);
    redoStack.current = [];
    if (undoStack.current.length > MAX_HISTORY) undoStack.current.shift();
    updateFlags();
  }, [updateFlags]);

  const recordAdd = useCallback((overlay: Overlay) => {
    recordAction({ type: 'ADD', overlayId: overlay.id, config: snapshotOverlay(overlay) });
  }, [recordAction]);

  const recordRemove = useCallback((overlay: Overlay) => {
    recordAction({ type: 'REMOVE', overlayId: overlay.id, config: snapshotOverlay(overlay) });
  }, [recordAction]);

  const recordMove = useCallback((overlayId: string, before: OverlayPoints, after: OverlayPoints) => {
    recordAction({ type: 'MOVE', overlayId, before: clonePoints(before), after: clonePoints(after) });
  }, [recordAction]);

  const undo = useCallback((
    chart: Chart | null,
    onOverlayDeselected?: (id: string) => void,
    onOverlayRestored?: (overlay: Overlay) => void,
    moveOverlay?: MoveOverlay,
  ) => {
    if (!chart) return;
    const action = undoStack.current.pop();
    if (!action) return;
    redoStack.current.push(action);
    if (action.type === 'MOVE') {
      applyMove(chart, action.overlayId, action.before, moveOverlay);
    } else if (action.type === 'ADD') {
      removeRecorded(chart, action);
      onOverlayDeselected?.(action.overlayId);
    } else {
      const overlay = recreate(chart, action.config);
      if (overlay) onOverlayRestored?.(overlay);
    }
    updateFlags();
  }, [updateFlags]);

  const redo = useCallback((
    chart: Chart | null,
    onOverlaySelected?: (overlay: Overlay) => void,
    onOverlayRemoved?: (id: string) => void,
    moveOverlay?: MoveOverlay,
  ) => {
    if (!chart) return;
    const action = redoStack.current.pop();
    if (!action) return;
    undoStack.current.push(action);
    if (action.type === 'MOVE') {
      applyMove(chart, action.overlayId, action.after, moveOverlay);
    } else if (action.type === 'ADD') {
      const overlay = recreate(chart, action.config);
      if (overlay) onOverlaySelected?.(overlay);
    } else {
      removeRecorded(chart, action);
      onOverlayRemoved?.(action.overlayId);
    }
    updateFlags();
  }, [updateFlags]);

  /** Forgets every recorded action, e.g. when the chart shows other drawings. */
  const clearHistory = useCallback(() => {
    undoStack.current = [];
    redoStack.current = [];
    updateFlags();
  }, [updateFlags]);

  return { undo, redo, recordAdd, recordRemove, recordMove, clearHistory, canUndo, canRedo };
}
