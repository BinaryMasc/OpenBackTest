import type { Coordinate, OverlayCreateFiguresCallbackParams, OverlayFigure, OverlayTemplate } from 'klinecharts';

/**
 * Colors, widths and fonts are not set here: KlineCharts applies the overlay's
 * own `styles` to every figure (see `toOverlayStyles` in drawingAppearance.ts).
 */

export const rect: OverlayTemplate = {
  name: 'rect',
  needDefaultPointFigure: true,
  needDefaultXAxisFigure: true,
  needDefaultYAxisFigure: true,
  totalStep: 3,
  createPointFigures: ({ coordinates }: OverlayCreateFiguresCallbackParams): OverlayFigure[] => {
    if (coordinates.length < 2) return [];
    const [start, end] = coordinates;
    return [{
      type: 'polygon',
      attrs: { coordinates: [start, { x: end.x, y: start.y }, end, { x: start.x, y: end.y }] },
      styles: { style: 'stroke_fill' },
    }];
  },
};

export const circle: OverlayTemplate = {
  name: 'circle',
  totalStep: 3,
  needDefaultPointFigure: true,
  needDefaultXAxisFigure: true,
  needDefaultYAxisFigure: true,
  createPointFigures: ({ coordinates }: OverlayCreateFiguresCallbackParams): OverlayFigure[] => {
    if (coordinates.length < 2) return [];
    const [center, edge] = coordinates;
    return [{
      type: 'circle',
      attrs: { x: center.x, y: center.y, r: Math.hypot(edge.x - center.x, edge.y - center.y) },
      styles: { style: 'stroke_fill' },
    }];
  },
};

/** Moves the base line of a channel so that it passes through `through`. */
function offsetChannelLine(start: Coordinate, end: Coordinate, through: Coordinate): [Coordinate, Coordinate] {
  if (start.x === end.x) {
    return [{ x: through.x, y: start.y }, { x: through.x, y: end.y }];
  }
  const baseY = start.y + (end.y - start.y) * (through.x - start.x) / (end.x - start.x);
  const offset = through.y - baseY;
  return [{ x: start.x, y: start.y + offset }, { x: end.x, y: end.y + offset }];
}

/** Two clicks place the base line and a third one sets the channel width. */
export const parallelChannel: OverlayTemplate = {
  name: 'parallelChannel',
  totalStep: 4,
  needDefaultPointFigure: true,
  needDefaultXAxisFigure: true,
  needDefaultYAxisFigure: true,
  createPointFigures: ({ coordinates }: OverlayCreateFiguresCallbackParams): OverlayFigure[] => {
    if (coordinates.length < 2) return [];
    const [start, end, through] = coordinates;
    const base = [start, end];
    if (!through) return [{ type: 'line', attrs: { coordinates: base } }];
    const parallel = offsetChannelLine(start, end, through);
    return [
      {
        type: 'polygon',
        attrs: { coordinates: [start, end, parallel[1], parallel[0]] },
        styles: { style: 'fill' },
      },
      { type: 'line', attrs: [{ coordinates: base }, { coordinates: parallel }] },
    ];
  },
};

/** Freehand stroke. `useDrawingTools` collects its points while the mouse is down. */
export const pencil: OverlayTemplate = {
  name: 'pencil',
  needDefaultPointFigure: false,
  needDefaultXAxisFigure: false,
  needDefaultYAxisFigure: false,
  totalStep: 1,
  createPointFigures: ({ coordinates }: OverlayCreateFiguresCallbackParams): OverlayFigure[] =>
    coordinates.length < 2 ? [] : [{ type: 'line', attrs: { coordinates } }],
};

/** Text label. Its content is the overlay's extendData. */
export const text: OverlayTemplate = {
  name: 'text',
  // KlineCharts completes an overlay at totalStep - 1 points, so this takes one click.
  totalStep: 2,
  needDefaultPointFigure: true,
  needDefaultXAxisFigure: false,
  needDefaultYAxisFigure: false,
  createPointFigures: ({ coordinates, overlay }: OverlayCreateFiguresCallbackParams): OverlayFigure[] => {
    if (coordinates.length < 1) return [];
    return [{
      type: 'text',
      attrs: {
        x: coordinates[0].x,
        y: coordinates[0].y,
        text: (overlay.extendData as string | undefined) ?? 'Text',
        align: 'left',
        baseline: 'top',
      },
      // The library's default is a blue box; only a chosen fill gives text a background.
      styles: { backgroundColor: overlay.styles?.text?.backgroundColor ?? 'transparent' },
    }];
  },
};
