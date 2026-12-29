/** Font of the chart axes, labels and new drawings. */
export const CHART_FONT_FAMILY = '"Fira Sans", sans-serif';

/** Fonts offered for the text of a drawing. Values are saved with the drawing. */
export const DRAWING_FONTS = [
  { label: 'Sans serif', value: CHART_FONT_FAMILY },
  { label: 'System', value: 'system-ui, sans-serif' },
  { label: 'Serif', value: 'Georgia, "Times New Roman", serif' },
  { label: 'Monospace', value: '"JetBrains Mono", "Fira Code", Consolas, monospace' },
] as const;
