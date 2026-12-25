import type { IndicatorDrawParams } from 'klinecharts';
import type { LiquidationHeatmap } from '../../../services/liquidationHeatmap';

const MIN_ROW_PIXELS = 12;
const MIN_COLUMN_PIXELS = 3;
const MIN_GRID_PIXELS = 6;
/** Zoom level at which amounts appear without the setting. */
const AMOUNT_BAR_PIXELS = 24;
/** Column width at which every cell can hold its own amount. */
const CELL_AMOUNT_PIXELS = 46;
const MIN_AMOUNT_SHARE = 0.03;
const SHADES = 64;
const VIRIDIS = ['440154', '482878', '3e4989', '31688e', '26828e', '1f9e89', '35b779', '6ece58', 'b5de2b', 'fde725'];

export const HEAT_COLORS = Array.from({ length: SHADES }, (_, shade) => {
  const position = shade / (SHADES - 1) * (VIRIDIS.length - 1);
  const index = Math.min(VIRIDIS.length - 2, Math.floor(position));
  const channels = [0, 2, 4].map(offset => {
    const from = parseInt(VIRIDIS[index].slice(offset, offset + 2), 16);
    const to = parseInt(VIRIDIS[index + 1].slice(offset, offset + 2), 16);
    return Math.round(from + (to - from) * (position - index));
  });
  return `rgb(${channels.join(',')})`;
});

const compactUsd = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1,
});

const preciseUsd = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 2,
});

/** Group rows in 1, 2, 5, 10... steps so small zoom changes do not reshuffle the bands. */
function rowsPerBand(rowPixels: number) {
  const needed = MIN_ROW_PIXELS / rowPixels;
  const magnitude = 10 ** Math.max(0, Math.floor(Math.log10(needed)));
  return [1, 2, 5, 10].map(step => step * magnitude).find(size => size >= needed) ?? 1;
}

