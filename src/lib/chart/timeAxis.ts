import { registerXAxis, utils, type AxisTick, type Chart } from 'klinecharts';
import { CANDLE_PANE_ID } from './constants';

export const X_AXIS_PANE_ID = 'x_axis_pane';

type FormatDate = (timestamp: number, pattern: string) => string;

export interface TimeAxisTickOptions {
  /** Timestamps (ms) of the loaded bars, oldest first. */
  timestamps: readonly number[];
  /** First visible bar index; may be negative when scrolled past the start. */
  realFrom: number;
  /** Exclusive end of the visible bar indices, including the empty area after the last bar. */
  realTo: number;
  barSpace: number;
  /** Bar duration used to extrapolate timestamps after the last bar. */
  intervalMs: number;
  /** Width of the axis; ticks outside it are dropped. */
  width: number;
  /** Minimum horizontal space for one label. */
  labelWidth: number;
  toPixel: (dataIndex: number) => number;
  formatDate: FormatDate;
}

/** KlineCharts' tick interval rounding: 1, 2, 3, 4, 5, 6, 7, 8, 9 or 10 times a power of ten. */
function nice(value: number): number {
  const exponent = Math.floor(Math.log10(value));
  const exp10 = 10 ** exponent;
  const fraction = value / exp10;
  return Math.min(Math.round(fraction), 10) * exp10;
}

/** The bar interval, falling back to the spacing of the last two bars. */
function resolveInterval(timestamps: readonly number[], intervalMs: number): number {
  if (intervalMs > 0) return intervalMs;
  const count = timestamps.length;
  return count > 1 ? Math.max(1, timestamps[count - 1] - timestamps[count - 2]) : 60_000;
}

/** Returns a bar timestamp, extrapolating bars that have not formed yet. */
export function timestampAtIndex(timestamps: readonly number[], index: number, intervalMs: number): number | null {
  const count = timestamps.length;
  if (count === 0 || index < 0) return null;
  if (index < count) return timestamps[index];
  return timestamps[count - 1] + (index - count + 1) * resolveInterval(timestamps, intervalMs);
}

/** Last bar that opened at or before a timestamp, which is where the overlay draws it. */
export function findDataIndex(dataList: { timestamp: number }[], timestamp: number): number {
  const next = dataList.findIndex(data => data.timestamp > timestamp);
  return next < 0 ? dataList.length - 1 : Math.max(0, next - 1);
}

/** Labels a tick with the coarsest unit that changed since the previous tick. */
function changedUnitLabel(formatDate: FormatDate, timestamp: number, previous: number): string | null {
  for (const pattern of ['YYYY', 'YYYY-MM', 'MM-DD']) {
    const text = formatDate(timestamp, pattern);
    if (text !== formatDate(previous, pattern)) return text;
  }
  return null;
}

/**
 * Builds x-axis ticks across the whole visible width. KlineCharts stops at the
 * last loaded bar; this continues with extrapolated dates in the right margin.
 */
