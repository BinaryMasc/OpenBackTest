import type { IndicatorTemplate } from 'klinecharts';
import type { IndicatorLevel } from '../../../services/indicatorLevels';
import { loadBitcoinGex } from '../../../services/bitcoinGex';
import { DEFAULT_STOP_THRESHOLD_MILLIONS, isUsdtPair, loadStopLiquidity } from '../../../services/stopLiquidity';
import type { CustomIndicatorDefinition } from '../indicatorDefinition';
import { drawLiquidationHeatmap } from './liquidationHeatmap';

const draw: IndicatorTemplate['draw'] = ({ ctx, kLineDataList, indicator, visibleRange, bounding, yAxis }) => {
  const levels: IndicatorLevel[] = indicator.extendData?.levels ?? [];
  if (!levels.length || !kLineDataList.length || visibleRange.to < kLineDataList.length) return true;
  const { color, settings, opacity } = indicator.extendData;
  const rows = levels.map(level => ({ ...level, y: yAxis.convertToPixel(level.price) }))
    .filter(row => row.y >= 0 && row.y < bounding.height).sort((a, b) => a.y - b.y);
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.font = '11px sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  let previous = -8;
  const labels = rows.map(row => {
    previous = Math.max(previous + 15, row.y);
    return previous;
  });
  let bottom = bounding.height - 7;
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    const labelY = Math.min(labels[i], bottom);
    bottom = labelY - 15;
    const text = `${row.label} · ${row.price}`;
    const end = Math.max(0, bounding.width - ctx.measureText(text).width - 12);
    ctx.strokeStyle = ctx.fillStyle = (row.colorKey && settings?.[row.colorKey]) || color;
    ctx.beginPath();
    ctx.moveTo(0, row.y);
    ctx.lineTo(end - 8, row.y);
    ctx.lineTo(end, labelY);
    ctx.stroke();
    ctx.fillText(text, bounding.width - 4, labelY);
  }
  ctx.restore();
  return true;
};

export const bitcoinGex: CustomIndicatorDefinition = {
  template: { name: 'BTC GEX', calc: () => [], draw },
  label: 'Bitcoin Gamma Exposure & Max Pain', perInstance: true,
  compatibility: {
    sourceIds: ['binance'], symbols: ['BTCUSDT'], message: 'Requires Binance Futures BTCUSDT at the live edge. Options data from Deribit.',
    levelFeed: { refreshMs: 60_000, load: loadBitcoinGex },
  },
  colorLabel: 'Positive GEX', defaultColor: '#34d399',
  settings: [
    { key: 'negativeColor', type: 'color', label: 'Negative GEX', default: '#fb7185' },
    { key: 'painColor', type: 'color', label: 'Max pain', default: '#c084fc' },
    { key: 'showGammaFlip', type: 'checkbox', label: 'Show gamma flip', default: false },
    { key: 'flipColor', type: 'color', label: 'Gamma flip color', default: '#fbbf24' },
  ],
  parameterHelp: 'The three largest net GEX strikes use the nearest Deribit BTC inverse-option expiry. USD strikes are converted to USDT using Deribit BTC index prices. Exposure per 1% spot move assumes positive call gamma and negative put gamma. Max pain minimizes aggregate intrinsic payout at expiry. Gamma flip marks the nearest modeled change in net gamma sign within 20% of spot, using fixed mark implied volatilities and forward-to-spot ratios.',
};

