import type { CustomIndicatorDefinition } from '../../lib/chart/indicatorDefinition';
import type { IndicatorChanges, IndicatorInstance } from '../../types/indicatorTypes';
import { ColorField, OpacityField } from './AppearanceInputs';

interface AppearanceProps {
  instance: IndicatorInstance;
  definition?: CustomIndicatorDefinition;
  onChange: (changes: IndicatorChanges) => void;
}

export function IndicatorAppearanceFields({ instance, definition, onChange }: AppearanceProps) {
  return (
    <>
      <ColorField label={definition?.colorLabel ?? 'Color'} value={instance.color}
        onChange={color => onChange({ color })} />
      {definition?.settings?.map(field => {
        const value = instance.settings?.[field.key] ?? field.default;
        const setValue = (value: string | boolean) => onChange({ settings: { [field.key]: value } });
        if (field.type === 'color') {
          return <ColorField key={field.key} label={field.label} value={String(value)} onChange={setValue} />;
        }
        return (
          <label key={field.key} className="flex items-center gap-2 text-xs text-slate-400">
            <input type="checkbox" checked={value === true} onChange={e => setValue(e.target.checked)} />
            {field.label}
          </label>
        );
      })}
      <OpacityField value={instance.opacity} onChange={opacity => onChange({ opacity })} />
    </>
  );
}
