export const OVERLAY_LABEL_BACKGROUND = '#0f172a';
export const OVERLAY_LABEL_TEXT = '#f8fafc';

/** Label that stays legible on top of candles and bright level colors. */
export function highContrastLabelStyles(accentColor: string, size: number, padding = 4) {
  return {
    style: 'stroke_fill',
    color: OVERLAY_LABEL_TEXT,
    size,
    weight: '600',
    backgroundColor: OVERLAY_LABEL_BACKGROUND,
    borderColor: accentColor,
    borderSize: 1,
    paddingLeft: padding + 1,
    paddingRight: padding + 1,
    paddingTop: padding,
    paddingBottom: padding,
    borderRadius: 4,
  };
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}
