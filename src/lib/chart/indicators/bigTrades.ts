import type { AggressiveOrder } from '../../../services/orderFlowBook';
import { createOrderFlowIndicator, type OrderFlowDrawContext } from './orderFlowIndicator';

const AUTOMATIC_COUNT = 30;
/** Low manual minimums would otherwise cover the chart. */
const MAX_BUBBLES = 400;
const MIN_RADIUS = 4;
const MAX_RADIUS = 24;
const LABEL_RADIUS = 11;

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 3 });

export function selectBigTrades<T extends Pick<AggressiveOrder, 'value'>>(orders: T[], minimum: number): T[] {
  const ranked = orders.filter(order => order.value >= minimum).sort((a, b) => b.value - a.value);
  return ranked.slice(0, minimum > 0 ? MAX_BUBBLES : AUTOMATIC_COUNT);
}

function drawBigTrades({ ctx, book, candles, bounding, toY, params, buyColor, sellColor, opacity, settings }: OrderFlowDrawContext) {
  const bubbles = candles.flatMap(candle => {
    const orders = book.orders(candle.start, candle.end);
    // The last candle has no successor, so its trades span the time recorded so far.
    const end = Number.isFinite(candle.end) ? candle.end : orders.reduce((latest, order) => Math.max(latest, order.time), candle.start + 1);
    return orders.map(order => ({
      ...order,
      x: candle.left + candle.width * Math.min(1, (order.time - candle.start) / (end - candle.start)),
      y: toY(order.price),
    }));
  }).filter(({ y }) => y >= 0 && y <= bounding.height);
  const selected = selectBigTrades(bubbles, params[0]);
  if (!selected.length) return;

  const largest = selected[0].value;
  ctx.font = '10px "Fira Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 1;
  const texts: { x: number; y: number; text: string; width: number }[] = [];
  // Largest first, so small bubbles stay visible on top.
  for (const { x, y, value, side } of selected) {
    const radius = Math.max(MIN_RADIUS, MAX_RADIUS * Math.sqrt(value / largest));
    ctx.fillStyle = ctx.strokeStyle = side === 'buy' ? buyColor : sellColor;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.globalAlpha = opacity * 0.45;
    ctx.fill();
    ctx.globalAlpha = opacity;
    ctx.stroke();
    if (settings.showSizes === false || radius < LABEL_RADIUS) continue;
    // Larger orders claim label space first.
    if (texts.some(label => Math.abs(label.x - x) < 36 && Math.abs(label.y - y) < 12)) continue;
    texts.push({ x, y, text: `${book.measure.unit === 'USD' ? '$' : ''}${compact.format(value)}`, width: radius * 2 - 2 });
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#f8fafc';
  for (const { x, y, text, width } of texts) ctx.fillText(text, x, y, width);
}

export const bigTrades = createOrderFlowIndicator({
  name: 'Big Trades',
  label: 'Big Trades · Aggressive Order Bubbles',
  calcParams: [0],
  layer: 2,
  draw: drawBigTrades,
  parameters: [{ label: 'Minimum size (0 = auto)', min: 0 }],
  settings: [{ key: 'showSizes', type: 'checkbox', label: 'Show sizes', default: true }],
  formatParams: ([minimum]) => minimum > 0 ? `≥ ${compact.format(minimum)}` : 'auto',
  parameterHelp: 'Each bubble is one aggressive order. Fills on the same side at the same instant are combined and placed at their average price. The minimum is in USD for crypto and in contracts for futures. Auto shows the 30 largest orders on screen. Only the largest orders of each minute are kept, so very low minimums may not show every trade.',
});
