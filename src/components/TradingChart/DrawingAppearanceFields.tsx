import type { ReactNode } from 'react';
import type { DrawingAppearance, DrawingLineStyle, DrawingStyle } from '../../lib/chart/drawingAppearance';
import { getDrawingTool } from '../../lib/chart/drawingTools';
import { DRAWING_FONTS } from '../../lib/chart/fonts';
import { ColorField, OpacityField, RangeField, SelectField } from './AppearanceInputs';

const LINE_STYLES: readonly { label: string; value: DrawingLineStyle }[] = [
  { label: 'Solid', value: 'solid' },
  { label: 'Dashed', value: 'dashed' },
  { label: 'Dotted', value: 'dotted' },
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-2 border-t border-dark-700 pt-2">
      <legend className="pr-2 text-xs font-semibold text-slate-300">{title}</legend>
      {children}
    </fieldset>
  );
}

interface DrawingAppearanceFieldsProps {
  toolName: string;
  appearance: DrawingAppearance;
  onChange: (appearance: DrawingAppearance) => void;
}

/** Style settings of a drawing tool, limited to the ones the tool declares. */
export function DrawingAppearanceFields({ toolName, appearance, onChange }: DrawingAppearanceFieldsProps) {
  const { sections, palette = [] } = getDrawingTool(toolName);
  const { style } = appearance;
  const setStyle = (changes: Partial<DrawingStyle>) => onChange({ ...appearance, style: { ...style, ...changes } });
  const setPaletteColor = (key: string, color: string) =>
    onChange({ ...appearance, palette: { ...appearance.palette, [key]: color } });

  return (
    <>
      {sections.includes('line') && (
        <Section title="Line">
          <ColorField label="Line color" value={style.lineColor} onChange={lineColor => setStyle({ lineColor })} />
          <OpacityField value={style.lineOpacity} onChange={lineOpacity => setStyle({ lineOpacity })} />
          <RangeField label="Width" min={1} max={8} step={1} value={style.lineSize} display={`${style.lineSize}px`}
            onChange={lineSize => setStyle({ lineSize })} />
          <SelectField label="Line style" value={style.lineStyle} options={LINE_STYLES}
            onChange={lineStyle => setStyle({ lineStyle })} />
        </Section>
      )}

      {sections.includes('text') && (
        <Section title="Text">
          <ColorField label="Text color" value={style.textColor} onChange={textColor => setStyle({ textColor })} />
          <SelectField label="Font" value={style.fontFamily} options={DRAWING_FONTS}
            onChange={fontFamily => setStyle({ fontFamily })} />
          <RangeField label="Font size" min={8} max={48} step={1} value={style.fontSize} display={`${style.fontSize}px`}
            onChange={fontSize => setStyle({ fontSize })} />
          <label className="flex items-center gap-2 text-xs text-slate-400">
            <input type="checkbox" checked={style.bold} onChange={event => setStyle({ bold: event.target.checked })} />
            Bold
          </label>
        </Section>
      )}

      {sections.includes('fill') && (
        <Section title="Background">
          <ColorField label="Background color" value={style.fillColor} onChange={fillColor => setStyle({ fillColor })} />
          <OpacityField min={0} step={0.05} value={style.fillOpacity} onChange={fillOpacity => setStyle({ fillOpacity })} />
        </Section>
      )}

      {palette.length > 0 && (
        <Section title="Colors">
          <div className="grid grid-cols-2 gap-2">
            {palette.map(({ key, label }) => (
              <ColorField key={key} label={label} value={appearance.palette[key] ?? style.lineColor}
                onChange={color => setPaletteColor(key, color)} />
            ))}
          </div>
        </Section>
      )}
    </>
  );
}
