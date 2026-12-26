import type { FlowVolume } from '../../../services/orderFlowBook';
import { createOrderFlowIndicator, type OrderFlowCandle, type OrderFlowDrawContext } from './orderFlowIndicator';

const MIN_ROW_PIXELS = 12;
const MIN_TEXT_WIDTH = 34;
const MIN_CELL_WIDTH = 6;
/** Rows this small relative to the candle's largest do not count as imbalances. */
const IMBALANCE_MIN_SHARE = 0.1;
const FONT = '"Fira Sans", sans-serif';

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 3 });
const short = new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 2 });

/** Smallest 1, 2, 5, 10... multiple of the tick that leaves room for text. */
export function automaticTicks(tickPixels: number) {
  if (!(tickPixels > 0)) return 1;
  const needed = MIN_ROW_PIXELS / tickPixels;
  const magnitude = 10 ** Math.max(0, Math.floor(Math.log10(needed)));
  return [1, 2, 5, 10].map(step => step * magnitude).find(ticks => ticks >= needed) ?? 1;
}

/** Compares buyers with sellers one row below, and sellers with buyers one row above. */
export function findImbalance(rows: Map<number, FlowVolume>, row: number, ratio: number, minimum: number) {
  const { buy, sell } = rows.get(row)!;
  return {
    buy: buy >= minimum && buy >= ratio * (rows.get(row - 1)?.sell ?? 0),
    sell: sell >= minimum && sell >= ratio * (rows.get(row + 1)?.buy ?? 0),
  };
}

