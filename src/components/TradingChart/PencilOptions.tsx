import { resolveAppearance, type DrawingStyle } from '../../lib/chart/drawingAppearance';
import { useChartStyleStore } from '../../store/useChartStyleStore';

/** Color and width of the next pencil strokes, shown while the pencil is active. */
export function PencilOptions() {
  const saved = useChartStyleStore(state => state.drawingAppearances.pencil);
  const setDrawingAppearance = useChartStyleStore(state => state.setDrawingAppearance);
  const appearance = resolveAppearance('pencil', saved);
  const { lineColor, lineSize } = appearance.style;
  const setStyle = (changes: Partial<DrawingStyle>) =>
    setDrawingAppearance('pencil', { ...appearance, style: { ...appearance.style, ...changes } });

  return (
    <div className="absolute left-1/2 top-10 z-40 flex -translate-x-1/2 items-center gap-3 whitespace-nowrap rounded-md border border-primary-500/40 bg-dark-800/95 px-3 py-1.5 text-xs text-slate-200 shadow-lg">
      <input type="color" aria-label="Pencil color" value={lineColor}
        onChange={event => setStyle({ lineColor: event.target.value })}
        className="h-6 w-8 cursor-pointer rounded border border-dark-700 bg-dark-700" />
      <label className="flex items-center gap-2">
        {lineSize}px
        <input type="range" aria-label="Pencil width" min={1} max={8} step={1} value={lineSize}
          onChange={event => setStyle({ lineSize: Number(event.target.value) })} className="w-20 accent-primary-500" />
      </label>
      <span className="text-slate-400">Esc to finish</span>
    </div>
  );
}
