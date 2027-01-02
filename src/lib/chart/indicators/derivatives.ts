import type { IndicatorTemplate, KLineData } from 'klinecharts';
import type { SeriesPoint } from '../../../services/indicatorSeries';
import { openInterestFeed } from '../../../services/openInterest';
import { intrabarDeltaFeed, volumeDelta } from '../../../services/volumeDelta';
import { DEFAULT_CANDLE_COLORS } from '../candleColors';
import { CHART_FONT_FAMILY } from '../fonts';
import { formatPaneValue } from './paneOverlay';
import type { CustomIndicatorDefinition } from '../indicatorDefinition';

/** Set by useIndicators from the indicator's series feed. */
interface SeriesData {
  points?: SeriesPoint[];
  /** Duration of a chart bar. */
  intervalMs?: number;
  settings?: Record<string, unknown>;
}

interface OpenInterestValue {
  /** The line on the pane's axis: coins, or notional when coins are hidden. */
  value?: number;
  coins?: number;
  notional?: number;
}

interface DeltaCandle {
  open?: number;
  high?: number;
  low?: number;
  close?: number;
}

const compatibility = {
  sourceIds: ['binance'],
  matchesSymbol: (symbol: string) => /^(BTC|ETH)USD[TC]$/i.test(symbol.trim()),
  message: 'Requires a Binance Futures BTC or ETH perpetual.',
};

/** Accumulates each bar's delta. Points inside a bar only extend its wicks. */
export function calcCumulativeDelta(bars: KLineData[], { points = [], intervalMs = 0 }: SeriesData = {}): DeltaCandle[] {
  let total = 0;
  let next = 0;
  return bars.map(bar => {
    const delta = volumeDelta(bar);
    if (delta === undefined) return {};
    const open = total;
    const close = open + delta;
    let high = Math.max(open, close);
    let low = Math.min(open, close);
    while (next < points.length && points[next].time < bar.timestamp) next++;
    // A bar whose first points are missing has no known path.
    if (points[next]?.time === bar.timestamp) {
      let running = open;
      for (; next < points.length && points[next].time < bar.timestamp + intervalMs; next++) {
        running += points[next].value;
        high = Math.max(high, running);
        low = Math.min(low, running);
      }
    }
    total = close;
    return { open, high, low, close };
  });
}

/** Covers snapshots five minutes apart that are published late. */
const MAX_READING_AGE_MS = 15 * 60_000;

/** The last reading known when each bar closes, in coins and valued at that close. */
export function calcOpenInterest(bars: KLineData[], { points = [], intervalMs = 0, settings }: SeriesData = {}): OpenInterestValue[] {
  let next = 0;
  return bars.map(bar => {
    while (next < points.length && points[next].time <= bar.timestamp + intervalMs) next++;
    // Without recent readings the bar stays empty instead of repeating an old value.
    if (!next || points[next - 1].time < bar.timestamp - Math.max(intervalMs, MAX_READING_AGE_MS)) return {};
    const coins = points[next - 1].value;
    const notional = coins * bar.close;
    const value = settings?.showCoins !== false ? coins : settings?.showNotional !== false ? notional : undefined;
    return { value, coins, notional };
  });
}

const drawDeltaCandles: NonNullable<IndicatorTemplate<DeltaCandle>['draw']> = ({
  ctx, indicator, visibleRange, barSpace, xAxis, yAxis,
}) => {
  const { color, opacity = 1, settings } = indicator.extendData ?? {};
  const width = Math.max(1, barSpace.gapBar);
  ctx.globalAlpha = opacity;
  for (let index = Math.max(0, visibleRange.from); index < Math.min(visibleRange.to, indicator.result.length); index++) {
    const { open, high, low, close } = indicator.result[index];
    if (open === undefined || high === undefined || low === undefined || close === undefined) continue;
    const x = xAxis.convertToPixel(index);
    const [openY, highY, lowY, closeY] = [open, high, low, close].map(value => yAxis.convertToPixel(value));
    const top = Math.min(openY, closeY);
    const height = Math.max(1, Math.abs(openY - closeY));
    ctx.fillStyle = close >= open
      ? color ?? DEFAULT_CANDLE_COLORS.upColor : settings?.downColor ?? DEFAULT_CANDLE_COLORS.downColor;
    ctx.fillRect(x - width / 2, top, width, height);
    // Wicks stop at the body so a translucent candle keeps one tone.
    ctx.fillRect(x - 0.5, highY, 1, Math.max(0, top - highY));
    ctx.fillRect(x - 0.5, top + height, 1, Math.max(0, lowY - top - height));
  }
  return true;
};

const deltaTemplate: IndicatorTemplate<DeltaCandle> = {
  name: 'CVD', shortName: 'CVD', precision: 2, shouldFormatBigNumber: true,
  // The figures scale the axis. drawDeltaCandles replaces their rendering.
  figures: [{ key: 'high', type: 'line' }, { key: 'low', type: 'line' }, { key: 'close', title: 'CVD: ', type: 'line' }],
  calc: (bars, indicator) => calcCumulativeDelta(bars, indicator.extendData),
  draw: drawDeltaCandles,
};

