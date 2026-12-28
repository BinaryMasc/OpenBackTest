import type { IndicatorSeries, IndicatorTemplate } from 'klinecharts';

export interface AnchoredVwapValue {
  value: number | null;
}

/** End of a range that keeps extending to the latest bar. Finite, so it survives JSON and range sorting. */
export const OPEN_RANGE_END = Number.MAX_SAFE_INTEGER;

/** The selected range is supplied as [startTimestamp, endTimestamp]. */
export const ANCHORED_VWAP_DEFAULT_PARAMS = [] as const;

function getTimestampRange(dataList: { timestamp: number }[], params: unknown[]): [number, number] {
  if (params.length >= 2) {
    const first = Number(params[0]);
    const second = Number(params[1]);
    if (Number.isFinite(first) && Number.isFinite(second)) return [Math.min(first, second), Math.max(first, second)];
  }

  // Keep old chart sessions readable. The previous implementation stored a
  // single lookback count, so interpret it as a range ending at the last bar.
  const anchorBars = Math.max(0, Math.floor(Number(params[0]) || 0));
  const end = dataList[dataList.length - 1]?.timestamp ?? 0;
  const startIndex = anchorBars > 0 ? Math.max(0, dataList.length - anchorBars) : 0;
  return [dataList[startIndex]?.timestamp ?? end, end];
}

/** Shortest gap between the latest bars, so a session break does not count as the interval. */
function getBarInterval(dataList: { timestamp: number }[]): number {
  let interval = Infinity;
  for (let index = Math.max(1, dataList.length - 5); index < dataList.length; index += 1) {
    interval = Math.min(interval, dataList[index].timestamp - dataList[index - 1].timestamp);
  }
  return Number.isFinite(interval) ? interval : 0;
}

/** Index of the last bar that opened at or before `timestamp`, or -1. */
function findBarIndex(dataList: { timestamp: number }[], timestamp: number): number {
  let low = 0;
  let high = dataList.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (dataList[middle].timestamp <= timestamp) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

/**
 * Inclusive bar range. It starts at the bar that contains the anchor, so the
 * anchor stays in place on higher timeframes. The range is empty (end < start)
 * while playback has not reached the anchor yet.
 */
function getIndexRange(dataList: { timestamp: number }[], params: unknown[]): [number, number] {
  const [startTimestamp, endTimestamp] = getTimestampRange(dataList, params);
  const last = dataList.length - 1;
  if (last < 0) return [0, -1];
  const lastTimestamp = dataList[last].timestamp;
  if (startTimestamp > lastTimestamp && startTimestamp >= lastTimestamp + getBarInterval(dataList)) {
    return [last + 1, last];
  }
  const start = Math.max(0, findBarIndex(dataList, startTimestamp));
  return [start, Math.max(start, findBarIndex(dataList, endTimestamp))];
}

/** VWAP recalculated from the range selected by its chart overlay. */
export const ANCHORED_VWAP_INDICATOR: IndicatorTemplate<AnchoredVwapValue> = {
  name: 'AVWAP',
  shortName: 'AVWAP',
  series: 'normal' as IndicatorSeries,
  calcParams: [...ANCHORED_VWAP_DEFAULT_PARAMS],
  shouldOhlc: false,
  precision: 4,
  figures: [{ key: 'value', title: 'AVWAP: ', type: 'line' }],
  calc: (dataList, indicator) => {
    const [anchorIndex, endIndex] = getIndexRange(dataList, indicator.calcParams);
    const result: AnchoredVwapValue[] = dataList.map(() => ({ value: null }));
    let weightedPrice = 0;
    let totalVolume = 0;

    for (let index = anchorIndex; index <= endIndex; index += 1) {
      const candle = dataList[index];
      const volume = Number(candle.volume) || 0;
      if (volume <= 0) {
        result[index] = { value: totalVolume > 0 ? weightedPrice / totalVolume : null };
        continue;
      }
      const typicalPrice = (candle.high + candle.low + candle.close) / 3;
      weightedPrice += typicalPrice * volume;
      totalVolume += volume;
      result[index] = { value: weightedPrice / totalVolume };
    }
    return result;
  },
};

export { getIndexRange, getTimestampRange };
