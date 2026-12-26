import type { IndicatorDrawParams } from 'klinecharts';
import type { OrderFlowBook } from '../../../services/orderFlowBook';
import type { CustomIndicatorDefinition } from '../indicatorDefinition';

export interface OrderFlowCandle {
  index: number;
  start: number;
  end: number;
  open: number;
  high: number;
  low: number;
  close: number;
  /** Left edge of the candle's slot. */
  left: number;
  width: number;
}

export interface OrderFlowDrawContext {
  ctx: CanvasRenderingContext2D;
  book: OrderFlowBook;
  /** Visible candles that can contain recorded trades. */
  candles: OrderFlowCandle[];
  bounding: { width: number; height: number };
  toY: (price: number) => number;
  params: number[];
  buyColor: string;
  sellColor: string;
  opacity: number;
  settings: Record<string, unknown>;
}

type OrderFlowIndicatorOptions = Pick<CustomIndicatorDefinition, 'label' | 'parameters' | 'parameterHelp' | 'settings' | 'formatParams' | 'defaultOpacity'> & {
  name: string;
  calcParams: number[];
  /** Higher layers draw over lower ones. */
  layer: number;
  draw: (context: OrderFlowDrawContext) => void;
};

/**
 * Base for indicators drawn from individual trades. It resolves the instrument's
 * trade source, shares its book, and passes only candles with recorded trades, so
 * an implementation supplies parameters and drawing.
 */
export function createOrderFlowIndicator(
  { name, calcParams, layer, draw, settings = [], ...definition }: OrderFlowIndicatorOptions,
): CustomIndicatorDefinition {
  return {
    ...definition,
    perInstance: true,
    colorLabel: 'Buyers', defaultColor: '#22c55e',
    settings: [{ key: 'sellColor', type: 'color', label: 'Sellers', default: '#ef4444' }, ...settings],
    compatibility: {
      orderFlow: true,
      message: 'Requires a live Binance or Rithmic symbol. History starts with the trades the provider can supply.',
    },
    template: {
      name, calcParams, zLevel: layer, calc: () => [],
      draw: ({ ctx, kLineDataList, indicator, visibleRange, bounding, barSpace, xAxis, yAxis }: IndicatorDrawParams) => {
        const { book, color, opacity = 1, settings: values = {} } = (indicator.extendData ?? {}) as {
          book?: OrderFlowBook; color: string; opacity?: number; settings?: Record<string, unknown>;
        };
        if (!book || !Number.isFinite(book.from)) return true;
        const candles: OrderFlowCandle[] = [];
        for (let index = Math.max(0, visibleRange.from); index < Math.min(visibleRange.to, kLineDataList.length); index++) {
          const { timestamp: start, open, high, low, close } = kLineDataList[index];
          const end = kLineDataList[index + 1]?.timestamp ?? Infinity;
          if (end <= book.from) continue;
          candles.push({
            index, start, end, open, high, low, close,
            left: xAxis.convertToPixel(index) - barSpace.bar / 2, width: barSpace.bar,
          });
        }
        if (!candles.length) return true;
        ctx.save();
        ctx.setLineDash([]);
        draw({
          ctx, book, candles, bounding, opacity, settings: values,
          toY: price => yAxis.convertToPixel(price),
          params: indicator.calcParams as number[],
          buyColor: color, sellColor: String(values.sellColor ?? '#ef4444'),
        });
        ctx.restore();
        return true;
      },
    },
  };
}
