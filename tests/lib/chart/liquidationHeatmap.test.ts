import { expect, it, vi } from 'vitest';
import { drawLiquidationHeatmap, HEAT_COLORS } from '../../../src/lib/chart/indicators/liquidationHeatmap';

function setup(barWidth = 10) {
  const fills: { color: string; x: number; y: number; width: number; height: number; mode: string }[] = [];
  const ctx = {
    save: vi.fn(), restore: vi.fn(), fillText: vi.fn(), measureText: () => ({ width: 40 }), fillStyle: '', globalCompositeOperation: 'source-over',
    fillRect(x: number, y: number, width: number, height: number) {
      fills.push({ color: this.fillStyle, x, y, width, height, mode: this.globalCompositeOperation });
    },
  };
  // Four rows split $100 to $200 evenly on a log axis that is 400px tall.
  const rowRatio = 2 ** 0.25;
  const candle = (timestamp: number, price: number) => ({ timestamp, open: price, high: price, low: price, close: price });
  const params = {
    ctx, bounding: { width: 100, height: 400 }, visibleRange: { from: 0, to: 3 },
    kLineDataList: [candle(0, 110), candle(10, 110), candle(20, 110)],
    barSpace: { bar: barWidth },
    xAxis: { convertToPixel: (index: number) => index * barWidth + barWidth / 2 },
    yAxis: {
      convertToPixel: (price: number) => 400 * (1 - Math.log2(price / 100)),
      convertFromPixel: (y: number) => 100 * 2 ** (1 - y / 400),
    },
  };
  const heatmap = { times: [10, 20], rows: 4, minPrice: 100, rowRatio, cells: new Float32Array([0, 0, 0, 8, 0, 0, 4, 8]) };
  const draw = (showAmounts = false) => drawLiquidationHeatmap(params as never, heatmap, 0.5, showAmounts);
  const amounts = () => ctx.fillText.mock.calls.map(call => call[0]).filter(text => !/^(\$0|est)/.test(text));
  const cells = () => fills.filter(fill => HEAT_COLORS.includes(fill.color) && fill.mode === 'destination-over');
  return { params, heatmap, draw, cells, amounts };
}

it('paints merged bands behind the candles from the first modeled step to the right edge', () => {
  const { draw, cells } = setup();
  draw();
  expect(Math.min(...cells().map(cell => cell.x))).toBe(10);
  // The top band holds the peak across both steps, so one rectangle covers it.
  expect(cells().filter(cell => cell.color === HEAT_COLORS[63])).toEqual([
    expect.objectContaining({ x: 10, y: 0, width: 90, height: 100 }),
  ]);
  expect(cells().filter(cell => cell.color === HEAT_COLORS[32])).toEqual([
    expect.objectContaining({ x: 20, y: 100, width: 80, height: 100 }),
  ]);
});

it('clears bands crossed by candles newer than the snapshot', () => {
  const { params, draw, cells } = setup();
  params.kLineDataList.push({ timestamp: 30, open: 110, high: 195, low: 110, close: 190 });
  params.visibleRange.to = 4;
  draw();
  expect(cells().find(cell => cell.color === HEAT_COLORS[63])).toMatchObject({ x: 10, width: 20 });
});

it('labels cells with their amounts when zoomed in or when always enabled', () => {
  const far = setup();
  far.heatmap.cells.set([0, 0, 0, 8_120_000, 0, 0, 4_560_000, 8_120_000]);
  far.draw();
  expect(far.amounts()).toEqual([]);
  far.draw(true);
  // The top amount spans both steps and is printed once.
  expect(far.amounts()).toEqual(['$4.56M', '$8.12M']);

  const near = setup(50);
  near.heatmap.cells.set([0, 0, 0, 8_120_000]);
  near.params.bounding.width = 200;
  near.draw();
  expect(near.amounts()).toContain('$8.12M');
});