/** The last step that starts before a time, or -1 when the model has no data yet. */
function lastStepBefore(times: number[], time: number) {
  let low = 0;
  let high = times.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (times[middle] < time) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

type HeatmapDrawParams = Pick<IndicatorDrawParams, 'ctx' | 'kLineDataList' | 'visibleRange' | 'bounding' | 'barSpace' | 'xAxis' | 'yAxis'>;

/** Paint the heatmap behind the candles already on the canvas. */
export function drawLiquidationHeatmap(
  { ctx, kLineDataList, visibleRange, bounding, barSpace, xAxis, yAxis }: HeatmapDrawParams,
  { times, rows, minPrice, rowRatio, cells }: LiquidationHeatmap,
  opacity: number,
  alwaysShowAmounts = false,
) {
  const logRow = Math.log(rowRatio);
  const priceAt = (row: number) => minPrice * rowRatio ** row;
  const rowAt = (price: number) => Math.floor(Math.log(price / minPrice) / logRow);
  const bottomPrice = Math.max(yAxis.convertFromPixel(bounding.height), minPrice);
  const topPrice = Math.min(yAxis.convertFromPixel(0), priceAt(rows));
  if (!(topPrice > bottomPrice)) return;

  const bottomRow = rowAt(bottomPrice);
  const topRow = Math.min(rows - 1, rowAt(topPrice));
  const rowPixels = Math.abs(yAxis.convertToPixel(bottomPrice) - yAxis.convertToPixel(topPrice))
    / (Math.log(topPrice / bottomPrice) / logRow);
  const bandSize = rowsPerBand(rowPixels);
  const firstBand = Math.floor(bottomRow / bandSize);
  const bands = Math.floor(topRow / bandSize) - firstBand + 1;

  // Candles newer than the snapshot also clear the levels they trade through.
  const count = kLineDataList.length;
  let firstLive = count;
  while (firstLive > 0 && kLineDataList[firstLive - 1].timestamp > times[times.length - 1]) firstLive--;

  const columnBars = Math.max(1, Math.ceil(MIN_COLUMN_PIXELS / barSpace.bar));
  const columns: { left: number; right: number; values: Float64Array }[] = [];
  let peak = 0;
  // Align grouped columns to the data so scrolling does not reshuffle them.
  const from = Math.max(0, Math.floor(visibleRange.from / columnBars) * columnBars);
  for (let start = from; start < Math.min(visibleRange.to, count); start += columnBars) {
    const index = Math.min(start + columnBars, count) - 1;
    const step = lastStepBefore(times, kLineDataList[index + 1]?.timestamp ?? Infinity);
    if (step < 0) continue;
    let sweptLow = Infinity;
    let sweptHigh = -Infinity;
    for (let live = firstLive; live <= index; live++) {
      sweptLow = Math.min(sweptLow, kLineDataList[live].low);
      sweptHigh = Math.max(sweptHigh, kLineDataList[live].high);
    }
    const clearFrom = sweptLow <= sweptHigh ? rowAt(sweptLow) : Infinity;
    const clearTo = sweptLow <= sweptHigh ? rowAt(sweptHigh) : -Infinity;
    const values = new Float64Array(bands);
    for (let band = 0; band < bands; band++) {
      const firstRow = (firstBand + band) * bandSize;
      for (let row = firstRow; row < Math.min(rows, firstRow + bandSize); row++) {
        if (row < clearFrom || row > clearTo) values[band] += cells[step * rows + row];
      }
      peak = Math.max(peak, values[band]);
    }
    const left = Math.round(xAxis.convertToPixel(start) - barSpace.bar / 2);
    // Current levels stay open until price reaches them, so carry them to the edge.
    const right = index === count - 1 ? bounding.width : Math.round(xAxis.convertToPixel(index + 1) - barSpace.bar / 2);
    columns.push({ left, right, values });
  }
  if (!columns.length) return;

  const edges = Array.from({ length: bands + 1 }, (_, band) =>
    Math.round(yAxis.convertToPixel(priceAt(Math.min(rows, (firstBand + band) * bandSize)))));
  const shadeOf = (value: number) => peak > 0 ? Math.round((value / peak) * (SHADES - 1)) : 0;

  ctx.save();
  ctx.globalAlpha = opacity;
  // destination-over paints behind existing pixels: amounts first, then the grid, then the cells.
  ctx.globalCompositeOperation = 'destination-over';
  if (peak > 0 && (alwaysShowAmounts || barSpace.bar >= AMOUNT_BAR_PIXELS)) {
    ctx.font = '10px "Fira Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let band = 0; band < bands; band++) {
      // Neighbours that print the same amount share one label.
      const printed = (column: number) => Number(columns[column].values[band].toPrecision(4));
      // Narrow columns only label the current level, which extends to the right edge.
      const firstLabelled = barSpace.bar * columnBars >= CELL_AMOUNT_PIXELS ? 0 : columns.length - 1;
      for (let column = firstLabelled; column < columns.length;) {
        const amount = printed(column);
        let end = column + 1;
        while (end < columns.length && printed(end) === amount) end++;
        const left = Math.max(0, columns[column].left);
        const right = Math.min(bounding.width, columns[end - 1].right);
        column = end;
        if (amount < peak * MIN_AMOUNT_SHARE) continue;
        const text = preciseUsd.format(amount);
        if (ctx.measureText(text).width + 4 > right - left) continue;
        ctx.fillStyle = shadeOf(amount) > SHADES * 0.55 ? '#0f172a' : '#f1f5f9';
        ctx.fillText(text, (left + right) / 2, (edges[band] + edges[band + 1]) / 2);
      }
    }
  }
  ctx.fillStyle = 'rgba(48, 16, 84, 0.45)';
  const chartLeft = columns[0].left;
  if (barSpace.bar * columnBars >= MIN_GRID_PIXELS) {
    for (const { left } of columns) ctx.fillRect(left, edges[bands], 1, edges[0] - edges[bands]);
  }
  for (const y of edges) ctx.fillRect(chartLeft, y, bounding.width - chartLeft, 1);

  for (let band = 0; band < bands; band++) {
    const top = edges[band + 1];
    const height = edges[band] - top;
    // Merge equal neighbours to keep wide views cheap.
    for (let column = 0; column < columns.length;) {
      const shade = shadeOf(columns[column].values[band]);
      let end = column + 1;
      while (end < columns.length && shadeOf(columns[end].values[band]) === shade) end++;
      ctx.fillStyle = HEAT_COLORS[shade];
      ctx.fillRect(columns[column].left, top, columns[end - 1].right - columns[column].left, height);
      column = end;
    }
  }

  if (peak > 0) drawScale(ctx, bounding.height, peak);
  ctx.restore();
}

function drawScale(ctx: CanvasRenderingContext2D, chartHeight: number, peak: number) {
  const width = 96;
  const left = 10;
  const top = chartHeight - 22;
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
  ctx.fillRect(left - 4, top - 16, width + 8, 32);
  HEAT_COLORS.forEach((color, shade) => {
    ctx.fillStyle = color;
    ctx.fillRect(left + shade * width / SHADES, top + 3, width / SHADES + 0.5, 8);
  });
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '10px "Fira Sans", sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText('$0', left, top - 6);
  ctx.textAlign = 'right';
  ctx.fillText(`est. ${compactUsd.format(peak)}`, left + width, top - 6);
}
