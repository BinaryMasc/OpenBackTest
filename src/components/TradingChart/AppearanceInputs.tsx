import { useId } from 'react';
import { ColorInput } from './ColorInput';

const CONTROL_CLASS = 'w-full rounded border border-dark-700 bg-dark-700';

interface FieldProps<T> {
  label: string;
  value: T;
  onChange: (value: T) => void;
}

export function ColorField({ label, value, onChange }: FieldProps<string>) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1 text-xs text-slate-400">
      <label htmlFor={id}>{label}</label>
      <ColorInput id={id} label={label} value={value} onChange={onChange} />
    </div>
  );
}

interface RangeFieldProps extends FieldProps<number> {
  min: number;
  max: number;
  step: number;
  /** Text shown for the value, such as "50%". */
  display: string;
}

export function RangeField({ label, value, onChange, min, max, step, display }: RangeFieldProps) {
  return (
    <label className="flex flex-col gap-1 text-xs text-slate-400">
      {label} ({display})
      <input type="range" min={min} max={max} step={step} value={value}
        onChange={event => onChange(Number(event.target.value))} className="w-full accent-primary-500" />
    </label>
  );
}

export function OpacityField({ value, onChange, min = 0.1, step = 0.1 }: Omit<FieldProps<number>, 'label'> & { min?: number; step?: number }) {
  return (
    <RangeField label="Opacity" min={min} max={1} step={step} value={value} onChange={onChange}
      display={`${Math.round(value * 100)}%`} />
  );
}

interface SelectFieldProps<T extends string> extends FieldProps<T> {
  options: readonly { label: string; value: T }[];
}

export function SelectField<T extends string>({ label, value, onChange, options }: SelectFieldProps<T>) {
  return (
    <label className="flex flex-col gap-1 text-xs text-slate-400">
      {label}
      <select value={value} onChange={event => onChange(event.target.value as T)}
        className={`${CONTROL_CLASS} px-2 py-1 text-sm text-slate-200`}>
        {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>
  );
}
