import type { DeepPartial, LineType, Overlay, OverlayStyle } from 'klinecharts';
import { getDrawingTool } from './drawingTools';
import { CHART_FONT_FAMILY } from './fonts';
import { hexToRgba, parseColor } from './utils';

export type DrawingLineStyle = 'solid' | 'dashed' | 'dotted';

/** User-facing style of a drawing. Colors are six-digit hex values. */
export interface DrawingStyle {
  lineColor: string;
  lineOpacity: number;
  lineSize: number;
  lineStyle: DrawingLineStyle;
  fillColor: string;
  fillOpacity: number;
  textColor: string;
  fontFamily: string;
  fontSize: number;
  bold: boolean;
}

export interface DrawingAppearance {
  style: DrawingStyle;
  /** Chosen colors of the tool's palette, by palette key. */
  palette: Record<string, string>;
}

const DEFAULT_STYLE: DrawingStyle = {
  lineColor: '#2196f3',
  lineOpacity: 1,
  lineSize: 1,
  lineStyle: 'solid',
  fillColor: '#2196f3',
  fillOpacity: 0.2,
  textColor: '#f8fafc',
  fontFamily: CHART_FONT_FAMILY,
  fontSize: 12,
  bold: false,
};

const DASH_PATTERNS: Record<DrawingLineStyle, [number, number]> = {
  solid: [2, 2],
  dashed: [6, 4],
  dotted: [2, 3],
};

/** The appearance a tool starts with, before the user changes it. */
export function getDefaultAppearance(toolName: string): DrawingAppearance {
  const tool = getDrawingTool(toolName);
  return {
    style: { ...DEFAULT_STYLE, ...tool.style },
    palette: Object.fromEntries((tool.palette ?? []).flatMap(color => color.default ? [[color.key, color.default]] : [])),
  };
}

/** Completes a saved appearance, which may predate some settings. */
export function resolveAppearance(toolName: string, saved?: Partial<DrawingAppearance>): DrawingAppearance {
  const defaults = getDefaultAppearance(toolName);
  return {
    style: { ...defaults.style, ...saved?.style },
    palette: { ...defaults.palette, ...saved?.palette },
  };
}

export function toOverlayStyles(style: DrawingStyle): DeepPartial<OverlayStyle> {
  const lineColor = hexToRgba(style.lineColor, style.lineOpacity);
  const fillColor = hexToRgba(style.fillColor, style.fillOpacity);
  const lineType = (style.lineStyle === 'solid' ? 'solid' : 'dashed') as LineType;
  const dashedValue = DASH_PATTERNS[style.lineStyle];
  const area = {
    color: fillColor,
    borderColor: lineColor,
    borderSize: style.lineSize,
    borderStyle: lineType,
    borderDashedValue: dashedValue,
  };
  return {
    line: { color: lineColor, size: style.lineSize, style: lineType, dashedValue },
    polygon: area,
    circle: area,
    text: {
      color: style.textColor,
      backgroundColor: fillColor,
      family: style.fontFamily,
      size: style.fontSize,
      weight: style.bold ? 'bold' : 'normal',
    },
  };
}

function readLineStyle(line: DeepPartial<OverlayStyle>['line']): DrawingLineStyle | undefined {
  if (!line?.style) return undefined;
  if (line.style === 'solid') return 'solid';
  return line.dashedValue?.[0] === DASH_PATTERNS.dotted[0] ? 'dotted' : 'dashed';
}

function toRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

/** Reads the appearance back from a drawing, including ones saved by older versions. */
export function readAppearance({ name, styles, extendData }: Pick<Overlay, 'name' | 'styles' | 'extendData'>): DrawingAppearance {
  const defaults = getDefaultAppearance(name);
  const { line, polygon, text } = styles ?? {};
  const lineColor = parseColor(line?.color);
  const fill = parseColor(name === 'text' ? text?.backgroundColor : polygon?.color);
  const data = toRecord(extendData);
  const palette = { ...defaults.palette };
  for (const { key } of getDrawingTool(name).palette ?? []) {
    const color = data[key];
    if (typeof color === 'string') palette[key] = color;
  }
  return {
    style: {
      lineColor: lineColor?.color ?? defaults.style.lineColor,
      lineOpacity: lineColor?.opacity ?? defaults.style.lineOpacity,
      lineSize: line?.size ?? defaults.style.lineSize,
      lineStyle: readLineStyle(line) ?? defaults.style.lineStyle,
      fillColor: fill?.color ?? defaults.style.fillColor,
      fillOpacity: fill?.opacity ?? defaults.style.fillOpacity,
      textColor: parseColor(text?.color)?.color ?? defaults.style.textColor,
      fontFamily: text?.family ?? defaults.style.fontFamily,
      fontSize: text?.size ?? defaults.style.fontSize,
      bold: text?.weight === undefined ? defaults.style.bold : text.weight === 'bold',
    },
    palette,
  };
}

/** The overlay fields that show an appearance. Other extendData, such as selection, is kept. */
export function toOverlayAppearance(
  toolName: string,
  { style, palette }: DrawingAppearance,
  extendData?: unknown,
): Pick<Overlay, 'styles'> & { extendData?: unknown } {
  const styles = toOverlayStyles(style);
  const colors = getDrawingTool(toolName).palette;
  if (!colors) return { styles };
  const paletteKeys = new Set(colors.map(color => color.key));
  const rest = Object.entries(toRecord(extendData)).filter(([key]) => !paletteKeys.has(key));
  return { styles, extendData: { ...Object.fromEntries(rest), ...palette } };
}
