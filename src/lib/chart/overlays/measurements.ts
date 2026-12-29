import type { Overlay, OverlayCreateFiguresCallbackParams, OverlayFigure, OverlayTemplate } from 'klinecharts';
import { hexToRgba, parseColor } from '../utils';
import { isFiniteNumber } from './shared';

const DEFAULT_ACCENT = '#2196F3';

export const DEFAULT_REWARD_COLOR = '#22c55e';
export const DEFAULT_RISK_COLOR = '#ef4444';

export const FIBONACCI_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1] as const;

/** extendData key that holds the color of one Fibonacci level. */
export function fibonacciLevelKey(level: number): string {
  return `level_${level}`;
}

export function formatFibonacciLevel(level: number): string {
  return `${(level * 100).toFixed(1)}%`;
}

/** Line color of a drawing, split so parts of it can use another opacity. */
function getAccent(overlay: Overlay) {
  return parseColor(overlay.styles?.line?.color) ?? { color: DEFAULT_ACCENT, opacity: 1 };
}

function formatTradePrice(value: number, precision: number): string {
  return value.toFixed(Math.max(0, precision));
}

/** Retracement levels. A level without its own color uses the line color. */
export const fibonacciLine: OverlayTemplate = {
  name: 'fibonacciLine',
  totalStep: 3,
  needDefaultPointFigure: true,
  createPointFigures: ({ coordinates, overlay }: OverlayCreateFiguresCallbackParams): OverlayFigure[] => {
    if (coordinates.length < 2) return [];
    const [start, end] = coordinates;
    const accent = getAccent(overlay);
    const levelColors = (overlay.extendData ?? {}) as Record<string, string | undefined>;
    const left = Math.min(start.x, end.x);
    const right = Math.max(start.x, end.x);

    const guide: OverlayFigure = {
      type: 'line',
      attrs: { coordinates: [start, end] },
      styles: { style: 'dashed', color: hexToRgba(accent.color, 0.3) },
    };
    return [guide, ...FIBONACCI_LEVELS.flatMap((level): OverlayFigure[] => {
      const y = start.y + (end.y - start.y) * level;
      return [
        {
          type: 'line',
          attrs: { coordinates: [{ x: left, y }, { x: right, y }] },
          styles: { color: hexToRgba(levelColors[fibonacciLevelKey(level)] ?? accent.color, accent.opacity) },
        },
        {
          type: 'text',
          attrs: { x: left + 5, y: y - 2, text: formatFibonacciLevel(level), align: 'left', baseline: 'bottom' },
          styles: { backgroundColor: 'transparent', paddingLeft: 0, paddingBottom: 0 },
        },
      ];
    })];
  },
};

/** Price change and bar count between two points. */
export const measurement: OverlayTemplate = {
  name: 'measurement',
  totalStep: 3,
  needDefaultPointFigure: true,
  needDefaultXAxisFigure: true,
  needDefaultYAxisFigure: true,
  createPointFigures: ({ coordinates, overlay, precision }: OverlayCreateFiguresCallbackParams): OverlayFigure[] => {
    if (coordinates.length < 2) return [];
    const [p1, p2] = coordinates;
    const [start, end] = overlay.points;

    const startValue = start.value ?? 0;
    const priceDiff = (end.value ?? 0) - startValue;
    const pricePercent = (priceDiff / startValue) * 100;
    const bars = Math.abs((end.dataIndex ?? 0) - (start.dataIndex ?? 0));
    const sign = priceDiff >= 0 ? '+' : '';

    const labelX = (p1.x + p2.x) / 2;
    const labelY = (p1.y + p2.y) / 2;
    const labelStyles = {
      backgroundColor: getAccent(overlay).color,
      paddingLeft: 6,
      paddingRight: 6,
      paddingTop: 2,
      paddingBottom: 2,
      borderRadius: 4,
    };

    return [
      {
        type: 'polygon',
        attrs: { coordinates: [p1, { x: p2.x, y: p1.y }, p2, { x: p1.x, y: p2.y }] },
        styles: { style: 'stroke_fill' },
      },
      {
        type: 'line',
        attrs: { coordinates: [p1, p2] },
        styles: { style: 'dashed', dashedValue: [4, 4] },
      },
      {
        type: 'text',
        attrs: {
          x: labelX,
          y: labelY - 8,
          text: `${sign}${priceDiff.toFixed(precision.price)} (${sign}${pricePercent.toFixed(2)}%)`,
          align: 'center',
          baseline: 'bottom',
        },
        styles: labelStyles,
      },
      {
        type: 'text',
        attrs: { x: labelX, y: labelY + 8, text: `${bars} bars`, align: 'center', baseline: 'top' },
        styles: labelStyles,
      },
    ];
  },
};

