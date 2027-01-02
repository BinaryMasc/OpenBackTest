import { useState } from 'react';
import { parseColor } from '../../lib/chart/utils';

interface ColorInputProps {
  /** Names the control for assistive technology. */
  label: string;
  /** Six-digit hex color. */
  value: string;
  onChange: (color: string) => void;
  /** Links a visible label to the color picker. */
  id?: string;
}

const FULL_HEX = /^#?[\da-f]{6}$/i;
const SHORT_HEX = /^#?[\da-f]{3}$/i;

/** Reads a typed or pasted color, with or without "#". */
function readColor(text: string): string | undefined {
  const color = FULL_HEX.test(text) || SHORT_HEX.test(text) ? `#${text.replace('#', '')}` : text;
  return parseColor(color)?.color.toLowerCase();
}

/**
 * Color picker with an editable hex code. A complete code applies while typing.
 * Shorter forms such as "#abc" apply on Enter or when leaving the field, because
 * they may be the start of a longer one. Anything else restores the last color.
 */
export function ColorInput({ label, value, onChange, id }: ColorInputProps) {
  const [draft, setDraft] = useState<string | null>(null);

  const edit = (text: string) => {
    setDraft(text);
    const color = FULL_HEX.test(text.trim()) ? readColor(text.trim()) : undefined;
    if (color) onChange(color);
  };

  const finish = () => {
    const color = draft === null ? undefined : readColor(draft.trim());
    if (color && color !== value.toLowerCase()) onChange(color);
    setDraft(null);
  };

  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <input id={id} type="color" aria-label={id ? undefined : label} value={value}
        onChange={event => { setDraft(null); onChange(event.target.value); }}
        className="h-7 w-8 shrink-0 cursor-pointer rounded border border-dark-600 bg-dark-700" />
      <input type="text" aria-label={`${label} hex`} value={draft ?? value} spellCheck={false} autoComplete="off"
        onChange={event => edit(event.target.value)}
        onFocus={event => event.target.select()}
        onBlur={finish}
        onKeyDown={event => { if (event.key === 'Enter') finish(); }}
        className="w-[4.75rem] min-w-0 rounded border border-dark-600 bg-dark-700 px-1.5 py-1 font-mono text-xs uppercase text-slate-200 focus:border-primary-500 focus:outline-none" />
    </span>
  );
}
