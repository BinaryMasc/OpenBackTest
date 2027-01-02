import { Plus, X } from 'lucide-react';
import { INDICATOR_DEFAULT_COLORS } from '../../lib/chart/constants';
import type { IndicatorAverage } from '../../types/indicatorTypes';
import { ColorField } from './AppearanceInputs';

const MAX_AVERAGES = 4;
const MAX_PERIOD = 1000;
const CONTROL = 'rounded border border-dark-600 bg-dark-700 px-1.5 py-1 text-xs text-slate-200';

/** Moving averages drawn over an indicator in its own pane. */
export function IndicatorAverageFields({ averages = [], indicatorColor, onChange }: {
  averages?: IndicatorAverage[];
  /** New averages avoid this color. */
  indicatorColor: string;
  onChange: (averages: IndicatorAverage[]) => void;
}) {
  const edit = (index: number, changes: Partial<IndicatorAverage>) =>
    onChange(averages.map((average, i) => i === index ? { ...average, ...changes } : average));

  return (
    <fieldset className="flex min-w-0 flex-col gap-1.5">
      <legend className="mb-1 text-xs text-slate-400">Moving averages</legend>
      {averages.map(({ type, period, color }, index) => (
        <div key={index} className="flex flex-col gap-1.5 border-b border-dark-700 pb-2">
          <div className="flex items-center gap-1.5">
            <select aria-label={`Average ${index + 1} type`} value={type} className={CONTROL}
              onChange={event => edit(index, { type: event.target.value as IndicatorAverage['type'] })}>
              <option value="MA">MA</option>
              <option value="EMA">EMA</option>
            </select>
            <input aria-label={`Average ${index + 1} period`} type="number" min={1} max={MAX_PERIOD} step={1} value={period}
              className={`${CONTROL} min-w-0 flex-1`}
              onChange={event => {
                const value = Number(event.target.value);
                if (Number.isInteger(value) && value >= 1 && value <= MAX_PERIOD) edit(index, { period: value });
              }} />
            <button type="button" aria-label={`Remove average ${index + 1}`} className="text-slate-500 hover:text-danger"
              onClick={() => onChange(averages.filter((_, i) => i !== index))}>
              <X size={12} />
            </button>
          </div>
          <ColorField label={`Average ${index + 1} color`} value={color} onChange={value => edit(index, { color: value })} />
        </div>
      ))}
      {averages.length < MAX_AVERAGES && (
        <button type="button" className="flex items-center gap-1 text-left text-xs text-slate-400 hover:text-slate-200"
          onClick={() => {
            const color = INDICATOR_DEFAULT_COLORS.find(item => item !== indicatorColor && averages.every(average => average.color !== item))!;
            onChange([...averages, { type: 'EMA', period: 20, color }]);
          }}>
          <Plus size={12} /> Add MA / EMA
        </button>
      )}
    </fieldset>
  );
}