export const cumulativeDelta: CustomIndicatorDefinition = {
  template: deltaTemplate,
  label: 'Cumulative Volume Delta (candles)',
  compatibility: { ...compatibility, seriesFeed: intrabarDeltaFeed },
  colorLabel: 'Rising delta', defaultColor: DEFAULT_CANDLE_COLORS.upColor,
  settings: [{ key: 'downColor', type: 'color', label: 'Falling delta', default: DEFAULT_CANDLE_COLORS.downColor }],
  parameterHelp: 'Adds aggressive buy volume and subtracts aggressive sell volume, in coins, starting at zero on the first loaded bar. Each candle opens at the previous total. Wicks come from smaller candles and cover the latest 7,500 of them. The 1m chart has no wicks because Binance Futures has no smaller candles.',
};

const NOTIONAL_COLOR = '#c084fc';

/** Coins use the pane's axis. Notional value beside them has its own scale, labeled with its visible extremes. */
const drawOpenInterest: NonNullable<IndicatorTemplate<OpenInterestValue>['draw']> = ({
  ctx, indicator, visibleRange, bounding, xAxis, yAxis,
}) => {
  const { color, opacity = 1, settings } = indicator.extendData ?? {};
  const notionalColor: string = settings?.notionalColor ?? NOTIONAL_COLOR;
  const showCoins = settings?.showCoins !== false;
  const from = Math.max(0, visibleRange.from - 1);
  const rows = indicator.result.slice(from, visibleRange.to + 1);
  const drawLine = (key: keyof OpenInterestValue, stroke: string, toY: (value: number) => number) => {
    ctx.strokeStyle = stroke;
    ctx.beginPath();
    rows.forEach((row, index) => {
      const value = row[key];
      if (value !== undefined) ctx.lineTo(xAxis.convertToPixel(from + index), toY(value));
    });
    ctx.stroke();
  };
  ctx.globalAlpha = opacity;
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.setLineDash([]);
  if (settings?.showNotional !== false) {
    const values = rows.flatMap(row => row.notional ?? []);
    if (!showCoins) {
      drawLine('value', notionalColor, value => yAxis.convertToPixel(value));
    } else if (values.length) {
      const max = Math.max(...values);
      const min = Math.min(...values);
      // Leaves room for the pane's title.
      const top = 26;
      const bottom = Math.max(top, bounding.height - 8);
      drawLine('notional', notionalColor, value => max === min
        ? (top + bottom) / 2 : bottom - (value - min) / (max - min) * (bottom - top));
      ctx.fillStyle = notionalColor;
      ctx.font = `10px ${CHART_FONT_FAMILY}`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(`$${formatPaneValue(max)}`, bounding.width - 4, top);
      if (max !== min) ctx.fillText(`$${formatPaneValue(min)}`, bounding.width - 4, bottom);
    }
  }
  if (showCoins) drawLine('value', color, value => yAxis.convertToPixel(value));
  return true;
};

const openInterestTemplate: IndicatorTemplate<OpenInterestValue> = {
  name: 'OI', shortName: 'OI', precision: 2, shouldFormatBigNumber: true,
  figures: [{ key: 'value', title: 'OI: ', type: 'line' }],
  calc: (bars, indicator) => calcOpenInterest(bars, indicator.extendData),
  draw: drawOpenInterest,
};

export const openInterest: CustomIndicatorDefinition = {
  template: openInterestTemplate,
  label: 'Open Interest',
  compatibility: { ...compatibility, seriesFeed: openInterestFeed },
  defaultColor: '#fbbf24',
  colorLabel: 'Coins',
  settings: [
    { key: 'notionalColor', type: 'color', label: 'Notional value (USD)', default: NOTIONAL_COLOR },
    { key: 'showCoins', type: 'checkbox', label: 'Show coins', default: true },
    { key: 'showNotional', type: 'checkbox', label: 'Show notional value', default: true },
  ],
  describeValues: ({ coins, notional }, symbol, { color, settings }) =>
    typeof coins === 'number' && typeof notional === 'number' ? [
      { text: `${formatPaneValue(coins)} ${symbol.trim().toUpperCase().replace(/USD[TC]$/, '')}`, color },
      { text: `$${formatPaneValue(notional)}`, color: String(settings?.notionalColor ?? NOTIONAL_COLOR) },
    ] : [],
  parameterHelp: 'Open contracts on Binance at the close of each bar, in coins and as notional value at the bar\'s closing price. The axis and the moving averages use coins. Notional value has its own scale, with its visible high and low on the right. Hide coins to move it to the axis. Binance keeps the last 30 days, so older bars are empty. Snapshots are at least five minutes apart, so the 1m chart moves in steps. The latest bar refreshes every 15 seconds.',
};