export function buildTimeAxisTicks(options: TimeAxisTickOptions): AxisTick[] {
  const { timestamps, realTo, barSpace, intervalMs, width, labelWidth, toPixel, formatDate } = options;
  if (timestamps.length === 0 || !(barSpace > 0)) return [];

  const from = Math.max(0, Math.floor(options.realFrom));
  const to = Math.max(from, Math.ceil(realTo));
  const range = to - from;
  if (range <= 0) return [];

  let step = Math.max(1, Math.round(nice(range / 8)));
  const stepWidth = step * barSpace;
  if (stepWidth < labelWidth) step *= Math.ceil(labelWidth / stepWidth);

  const ticks: AxisTick[] = [];
  let previous: number | null = null;
  for (let index = Math.ceil(from / step) * step; index <= to; index += step) {
    const timestamp = timestampAtIndex(timestamps, index, intervalMs);
    if (timestamp === null) continue;
    const coord = toPixel(index);
    if (coord < 0 || coord > width) continue;
    const text = previous === null
      ? formatDate(timestamp, 'HH:mm')
      : changedUnitLabel(formatDate, timestamp, previous) ?? formatDate(timestamp, 'HH:mm');
    ticks.push({ text, coord, value: timestamp });
    previous = timestamp;
  }

  if (ticks.length === 1) {
    ticks[0].text = formatDate(Number(ticks[0].value), 'YYYY-MM-DD HH:mm');
  } else if (ticks.length > 1) {
    const first = Number(ticks[0].value);
    const third = ticks[2]?.text;
    if (third === undefined) {
      ticks[0].text = changedUnitLabel(formatDate, first, Number(ticks[1].value)) ?? ticks[0].text;
    } else if (/^\d{2}-\d{2}$/.test(third)) {
      ticks[0].text = formatDate(first, 'MM-DD');
    } else if (/^\d{4}-\d{2}$/.test(third)) {
      ticks[0].text = formatDate(first, 'YYYY-MM');
    } else if (/^\d{4}$/.test(third)) {
      ticks[0].text = formatDate(first, 'YYYY');
    }
  }
  return ticks;
}

const dateTimeFormats = new Map<string, Intl.DateTimeFormat>();

/** Matches the formatter KlineCharts builds for its own time labels. */
function getDateTimeFormat(timezone: string): Intl.DateTimeFormat {
  let format = dateTimeFormats.get(timezone);
  if (!format) {
    const options: Intl.DateTimeFormatOptions = {
      hour12: false, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    };
    try {
      format = new Intl.DateTimeFormat('en', timezone ? { ...options, timeZone: timezone } : options);
    } catch {
      format = new Intl.DateTimeFormat('en', options);
    }
    dateTimeFormats.set(timezone, format);
  }
  return format;
}

export interface TimeAxisContext {
  chart: Chart | null;
  intervalMs: number;
}

const contexts = new Map<string, () => TimeAxisContext>();

/** Ticks for the chart's current viewport, or null to keep KlineCharts' own ticks. */
export function createChartTimeTicks(chart: Chart, intervalMs: number, width: number): AxisTick[] | null {
  const dataList = chart.getDataList();
  if (dataList.length === 0) return null;
  const { realFrom, realTo } = chart.getVisibleRange();
  const tickText = chart.getStyles().xAxis.tickText;
  const dateTimeFormat = getDateTimeFormat(chart.getTimezone());
  return buildTimeAxisTicks({
    timestamps: dataList.map(bar => bar.timestamp),
    realFrom,
    realTo,
    barSpace: chart.getBarSpace(),
    intervalMs,
    width,
    labelWidth: utils.calcTextWidth('00-00 00:00', tickText.size, tickText.weight, tickText.family),
    toPixel: dataIndex => {
      const pixel = chart.convertToPixel({ dataIndex }, { paneId: CANDLE_PANE_ID });
      return (Array.isArray(pixel) ? pixel[0]?.x : pixel?.x) ?? Number.NaN;
    },
    formatDate: (timestamp, pattern) => utils.formatDate(dateTimeFormat, timestamp, pattern),
  });
}

/**
 * Registers an x-axis for one chart that keeps labelling dates after the last
 * bar. Returns the axis name to pass to the x-axis pane options.
 */
export function registerFutureTimeAxis(chartId: string, getContext: () => TimeAxisContext): string {
  const name = `future_time_${chartId}`;
  contexts.set(name, getContext);
  registerXAxis({
    name,
    createTicks: ({ defaultTicks, bounding }) => {
      const context = contexts.get(name)?.();
      if (!context?.chart) return defaultTicks;
      try {
        return createChartTimeTicks(context.chart, context.intervalMs, bounding.width) ?? defaultTicks;
      } catch {
        return defaultTicks;
      }
    },
  });
  return name;
}

export function unregisterFutureTimeAxis(name: string): void {
  contexts.delete(name);
}
