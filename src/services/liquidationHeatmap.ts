/**
 * Estimated liquidation heatmap built from public futures data.
 *
 * Exchanges do not publish liquidation prices or resting stops. The model reads
 * rising open interest as new positions, spreads them over assumed leverage tiers,
 * and keeps each resulting liquidation level until price trades through it or
 * open interest falls.
 */

const HOUR = 3_600_000;
const FIVE_MINUTES = 300_000;
const POINTS = 500;
const BYBIT_PAGE = 200;
const MAINTENANCE_MARGIN = 0.005;
/** Assumed share of new positions at each leverage. No venue publishes the real mix. */
const LEVERAGE_TIERS = [
  { leverage: 100, share: 0.15 },
  { leverage: 50, share: 0.2 },
  { leverage: 25, share: 0.3 },
  { leverage: 10, share: 0.35 },
];
const ROW_RATIO = 1.00025;
const MAX_ROWS = 2000;
const ENTRY_SAMPLES = 8;

export interface LiquidationHeatmap {
  /** Start of each step in milliseconds, ascending. Steps are hourly, then five minutes. */
  times: number[];
  rows: number;
  /** Row r covers minPrice * rowRatio^r up to minPrice * rowRatio^(r + 1). */
  minPrice: number;
  rowRatio: number;
  /** Estimated USD notional, indexed by step * rows + row. */
  cells: Float32Array;
}

export interface FlowBar {
  time: number;
  duration: number;
  high: number;
  low: number;
  /** Taker buy share of volume, from 0 to 1. */
  buyShare: number;
}

/** One-sided open interest in coins, keyed by snapshot time in milliseconds. */
export type OpenInterest = Map<number, number>;

type Interval = { ms: number; binance: string; bybit: string; gate: string };
const INTERVALS: Interval[] = [
  { ms: HOUR, binance: '1h', bybit: '1h', gate: '1h' },
  { ms: FIVE_MINUTES, binance: '5m', bybit: '5min', gate: '5m' },
];

async function getJson(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`${new URL(url).hostname} HTTP ${response.status}`);
  return response.json();
}

function rowsOf<T>(value: unknown): T[] {
  if (!Array.isArray(value)) throw new Error('Unexpected futures data');
  return value;
}

function openInterest(points: [number, number][]): OpenInterest {
  return new Map(points.filter(([time, size]) => Number.isFinite(time) && Number.isFinite(size) && size > 0));
}

async function fetchBars(symbol: string, interval: Interval, signal: AbortSignal): Promise<FlowBar[]> {
  const rows = rowsOf<unknown[]>(await getJson(
    `https://fapi.binance.com/fapi/v1/klines?symbol=${symbol}&interval=${interval.binance}&limit=${POINTS}`, signal));
  return rows.map(row => {
    const volume = Number(row[5]);
    const buyShare = Number(row[9]) / volume;
    return {
      time: Number(row[0]), duration: interval.ms, high: Number(row[2]), low: Number(row[3]),
      buyShare: Number.isFinite(buyShare) ? Math.min(1, Math.max(0, buyShare)) : 0.5,
    };
  }).filter(bar => bar.low > 0 && bar.high >= bar.low);
}

type VenueLoader = (symbol: string, interval: Interval, signal: AbortSignal) => Promise<OpenInterest>;

const binanceOpenInterest: VenueLoader = async (symbol, interval, signal) => {
  const rows = rowsOf<{ timestamp: number; sumOpenInterest: string }>(await getJson(
    `https://fapi.binance.com/futures/data/openInterestHist?symbol=${symbol}&period=${interval.binance}&limit=${POINTS}`, signal));
  return openInterest(rows.map(row => [Number(row.timestamp), Number(row.sumOpenInterest)]));
};

const bybitOpenInterest: VenueLoader = async (symbol, interval, signal) => {
  const latest = Math.floor(Date.now() / interval.ms) * interval.ms;
  const pages = await Promise.all(Array.from({ length: Math.ceil(POINTS / BYBIT_PAGE) }, async (_, page) => {
    const endTime = latest - page * BYBIT_PAGE * interval.ms;
    const startTime = endTime - (BYBIT_PAGE - 1) * interval.ms;
    const body = await getJson(`https://api.bybit.com/v5/market/open-interest?category=linear&symbol=${symbol}`
      + `&intervalTime=${interval.bybit}&startTime=${startTime}&endTime=${endTime}&limit=${BYBIT_PAGE}`, signal);
    if (body?.retCode !== 0) throw new Error(`Bybit: ${body?.retMsg ?? 'data unavailable'}`);
    return rowsOf<{ timestamp: string; singleOpenInterest: string }>(body.result?.list);
  }));
  // openInterest counts both sides of each contract. singleOpenInterest matches Binance.
  return openInterest(pages.flat().map(row => [Number(row.timestamp), Number(row.singleOpenInterest)]));
};

