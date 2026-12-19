import { useRef, useCallback, useState } from 'react';
import type { Chart, Overlay, OverlayCreate } from 'klinecharts';

interface HistoryAction {
  type: 'ADD' | 'REMOVE';
  overlayId: string;
  config: OverlayCreate;
}

const MAX_HISTORY = 50;

/** Everything needed to recreate an overlay, including its event handlers. */
function snapshotOverlay(overlay: Overlay): OverlayCreate {
  return {
    name: overlay.name,
    id: overlay.id,
    groupId: overlay.groupId,
    points: overlay.points,
    styles: overlay.styles,
    extendData: overlay.extendData,
    onPressedMoveEnd: overlay.onPressedMoveEnd,
    onSelected: overlay.onSelected,
    onDeselected: overlay.onDeselected,
    onDoubleClick: overlay.onDoubleClick,
  };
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

  const undo = useCallback((
    chart: Chart | null,
    onOverlayDeselected?: (id: string) => void,
    onOverlayRestored?: (overlay: Overlay) => void,
  ) => {
    const action = undoStack.current.pop();
    if (!action || !chart) return;
    redoStack.current.push(action);
    if (action.type === 'ADD') {
      chart.removeOverlay({ id: action.overlayId });
      onOverlayDeselected?.(action.overlayId);
    } else if (action.type === 'REMOVE') {
      chart.createOverlay(action.config);
      const overlay = chart.getOverlayById?.(action.overlayId);
      if (overlay) onOverlayRestored?.(overlay);
    }
    updateFlags();
  }, [updateFlags]);

  const redo = useCallback((
    chart: Chart | null,
    onOverlaySelected?: (overlay: Overlay) => void,
    onOverlayRemoved?: (id: string) => void,
  ) => {
    const action = redoStack.current.pop();
    if (!action || !chart) return;
    undoStack.current.push(action);
    if (action.type === 'ADD') {
      chart.createOverlay(action.config);
      const overlay = chart.getOverlayById(action.overlayId);
      if (overlay) onOverlaySelected?.(overlay);
    } else if (action.type === 'REMOVE') {
      chart.removeOverlay({ id: action.overlayId });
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

  return { undo, redo, recordAdd, recordRemove, clearHistory, canUndo, canRedo };
}
