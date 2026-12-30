import { useState, type InputHTMLAttributes } from 'react';

interface NumberFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'min' | 'onChange' | 'onBlur'> {
  value: number;
  min: number;
  onChange: (value: number) => void;
}

/**
 * Number input that keeps what is being typed, such as "0.0" on the way to
 * "0.01". Only valid numbers reach `onChange`. Leaving the field raises a
 * number below `min` to it, and restores the last value if nothing was typed.
 */
export function NumberField({ value, min, onChange, ...props }: NumberFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);

  const edit = (text: string) => {
    setDraft(text);
    const next = parseFloat(text);
    if (Number.isFinite(next) && next >= min) onChange(next);
  };

  const finish = () => {
    if (draft !== null && parseFloat(draft) < min) onChange(min);
    setDraft(null);
  };

  // `min` stays off the element: the arrow keys would count steps from it (1, 1.01...).
  return (
    <input {...props} type="number" value={draft ?? value}
      onChange={event => edit(event.target.value)} onBlur={finish} />
  );
}
