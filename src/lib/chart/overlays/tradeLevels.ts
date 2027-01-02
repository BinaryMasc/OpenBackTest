import type { OverlayCreateFiguresCallbackParams, OverlayFigure, OverlayTemplate } from 'klinecharts';
import { CHART_FONT_FAMILY } from '../fonts';
import { hexToRgba } from '../utils';
import { highContrastLabelStyles } from './shared';

/** Lines and markers the app draws for positions, orders and fills. */
export const positionLine: OverlayTemplate = {
  name: 'positionLine',
  totalStep: 2,
  needDefaultPointFigure: false,
  needDefaultXAxisFigure: false,
  needDefaultYAxisFigure: true,
  createPointFigures: ({ coordinates, bounding, overlay }: OverlayCreateFiguresCallbackParams): OverlayFigure[] => {
    if (coordinates.length === 0) return [];
    const y = coordinates[0].y;
    const data = overlay.extendData as Record<string, string> | undefined;
    const color = data?.color || '#2196F3';
    const text = data?.text || '';

    return [
      {
        type: 'line',
        attrs: {
          coordinates: [
            { x: 0, y },
            { x: bounding.width, y },
          ],
        },
        styles: { style: 'dashed', color: hexToRgba(color, 0.85), dashedValue: [8, 5], size: 2 },
      },
      {
        type: 'text',
        attrs: { x: 10, y, text, align: 'left', baseline: 'middle' },
        // The opaque backing keeps the label legible over candles and hides the line behind it.
        styles: {
          ...highContrastLabelStyles(hexToRgba(color, 0.85), 11, 4),
          family: CHART_FONT_FAMILY,
          weight: '500',
          paddingLeft: 8,
          paddingRight: 8,
          borderRadius: 9,
        },
      },
    ];
  },
};

export const brokerLine: OverlayTemplate = {
  name: 'brokerLine',
  totalStep: 2,
  needDefaultPointFigure: true,
  needDefaultXAxisFigure: false,
  needDefaultYAxisFigure: true,
  createPointFigures: ({ coordinates, bounding, overlay }: OverlayCreateFiguresCallbackParams): OverlayFigure[] => {
    if (coordinates.length === 0) return [];
    const y = coordinates[0].y;
    const data = overlay.extendData as { text?: string; color?: string; dashed?: boolean } | undefined;
    const color = data?.color || '#60a5fa';
    const text = data?.text || '';

    return [
      {
        type: 'line',
        attrs: { coordinates: [{ x: 0, y }, { x: bounding.width, y }] },
        styles: {
          style: data?.dashed === false ? 'solid' : 'dashed',
          color,
          dashedValue: [5, 4],
          size: 2,
        },
      },
      {
        type: 'text',
        attrs: { x: 10, y: y - 10, text, align: 'left', baseline: 'bottom' },
        styles: highContrastLabelStyles(color, 11, 4),
      },
    ];
  },
};

export const tpLine: OverlayTemplate = {
  name: 'tpLine',
  totalStep: 2,
  needDefaultPointFigure: true,
  needDefaultXAxisFigure: false,
  needDefaultYAxisFigure: true,
  createPointFigures: ({ coordinates, bounding, overlay }: OverlayCreateFiguresCallbackParams): OverlayFigure[] => {
    if (coordinates.length === 0) return [];
    const y = coordinates[0].y;
    const color = '#4caf50';
    const text = overlay.extendData as string || 'TP';
    return [
      {
        type: 'line',
        attrs: { coordinates: [{ x: 0, y }, { x: bounding.width, y }] },
        styles: { style: 'dashed', color, size: 1, dashedValue: [4, 4] },
      },
      {
        type: 'text',
        attrs: { x: 10, y: y - 10, text, align: 'left', baseline: 'bottom' },
        styles: highContrastLabelStyles(color, 13, 3),
      },
    ];
  },
};

export const slLine: OverlayTemplate = {
  name: 'slLine',
  totalStep: 2,
  needDefaultPointFigure: true,
  needDefaultXAxisFigure: false,
  needDefaultYAxisFigure: true,
  createPointFigures: ({ coordinates, bounding, overlay }: OverlayCreateFiguresCallbackParams): OverlayFigure[] => {
    if (coordinates.length === 0) return [];
    const y = coordinates[0].y;
    const color = '#f44336';
    const text = overlay.extendData as string || 'SL';
    return [
      {
        type: 'line',
        attrs: { coordinates: [{ x: 0, y }, { x: bounding.width, y }] },
        styles: { style: 'dashed', color, size: 1, dashedValue: [4, 4] },
      },
      {
        type: 'text',
        attrs: { x: 10, y: y - 10, text, align: 'left', baseline: 'bottom' },
        styles: highContrastLabelStyles(color, 11, 3),
      },
    ];
  },
};

export const tradeArrow: OverlayTemplate = {
  name: 'tradeArrow',
  totalStep: 1,
  createPointFigures: ({ coordinates, overlay }: OverlayCreateFiguresCallbackParams): OverlayFigure[] => {
    if (coordinates.length === 0) return [];
    const { x, y } = coordinates[0];
    const data = overlay.extendData as { type?: 'buy' | 'sell'; color?: string } | 'buy' | 'sell';
    const type = typeof data === 'string' ? data : data?.type;
    const color = typeof data === 'string' ? '#ffffff' : data?.color ?? '#ffffff';

    const figures: OverlayFigure[] = [];

    if (type === 'buy') {
      // Arrow pointing up
      figures.push({
        type: 'polygon',
        attrs: {
          coordinates: [
            { x, y },
            { x: x - 6, y: y + 12 },
            { x: x + 6, y: y + 12 }
          ]
        },
        styles: { style: 'fill', color }
      });
    } else {
      // Arrow pointing down
      figures.push({
        type: 'polygon',
        attrs: {
          coordinates: [
            { x, y },
            { x: x - 6, y: y - 12 },
            { x: x + 6, y: y - 12 }
          ]
        },
        styles: { style: 'fill', color }
      });
    }

    return figures;
  }
};
