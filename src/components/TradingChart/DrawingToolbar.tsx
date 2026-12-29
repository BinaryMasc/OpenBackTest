import { Redo2, Trash2, Undo2 } from 'lucide-react';
import { DRAWING_TOOL_GROUPS } from '../../lib/chart/drawingTools';
import type { IndicatorContext } from '../../lib/chart/indicatorDefinition';
import { DrawingToolGroupButton } from './DrawingToolGroupButton';
import { IndicatorMenu } from './IndicatorMenu';
import { toolbarButtonClass } from './toolbarStyles';

interface DrawingToolbarProps {
  indicatorContext?: IndicatorContext;
  activeTool: string | null;
  onToolClick: (tool: string) => void;
  onClear: () => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onAddIndicator: (name: string) => void;
}

export function DrawingToolbar({
  activeTool,
  onToolClick,
  onClear,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  onAddIndicator,
  indicatorContext,
}: DrawingToolbarProps) {
  return (
    <div className="flex flex-col items-center gap-2 p-2 border-r border-dark-700 bg-dark-800 shrink-0 relative z-50">
      <IndicatorMenu onAdd={onAddIndicator} context={indicatorContext} />

      <div className="w-full h-px bg-dark-700 my-1" />

      <button type="button" onClick={onUndo} disabled={!canUndo} title="Undo" className={`p-2 ${toolbarButtonClass()}`}>
        <Undo2 size={24} />
      </button>
      <button type="button" onClick={onRedo} disabled={!canRedo} title="Redo" className={`p-2 ${toolbarButtonClass()}`}>
        <Redo2 size={24} />
      </button>

      <div className="w-full h-px bg-dark-700 my-1" />

      {DRAWING_TOOL_GROUPS.map(group => (
        <DrawingToolGroupButton key={group.id} group={group} activeTool={activeTool} onToolClick={onToolClick} />
      ))}

      <div className="mt-auto">
        <button
          type="button"
          onClick={onClear}
          className="p-2 rounded transition-colors hover:bg-danger/20 hover:text-danger hover:border-danger/30 border border-transparent text-slate-400"
          title="Clear Tools"
        >
          <Trash2 size={24} />
        </button>
      </div>
    </div>
  );
}
