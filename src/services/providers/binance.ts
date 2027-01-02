import { TIMEFRAME_SECONDS, type Candle, type MarketSymbol, type Timeframe } from '../../types';
import type { MarketDataConnection, MarketDataSource } from '../marketData';
import { fetchCoinNames, getContractName, type NamedContract } from './binanceNames';

const SOURCE_ID = 'binance';
const SOURCE_NAME = 'Binance Futures';

export const BINANCE_HISTORY_LIMITS = [100, 500, 1000, 1500, 5000, 10000];

export function getDefaultBinanceHistoryLimit(timeframe: Timeframe): number {
  return timeframe === '1m' ? 10000 : 500;
}

/** About a week of minutes. */
const MAX_MISSED_CANDLES = 10_000;

interface BinanceExchangeInfo {
  symbols: Array<NamedContract & {
    contractType: string;
    status: string;
  }>;
}

/** Index 9 is the volume bought by takers. */
type BinanceKline = [number, string, string, string, string, string, number?, string?, number?, string?, ...unknown[]];

const createBinanceConnection = (contracts: NamedContract[] = []): MarketDataConnection => ({
  sourceId: SOURCE_ID,
  sourceName: SOURCE_NAME,

  listSymbols: async (): Promise<MarketSymbol[]> => {
    contracts = await BinanceService.fetchFuturesContracts();
    return contracts.map(contract => ({
      symbol: contract.symbol,
      displayName: getContractName(contract),
      assetType: 'crypto-perpetual'
    }));
  },

  fetchSymbolNames: async () => {
    const coinNames = await fetchCoinNames();
    return new Map(contracts.flatMap(contract => {
      const name = getContractName(contract, coinNames);
      return name ? [[contract.symbol, name] as const] : [];
    }));
  },

  fetchHistoricalCandles: (symbol, interval = '1m', limit = 1000, signal) =>
    BinanceService.fetchHistoricalKlines(symbol, interval, limit, signal),

  subscribeCandles: (symbol, interval, onCandle) =>
    BinanceService.startLiveCandlePolling(symbol, interval, onCandle),

  close: () => {
    // Binance REST polling has no connection-level resources. The individual
    // subscription returned by subscribeCandles owns its timer.
  }
});

export const BinanceService: MarketDataSource & {
  fetchFuturesContracts: () => Promise<NamedContract[]>;
  fetchHistoricalKlines: (symbol: string, interval?: string, limit?: number, signal?: AbortSignal) => Promise<Candle[]>;
  startLiveCandlePolling: (
    symbol: string,
    interval: string,
    onCandle: (candle: Candle) => void
  ) => { close: () => void };
} = {
  id: SOURCE_ID,
  name: SOURCE_NAME,

  connect: async () => createBinanceConnection(),

  /**
   * Fetches the perpetual futures contracts trading on Binance
   */
  async fetchFuturesContracts(): Promise<NamedContract[]> {
    const response = await fetch('https://fapi.binance.com/fapi/v1/exchangeInfo');
    const data = await response.json() as BinanceExchangeInfo;
    return data.symbols
      .filter(s => (s.contractType === 'PERPETUAL' || s.contractType === 'TRADIFI_PERPETUAL') && s.status === 'TRADING');
  },

  /**
   * Fetches historical klines for a given symbol and interval
   * Will paginate backwards automatically if limit > 1500
   */
  async fetchHistoricalKlines(symbol: string, interval = '1m', limit = 1000, signal?: AbortSignal): Promise<Candle[]> {
    let allCandles: Candle[] = [];
    let endTime: number | undefined = undefined;
    const maxBatch = 1500; // Binance Futures max limit per request
    
    while (allCandles.length < limit) {
      const currentLimit = Math.min(limit - allCandles.length, maxBatch);
      const params = new URLSearchParams({ symbol, interval, limit: String(currentLimit) });
      if (endTime !== undefined) params.set('endTime', String(endTime));

      const response = await fetch(`https://fapi.binance.com/fapi/v1/klines?${params}`, { signal });
      if (!response.ok) throw new Error(`Binance could not load ${interval} candles (HTTP ${response.status})`);

      const data = await response.json() as BinanceKline[];
      if (!Array.isArray(data)) throw new Error(`Binance returned invalid ${interval} candle data`);
      if (data.length === 0) break;
      
      const parsed = data.map(d => ({
        time: Math.floor(d[0] / 1000),
        open: parseFloat(d[1]),
        high: parseFloat(d[2]),
        low: parseFloat(d[3]),
        close: parseFloat(d[4]),
        volume: parseFloat(d[5]),
        ...(d[9] !== undefined && { takerBuyVolume: parseFloat(d[9]) }),
      }));
      
      allCandles = [...parsed, ...allCandles];
      endTime = data[0][0] - 1; // Start next batch just before the oldest candle in this batch
      
      if (data.length < currentLimit) break; // Exhausted available history
    }
    
    return allCandles;
  },

  /**
   * Starts polling for live candles using the REST API. After an outage or a
   * suspended computer, it delivers the candles missed since the last poll first.
   * Returns an object with a close() method to stop polling
   */
  startLiveCandlePolling(symbol: string, interval: string = '1m', onCandle: (candle: Candle) => void): { close: () => void } {
    const controller = new AbortController();
    const seconds = TIMEFRAME_SECONDS[interval as Timeframe];
    let lastTime: number | undefined;
    let isPolling = false;
    const pollInterval = setInterval(async () => {
      if (isPolling) return;
      isPolling = true;
      try {
        let candles = await this.fetchHistoricalKlines(symbol, interval, 2, controller.signal);
        const latest = candles.at(-1);
        if (latest && lastTime !== undefined && candles[0].time > lastTime + seconds) {
          const missed = Math.min(MAX_MISSED_CANDLES, Math.ceil((latest.time - lastTime) / seconds) + 1);
          candles = await this.fetchHistoricalKlines(symbol, interval, missed, controller.signal);
        }
        if (controller.signal.aborted) return;
        candles.forEach(onCandle);
        lastTime = candles.at(-1)?.time ?? lastTime;
      } catch (err) {
        if (!controller.signal.aborted) console.error('Failed to poll live candle', err);
      } finally {
        isPolling = false;
      }
    }, 1500); // Poll every 1.5 seconds

    return {
      close: () => {
        clearInterval(pollInterval);
        controller.abort();
      }
    };
  }
};