/** Reported stops as a profile on the right edge, sized by notional. */
const drawStopProfile: NonNullable<IndicatorTemplate['draw']> = ({ ctx, kLineDataList, indicator, visibleRange, bounding, yAxis }) => {
  const levels: IndicatorLevel[] = indicator.extendData?.levels ?? [];
  if (!levels.length || visibleRange.to < kLineDataList.length) return true;
  const { color, settings, opacity } = indicator.extendData;
  const rows = levels.map(level => ({ ...level, amount: level.notionalUsd ?? 0, y: yAxis.convertToPixel(level.price) }))
    .filter(row => row.y >= 0 && row.y < bounding.height)
    .sort((a, b) => b.amount - a.amount);
  const maxWidth = Math.min(110, bounding.width * 0.16);
  const labelled: number[] = [];
  ctx.save();
  ctx.font = '10px "Fira Sans", sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (const row of rows) {
    const width = Math.max(3, row.amount / rows[0].amount * maxWidth);
    // Buy and sell stops in the same bucket sit on either side of its midpoint.
    const top = row.colorKey === 'sellColor' ? row.y : row.y - 5;
    ctx.globalAlpha = opacity;
    ctx.fillStyle = 'rgba(2, 6, 23, 0.75)';
    ctx.fillRect(bounding.width - width - 1, top - 1, width + 1, 7);
    ctx.fillStyle = (row.colorKey && settings?.[row.colorKey]) || color;
    ctx.fillRect(bounding.width - width, top, width, 5);
    // The largest amounts claim label space first.
    const labelY = top + 2.5;
    if (labelled.some(y => Math.abs(y - labelY) < 14)) continue;
    labelled.push(labelY);
    const right = bounding.width - width - 5;
    const textWidth = ctx.measureText(row.label).width;
    ctx.fillStyle = 'rgba(2, 6, 23, 0.75)';
    ctx.fillRect(right - textWidth - 3, labelY - 7, textWidth + 6, 14);
    ctx.fillStyle = '#f1f5f9';
    ctx.fillText(row.label, right, labelY);
  }
  ctx.restore();
  return true;
};

const drawStopLiquidity: NonNullable<IndicatorTemplate['draw']> = params => {
  const { heatmap, settings, opacity } = params.indicator.extendData ?? {};
  if (heatmap && settings?.showHeatmap !== false && params.kLineDataList.length) {
    drawLiquidationHeatmap(params, heatmap, opacity, settings?.showAmounts === true);
  }
  if (settings?.showStops !== false) drawStopProfile(params);
  return true;
};

export const stopLiquidity: CustomIndicatorDefinition = {
  template: { name: 'Stop Liquidity', calcParams: [DEFAULT_STOP_THRESHOLD_MILLIONS], calc: () => [], draw: drawStopLiquidity },
  parameters: [{ label: 'Minimum notional (USD millions)', min: 0 }],
  matchesLevel: (level, [threshold]) => {
    const minimum = Number.isFinite(threshold) && threshold >= 0 ? threshold : DEFAULT_STOP_THRESHOLD_MILLIONS;
    return (level.notionalUsd ?? 0) >= minimum * 1_000_000;
  },
  label: 'Stop Liquidity · Liquidation Heatmap, Buy Stops & Sell Stops', perInstance: true,
  compatibility: {
    sourceIds: ['binance'], matchesSymbol: isUsdtPair,
    message: 'Requires a live Binance USDT pair. Reported stops also need a matching Hyperliquid coin.',
    levelFeed: { refreshMs: 300_000, load: loadStopLiquidity },
  },
  colorLabel: 'Buy stops', defaultColor: '#38bdf8',
  settings: [
    { key: 'sellColor', type: 'color', label: 'Sell stops', default: '#fb7185' },
    { key: 'showHeatmap', type: 'checkbox', label: 'Show liquidation heatmap', default: true },
    { key: 'showAmounts', type: 'checkbox', label: 'Always show amounts', default: false },
    { key: 'showStops', type: 'checkbox', label: 'Show reported stops', default: true },
  ],
  parameterHelp: 'The heatmap estimates where leveraged positions would be liquidated. It covers about 20 days of open interest from Binance, Bybit and Gate, and assumes a mix of 10x to 100x leverage. Exchanges do not publish these levels. A band ends when price trades through it. Colors scale to the largest visible band. Zoom in to read the current estimated amount of each band, and zoom in fully to read every cell. Always show amounts keeps the current amounts visible at any zoom. The bars on the right are real stop orders from tracked Hyperliquid wallets, by Blockmetric, at each bucket midpoint converted to USDT. The minimum applies to each side of those stops. Set it to 0 to show them all. Stops refresh hourly.',
};