const gateOpenInterest: VenueLoader = async (symbol, interval, signal) => {
  const contract = `${symbol.slice(0, -4)}_USDT`;
  const base = 'https://api.gateio.ws/api/v4/futures/usdt';
  const [details, stats] = await Promise.all([
    getJson(`${base}/contracts/${contract}`, signal),
    getJson(`${base}/contract_stats?contract=${contract}&interval=${interval.gate}&limit=${POINTS}`, signal),
  ]);
  const coinsPerContract = Number(details?.quanto_multiplier);
  const now = Date.now();
  // Gate stamps a bar's closing value with its opening time and counts both sides.
  return openInterest(rowsOf<{ time: number; open_interest: number }>(stats)
    .map(row => [row.time * 1000 + interval.ms, row.open_interest * coinsPerContract / 2] as [number, number])
    .filter(([time]) => time <= now));
};

const VENUES: [string, VenueLoader][] = [
  ['Binance', binanceOpenInterest], ['Bybit', bybitOpenInterest], ['Gate', gateOpenInterest],
];

/** Hourly history followed by five-minute steps, joined on an hour boundary. */
export function joinBars(hourly: FlowBar[], fine: FlowBar[]): FlowBar[] {
  if (!fine.length) return hourly;
  const join = Math.ceil(fine[0].time / HOUR) * HOUR;
  return [...hourly.filter(bar => bar.time < join), ...fine.filter(bar => bar.time >= join)];
}

/** Every venue supplies one open-interest map per step duration. */
export function buildLiquidationHeatmap(bars: FlowBar[], venues: Map<number, OpenInterest>[]): LiquidationHeatmap {
  if (!bars.length) throw new Error('No futures candles');
  const reach = 1 / Math.min(...LEVERAGE_TIERS.map(tier => tier.leverage));
  const minPrice = bars.reduce((low, bar) => Math.min(low, bar.low), Infinity) * (1 - reach);
  const maxPrice = bars.reduce((high, bar) => Math.max(high, bar.high), 0) * (1 + reach);
  const logRange = Math.log(maxPrice / minPrice);
  const logRow = Math.max(Math.log(ROW_RATIO), logRange / MAX_ROWS);
  const rows = Math.ceil(logRange / logRow) + 1;
  const rowAt = (price: number) => Math.floor(Math.log(price / minPrice) / logRow);
  const cells = new Float32Array(bars.length * rows);
  // Venues keep separate books so an outflow on one never closes positions on another.
  const books = venues.map(() => ({ longs: new Float64Array(rows), shorts: new Float64Array(rows) }));

  bars.forEach((bar, step) => {
    const lowRow = rowAt(bar.low);
    const highRow = rowAt(bar.high);
    venues.forEach((venue, index) => {
      const { longs, shorts } = books[index];
      const before = venue.get(bar.duration)?.get(bar.time);
      const after = venue.get(bar.duration)?.get(bar.time + bar.duration);
      if (before !== undefined && after !== undefined) {
        if (after < before) {
          for (let row = 0; row < rows; row++) {
            longs[row] *= after / before;
            shorts[row] *= after / before;
          }
        }
        const opened = Math.max(0, after - before) / ENTRY_SAMPLES;
        for (let sample = 0; opened > 0 && sample < ENTRY_SAMPLES; sample++) {
          const entry = bar.low + (bar.high - bar.low) * (sample + 0.5) / ENTRY_SAMPLES;
          for (const { leverage, share } of LEVERAGE_TIERS) {
            const distance = 1 / leverage - MAINTENANCE_MARGIN;
            const notional = opened * entry * share;
            // The taker side is treated as the leveraged, directional side.
            longs[rowAt(entry * (1 - distance))] += notional * bar.buyShare;
            shorts[rowAt(entry * (1 + distance))] += notional * (1 - bar.buyShare);
          }
        }
      }
      // Trading through a level liquidates it: longs above the low, shorts below the high.
      longs.fill(0, lowRow);
      shorts.fill(0, 0, highRow + 1);
      const offset = step * rows;
      for (let row = 0; row < rows; row++) cells[offset + row] += longs[row] + shorts[row];
    });
  });
  return { times: bars.map(bar => bar.time), rows, minPrice, rowRatio: Math.exp(logRow), cells };
}

export async function loadLiquidationHeatmap(symbol: string, signal: AbortSignal) {
  const [candles, results] = await Promise.all([
    Promise.all(INTERVALS.map(interval => fetchBars(symbol, interval, signal))),
    Promise.allSettled(VENUES.map(async ([name, load]) => {
      const series = await Promise.all(INTERVALS.map(interval => load(symbol, interval, signal)));
      if (series.every(points => points.size < 2)) throw new Error(`No ${name} open interest`);
      return { name, series: new Map(INTERVALS.map((interval, index) => [interval.ms, series[index]])) };
    })),
  ]);
  const venues = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
  if (!venues.length) throw new Error('No open interest history');
  return {
    heatmap: buildLiquidationHeatmap(joinBars(candles[0], candles[1]), venues.map(venue => venue.series)),
    venues: venues.map(venue => venue.name),
  };
}
