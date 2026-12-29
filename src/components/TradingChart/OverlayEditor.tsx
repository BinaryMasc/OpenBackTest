import { useRef, useState, type RefObject } from 'react';
import { X } from 'lucide-react';
import type { Chart, Overlay } from 'klinecharts';
import { useClickOutside } from '../../hooks/useClickOutside';
import {
  getDefaultAppearance,
  readAppearance,
  toOverlayAppearance,
  type DrawingAppearance,
} from '../../lib/chart/drawingAppearance';
import { getDrawingTool } from '../../lib/chart/drawingTools';
import { useChartStyleStore } from '../../store/useChartStyleStore';
import { DrawingAppearanceFields } from './DrawingAppearanceFields';

interface OverlayEditorProps {
  /** The drawing to edit. Mount the editor with its id as `key`. */
  overlay: Overlay;
  onRemove: () => void;
  onClose: () => void;
  /** Called after the editor changes the drawing on the chart. */
  onChange?: () => void;
  chartRef: RefObject<Chart | null>;
}

/**
 * Properties popup for drawing objects (rectangles, lines, etc.). The chosen
 * appearance also becomes the starting point of the tool's next drawings.
 * Closes when clicking outside.
 */
export function OverlayEditor({ overlay, onRemove, onClose, onChange, chartRef }: OverlayEditorProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [appearance, setAppearance] = useState(() => readAppearance(overlay));
  const [textValue, setTextValue] = useState(() => typeof overlay.extendData === 'string' ? overlay.extendData : 'Text');
  const setDrawingAppearance = useChartStyleStore(state => state.setDrawingAppearance);
  useClickOutside(panelRef, onClose);

  const updateAppearance = (next: DrawingAppearance) => {
    setAppearance(next);
    setDrawingAppearance(overlay.name, next);
    chartRef.current?.overrideOverlay({
      id: overlay.id,
      ...toOverlayAppearance(overlay.name, next, overlay.extendData),
    });
    onChange?.();
  };

  const updateText = (value: string) => {
    setTextValue(value);
    chartRef.current?.overrideOverlay({ id: overlay.id, extendData: value });
    onChange?.();
  };

  return (
    <div
      ref={panelRef}
      className="absolute top-4 right-4 bg-dark-800 border border-dark-700 rounded-lg p-4 shadow-2xl z-50 w-64 max-h-[calc(100%-2rem)] overflow-y-auto"
    >
      <div className="flex justify-between items-center mb-4">
        <h3 className="text-sm font-semibold text-slate-200">{getDrawingTool(overlay.name).label}</h3>
        <button type="button" aria-label="Close" onClick={onClose} className="text-slate-400 hover:text-slate-200 transition-colors">
          <X size={16} />
        </button>
      </div>

      <div className="flex flex-col gap-3">
        {overlay.name === 'text' && (
          <label className="flex flex-col gap-1 text-xs text-slate-400">
            Text content
            <input
              type="text"
              value={textValue}
              onChange={event => updateText(event.target.value)}
              className="w-full px-2 py-1 bg-dark-700 border border-dark-700 rounded text-sm text-slate-200 focus:outline-none focus:border-primary-500"
            />
          </label>
        )}

        <DrawingAppearanceFields toolName={overlay.name} appearance={appearance} onChange={updateAppearance} />

        <button
          type="button"
          onClick={() => updateAppearance(getDefaultAppearance(overlay.name))}
          className="mt-2 w-full py-1.5 border border-dark-700 text-slate-300 rounded text-sm hover:bg-dark-700 transition-colors"
        >
          Reset style
        </button>
        <button
          type="button"
          onClick={onRemove}
          className="w-full py-1.5 bg-danger/20 text-danger border border-danger/30 rounded text-sm hover:bg-danger/30 transition-colors"
        >
          Remove Drawing
        </button>
      </div>
    </div>
  );
}
