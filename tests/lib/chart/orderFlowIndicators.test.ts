import { expect, it, vi } from 'vitest';
import { OrderFlowBook } from '../../../src/services/orderFlowBook';
import { automaticTicks, findImbalance, footprint } from '../../../src/lib/chart/indicators/footprint';
import { bigTrades, selectBigTrades } from '../../../src/lib/chart/indicators/bigTrades';

function setup(barWidth: number) {
  const ctx = {
    save: vi.fn(), restore: vi.fn(), setLineDash: vi.fn(), fillRect: vi.fn(), strokeRect: vi.fn(), fillText: vi.fn(),
    measureText: () => ({ width: 40 }), beginPath: vi.fn(), arc: vi.fn(), fill: vi.fn(), stroke: vi.fn(),
  };
  const book = new OrderFlowBook({ unit: 'contracts', of: ({ size }) => size });
  book.add([
    { time: 60_000, price: 100, size: 30, side: 'sell' }, { time: 61_000, price: 101, size: 90, side: 'buy' },
    { time: 90_000, price: 102, size: 5, side: 'buy' },
  ]);
  const candle = (timestamp: number) => ({ timestamp, open: 100, high: 102, low: 100, close: 101 });
  const params = {
    ctx, kLineDataList: [candle(0), candle(60_000)], visibleRange: { from: 0, to: 2 },
    bounding: { width: 400, height: 400 }, barSpace: { bar: barWidth },
    xAxis: { convertToPixel: (index: number) => (index + 0.5) * barWidth },
    yAxis: { convertToPixel: (price: number) => Math.round(200 - (price - 100) * 20) },
    indicator: { calcParams: [0, 300], extendData: { book, color: '#00ff00', opacity: 1, settings: { sellColor: '#ff0000' } } as object },
  };
  const texts = () => ctx.fillText.mock.calls.map(call => call[0]);
  return { ctx, params, texts };
}

it('prints bid and ask volume with totals only for candles with recorded trades', () => {
  const { params, texts } = setup(50);
  footprint.template.draw!(params as never);
  expect(texts()).toEqual(['30', '90', '5', 'Δ +65', 'V 125']);
});

it('replaces unreadable numbers with a zoom hint', () => {
  const { params, texts } = setup(8);
  footprint.template.draw!(params as never);
  expect(texts()).toEqual(['Zoom in to read the footprint']);
});

it('draws nothing without a book', () => {
  const { params, ctx } = setup(50);
  params.indicator.extendData = {};
  footprint.template.draw!(params as never);
  bigTrades.template.draw!(params as never);
  expect(ctx.save).not.toHaveBeenCalled();
});

it('sizes rows from the zoom level and compares imbalances diagonally', () => {
  expect([20, 6, 1.3, 0.05].map(automaticTicks)).toEqual([1, 2, 10, 500]);
  const rows = new Map([[1, { buy: 0, sell: 10 }], [2, { buy: 30, sell: 25 }], [3, { buy: 8, sell: 0 }]]);
  expect(findImbalance(rows, 2, 3, 1)).toEqual({ buy: true, sell: true });
  expect(findImbalance(rows, 3, 3, 1)).toEqual({ buy: false, sell: false });
});

it('sizes bubbles by value and applies the minimum', () => {
  const { params, ctx, texts } = setup(50);
  params.indicator.calcParams = [20];
  bigTrades.template.draw!(params as never);
  expect(ctx.arc.mock.calls.map(call => call[2])).toEqual([24, 24 * Math.sqrt(30 / 90)]);
  expect(texts()).toEqual(['90', '30']);
  expect(selectBigTrades(Array.from({ length: 100 }, (_, value) => ({ value })), 0)).toHaveLength(30);
});