function drawCandle(context: OrderFlowDrawContext, candle: OrderFlowCandle, rowSize: number) {
  const { ctx, book, toY, params, buyColor, sellColor, opacity, settings } = context;
  const rows = book.footprint(candle.start, candle.end, rowSize);
  if (!rows.size) return;
  let peak = 0;
  let largestSide = 0;
  let buy = 0;
  let sell = 0;
  let pointOfControl = 0;
  for (const [row, volume] of rows) {
    buy += volume.buy;
    sell += volume.sell;
    largestSide = Math.max(largestSide, volume.buy, volume.sell);
    if (volume.buy + volume.sell > peak) {
      peak = volume.buy + volume.sell;
      pointOfControl = row;
    }
  }
  const ratio = Math.max(1, params[1] / 100);
  const top = toY((Math.max(...rows.keys()) + 1) * rowSize);
  const bottom = toY(Math.min(...rows.keys()) * rowSize);
  const left = Math.round(candle.left) + 1;
  const right = Math.round(candle.left + candle.width) - 1;

  // Replace the candle with a slim version so its body does not hide the numbers.
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(left, Math.min(top, toY(candle.high)), right - left, Math.max(bottom, toY(candle.low)) - Math.min(top, toY(candle.high)));
  ctx.fillStyle = candle.close >= candle.open ? buyColor : sellColor;
  ctx.fillRect(left + 1, toY(candle.high), 1, Math.max(1, toY(candle.low) - toY(candle.high)));
  const bodyTop = toY(Math.max(candle.open, candle.close));
  ctx.fillRect(left, bodyTop, 3, Math.max(1, toY(Math.min(candle.open, candle.close)) - bodyTop));

  const cellsLeft = left + 4;
  const middle = (cellsLeft + right) / 2;
  const half = middle - cellsLeft;
  const showText = candle.width >= MIN_TEXT_WIDTH && Math.abs(bottom - top) / (Math.max(...rows.keys()) - Math.min(...rows.keys()) + 1) >= 9;
  ctx.textBaseline = 'middle';
  for (const [row, volume] of rows) {
    const y = toY((row + 1) * rowSize);
    const height = Math.max(1, toY(row * rowSize) - y - 1);
    const imbalance = findImbalance(rows, row, ratio, largestSide * IMBALANCE_MIN_SHARE);
    for (const side of ['sell', 'buy'] as const) {
      const x = side === 'sell' ? cellsLeft : middle;
      ctx.globalAlpha = opacity * (0.08 + 0.5 * volume[side] / largestSide);
      ctx.fillStyle = side === 'sell' ? sellColor : buyColor;
      ctx.fillRect(x, y, half, height);
      if (!showText || !volume[side]) continue;
      ctx.globalAlpha = 1;
      ctx.font = `${imbalance[side] ? 'bold ' : ''}9px ${FONT}`;
      ctx.fillStyle = imbalance[side] ? (side === 'sell' ? sellColor : buyColor) : '#e2e8f0';
      // A dark plate keeps highlighted numbers readable on their own color.
      if (imbalance[side]) {
        ctx.fillStyle = '#020617';
        ctx.fillRect(x, y, half, height);
        ctx.fillStyle = side === 'sell' ? sellColor : buyColor;
      }
      ctx.textAlign = side === 'sell' ? 'right' : 'left';
      ctx.fillText(short.format(volume[side]), side === 'sell' ? middle - 2 : middle + 2, y + height / 2, half - 2);
    }
    if (row === pointOfControl) {
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 1;
      ctx.strokeRect(cellsLeft + 0.5, y + 0.5, right - cellsLeft - 1, height - 1);
    }
  }

  if (settings.showTotals === false || candle.width < MIN_TEXT_WIDTH) return;
  const delta = buy - sell;
  const footer = Math.max(bottom, toY(candle.low)) + 9;
  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(2, 6, 23, 0.8)';
  ctx.fillRect(left, footer - 7, right - left, 25);
  ctx.font = `9px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillStyle = delta >= 0 ? buyColor : sellColor;
  ctx.fillText(`Δ ${delta > 0 ? '+' : ''}${compact.format(delta)}`, (left + right) / 2, footer, right - left);
  ctx.fillStyle = '#94a3b8';
  // Recording began inside this candle, so its totals are lower than the real ones.
  const partial = candle.start < book.from - 1000 && candle.end > book.from;
  ctx.fillText(partial ? 'partial' : `V ${compact.format(buy + sell)}`, (left + right) / 2, footer + 11, right - left);
}

function drawFootprint(context: OrderFlowDrawContext) {
  const { ctx, book, candles, bounding, toY, params } = context;
  if (!(book.tick > 0)) return;
  if (candles[0].width >= MIN_CELL_WIDTH) {
    const price = candles[candles.length - 1].close;
    // The axis rounds to whole pixels, so measure across a wide span.
    const span = price * 0.01;
    const tickPixels = Math.abs(toY(price) - toY(price + span)) * book.tick / span;
    const ticks = params[0] >= 1 ? Math.round(params[0]) : automaticTicks(tickPixels);
    candles.forEach(candle => drawCandle(context, candle, ticks * book.tick));
  }
  if (candles[0].width >= MIN_TEXT_WIDTH) return;
  const hint = 'Zoom in to read the footprint';
  ctx.globalAlpha = 1;
  ctx.font = `11px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const width = ctx.measureText(hint).width + 16;
  ctx.fillStyle = 'rgba(2, 6, 23, 0.85)';
  ctx.fillRect((bounding.width - width) / 2, bounding.height - 30, width, 20);
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText(hint, bounding.width / 2, bounding.height - 20);
}

export const footprint = createOrderFlowIndicator({
  name: 'Footprint',
  label: 'Footprint · Bid x Ask Volume',
  calcParams: [0, 300],
  layer: 1,
  draw: drawFootprint,
  parameters: [{ label: 'Ticks per row (0 = auto)', min: 0, integer: true }, { label: 'Imbalance %', min: 100 }],
  settings: [{ key: 'showTotals', type: 'checkbox', label: 'Show delta and volume', default: true }],
  formatParams: ([ticks, ratio]) => `${ticks >= 1 ? `${ticks} ticks` : 'auto'}, ${ratio}%`,
  parameterHelp: 'Each row shows volume from aggressive sellers on the left and aggressive buyers on the right, in coins or contracts. Bright numbers mark diagonal imbalances: one side is at least the selected percentage of the opposite side one row away. The yellow outline marks the row with the most volume. Candles marked partial began before the recorded trades.',
});