export const trade: OverlayTemplate = {
  name: 'trade',
  // Click entry, target, then stop. Colors are stored on the overlay so the
  // drawing can be customized; labels are shown only while selected.
  // KlineCharts completes an overlay at totalStep - 1 points.
  totalStep: 4,
  needDefaultPointFigure: true,
  needDefaultXAxisFigure: false,
  needDefaultYAxisFigure: false,
  createPointFigures: ({ coordinates, overlay, precision }: OverlayCreateFiguresCallbackParams): OverlayFigure[] => {
    if (coordinates.length < 2) return [];

    const [entry, target, stop] = coordinates;
    const startX = Math.min(entry.x, target.x, stop?.x ?? target.x);
    const endX = Math.max(entry.x, target.x, stop?.x ?? target.x, startX + 8);
    const data = overlay.extendData as { rewardColor?: string; riskColor?: string; selected?: boolean } | undefined;
    const rewardColor = data?.rewardColor ?? DEFAULT_REWARD_COLOR;
    const riskColor = data?.riskColor ?? DEFAULT_RISK_COLOR;
    const entryValue = overlay.points[0]?.value;
    const targetValue = overlay.points[1]?.value;
    const stopValue = overlay.points[2]?.value;
    const hasEntryAndTarget = isFiniteNumber(entryValue) && isFiniteNumber(targetValue);
    const hasStop = isFiniteNumber(stopValue);

    const figures: OverlayFigure[] = [
      {
        type: 'polygon',
        attrs: {
          coordinates: [
            { x: startX, y: entry.y },
            { x: endX, y: entry.y },
            { x: endX, y: target.y },
            { x: startX, y: target.y },
          ],
        },
        styles: {
          style: 'fill',
          color: hexToRgba(rewardColor, 0.24),
          borderSize: 0,
        },
      },
    ];

    if (stop) {
      figures.splice(1, 0, {
        type: 'polygon',
        attrs: {
          coordinates: [
            { x: startX, y: entry.y },
            { x: endX, y: entry.y },
            { x: endX, y: stop.y },
            { x: startX, y: stop.y },
          ],
        },
        styles: {
          style: 'fill',
          color: hexToRgba(riskColor, 0.24),
          borderSize: 0,
        },
      });
    }

    if (data?.selected) {
      const pricePrecision = precision?.price ?? 2;
      const reward = hasEntryAndTarget ? Math.abs(targetValue - entryValue) : 0;
      const risk = hasEntryAndTarget && hasStop ? Math.abs(stopValue - entryValue) : 0;
      const direction = hasEntryAndTarget && targetValue > entryValue ? 'LONG' : 'SHORT';
      const entryText = hasEntryAndTarget
        ? `${direction} · Entry ${formatTradePrice(entryValue, pricePrecision)}${risk > 0 ? ` · R:R ${(reward / risk).toFixed(2)}` : ''}`
        : 'Entry';
      figures.push({
        type: 'text',
        attrs: { x: startX + 6, y: entry.y - 6, text: entryText, align: 'left', baseline: 'bottom' },
        styles: { color: '#ffffff', size: 11 },
      });
      figures.push({
        type: 'text',
        attrs: { x: (startX + endX) / 2, y: (entry.y + target.y) / 2, text: `Target +${formatTradePrice(reward, pricePrecision)}`, align: 'center', baseline: 'middle' },
        styles: { color: '#ffffff', size: 11 },
      });
      if (stop) {
        figures.push({
          type: 'text',
          attrs: { x: (startX + endX) / 2, y: (entry.y + stop.y) / 2, text: `Stop -${formatTradePrice(risk, pricePrecision)}`, align: 'center', baseline: 'middle' },
          styles: { color: '#ffffff', size: 11 },
        });
      }
    }

    return figures;
  },
};
