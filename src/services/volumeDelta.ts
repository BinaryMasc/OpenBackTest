import type { Candle, Timeframe } from '../types';
import { BinanceService } from './providers/binance';
import type { SeriesFeed, SeriesPoint } from './indicatorSeries';

/** Five full Binance pages. Older bars are drawn without wicks. */
const MAX_CANDLES = 7500;

/** Finer candles that show how delta moved inside each bar. Binance futures has none below one minute. */
const INTRABAR: Partial<Record<Timeframe, { interval: string; ms: number }>> = {
  '5m': { interval: '1m', ms: 60_000 },
  '15m': { interval: '1m', ms: 60_000 },
  '1h': { interval: '5m', ms: 300_000 },
  '4h': { interval: '30m', ms: 1_800_000 },
  '1d': { interval: '2h', ms: 7_200_000 },
  '1w': { interval: '12h', ms: 43_200_000 },
};

/** Volume bought minus volume sold by aggressive orders, or undefined when the feed does not split volume. */
export function volumeDelta({ volume = 0, takerBuyVolume }: Partial<Pick<Candle, 'volume' | 'takerBuyVolume'>>) {
  // Flat candles that fill a gap in the feed have no volume to split.
  if (takerBuyVolume === undefined) return volume === 0 ? 0 : undefined;
  return 2 * takerBuyVolume - volume;
}

/** Delta of the finer candles inside each chart bar. */
export const intrabarDeltaFeed: SeriesFeed = {
  refreshMs: 15_000,
  open: ({ symbol, timeframe, from }) => {
    const intrabar = INTRABAR[timeframe];
    let points: SeriesPoint[] = [];

    return async signal => {
      if (!intrabar) return { points, message: 'Live · No wicks on 1m' };
      const since = points.at(-1)?.time ?? from;
      const limit = Math.min(MAX_CANDLES, Math.max(1, Math.ceil((Date.now() - since) / intrabar.ms) + 1));
      const candles = await BinanceService.fetchHistoricalKlines(symbol, intrabar.interval, limit, signal);
      const fresh = candles.map(candle => ({ time: candle.time * 1000, value: volumeDelta(candle) ?? 0 }));
      if (fresh.length) points = [...points.filter(point => point.time < fresh[0].time), ...fresh];
      return { points, message: 'Live' };
    };
  },
};
