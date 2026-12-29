import { describe, expect, it } from 'vitest';
import type { Overlay } from 'klinecharts';
import {
  getDefaultAppearance,
  readAppearance,
  resolveAppearance,
  toOverlayAppearance,
  type DrawingLineStyle,
} from '../../../src/lib/chart/drawingAppearance';
import { DRAWING_TOOL_GROUPS, DRAWING_TOOLS, getDrawingTool } from '../../../src/lib/chart/drawingTools';
import { parseColor } from '../../../src/lib/chart/utils';

type DrawingFields = Pick<Overlay, 'name' | 'styles' | 'extendData'>;
const drawing = (name: string, fields: object = {}) => ({ name, styles: null, extendData: undefined, ...fields }) as DrawingFields;

describe('drawing tools', () => {
  it('offers every tool in exactly one toolbar group', () => {
    expect(DRAWING_TOOL_GROUPS.flatMap(group => group.tools).sort()).toEqual(Object.keys(DRAWING_TOOLS).sort());
  });

  it('keeps basic settings for drawings whose tool is no longer offered', () => {
    expect(getDrawingTool('rayLine').sections).toEqual(['line']);
    expect(getDrawingTool('toString').sections).toEqual(['line']);
  });
});

describe('drawing appearance', () => {
  it.each(Object.keys(DRAWING_TOOLS))('reads back what it writes to a %s', name => {
    const { style, palette } = getDefaultAppearance(name);
    for (const lineStyle of ['solid', 'dashed', 'dotted'] satisfies DrawingLineStyle[]) {
      const appearance = {
        style: { ...style, lineStyle, lineColor: '#112233', lineOpacity: 0.4, lineSize: 3, fillColor: '#445566', fillOpacity: 0.3, bold: true },
        palette,
      };
      expect(readAppearance(drawing(name, toOverlayAppearance(name, appearance)))).toEqual(appearance);
    }
  });

  it('reads the single color of drawings saved by older versions', () => {
    const color = 'rgba(255, 0, 0, 0.5)';
    const styles = { line: { color }, polygon: { color, borderSize: 1, borderColor: color }, circle: { color } };
    expect(readAppearance(drawing('rect', { styles, extendData: 'Text' })).style).toMatchObject({
      lineColor: '#ff0000', lineOpacity: 0.5, lineStyle: 'solid', fillColor: '#ff0000', fillOpacity: 0.5,
    });
    // Old text drawings had no background, whatever their polygon color was.
    expect(readAppearance(drawing('text', { styles: { ...styles, text: { color: '#00ff00', size: 20 } } })).style)
      .toMatchObject({ textColor: '#00ff00', fontSize: 20, fillOpacity: 0 });
    expect(readAppearance(drawing('segment'))).toEqual(getDefaultAppearance('segment'));
  });

  it('replaces palette colors and keeps the other data of the overlay', () => {
    const appearance = { ...getDefaultAppearance('fibonacciLine'), palette: { level_1: '#ffffff' } };
    expect(toOverlayAppearance('fibonacciLine', appearance, { 'level_0.5': '#ff0000', selected: true }).extendData)
      .toEqual({ selected: true, level_1: '#ffffff' });
    expect(toOverlayAppearance('rect', getDefaultAppearance('rect'), 'x')).not.toHaveProperty('extendData');
  });

  it('completes a saved appearance with the defaults of its tool', () => {
    expect(resolveAppearance('pencil', { style: { lineColor: '#ff0000' } as never })).toEqual({
      style: { ...getDefaultAppearance('pencil').style, lineColor: '#ff0000' }, palette: {},
    });
  });

  it('parses hex and rgb colors', () => {
    expect(parseColor('#fa0')).toEqual({ color: '#ffaa00', opacity: 1 });
    expect(parseColor('rgb(1, 2, 3)')).toEqual({ color: '#010203', opacity: 1 });
    expect(parseColor('rgba(1,2,3,0.25)')).toEqual({ color: '#010203', opacity: 0.25 });
    expect(parseColor('transparent')).toBeNull();
    expect(parseColor(undefined)).toBeNull();
  });
});
