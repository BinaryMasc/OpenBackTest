import type { IndicatorLevel, LevelSnapshot } from './indicatorLevels';
import { loadLiquidationHeatmap } from './liquidationHeatmap';
import { indexPrice } from './providers/okx';

const MILLION = 1_000_000;
export const DEFAULT_STOP_THRESHOLD_MILLIONS = 10;
const millions = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });

interface StopBucket {
  px: number;
  top: number;
  stopBuyUsd: number;
  stopSellUsd: number;
}

interface StopMap {
  coin: string;
  buckets: StopBucket[];
  updatedAt: string | null;
}

const CACHE_MS = 3_600_000;
const FALLBACK_MS = 24 * CACHE_MS;
const CACHE_PREFIX = 'openbacktest-stop-map:';
const BLOCKED_KEY = 'openbacktest-stop-map-blocked-until';
const DAILY_LIMIT_MESSAGE = 'Blockmetric free daily limit reached, resets at 00:00 UTC';

// Storage can be missing, full or blocked. The feed still works without it.
function readStorage<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Continue without a cache.
  }
}

export function isUsdtPair(symbol: string) {
  return /^[A-Z0-9]+USDT$/.test(symbol);
}

async function requestStopMap(coin: string, signal: AbortSignal): Promise<StopMap> {
  const response = await fetch(`https://api.blockmetric.io/v1/whales/stops?coin=${encodeURIComponent(coin)}`, {
    headers: { 'X-Blockmetric-Access': 'public' }, signal,
  });
  if (response.status === 401) {
    // Keyless requests get 401 once the daily trial is used up.
    writeStorage(BLOCKED_KEY, new Date().setUTCHours(24, 0, 0, 0));
    throw new Error(DAILY_LIMIT_MESSAGE);
  }
  if (!response.ok) throw new Error(`Blockmetric HTTP ${response.status}`);
  const result = await response.json();
  const map = result?.data?.map;
  if (!map || map.coin !== coin || !Array.isArray(map.buckets)) {
    throw new Error(`No Hyperliquid stop map for ${coin}`);
  }
  return map;
}

/**
 * Keyless access allows 25 requests a day per IP address. Share one map per coin
 * across reloads and tabs for an hour, and keep it as a dated fallback for a day.
 */
async function fetchStopMap(coin: string, signal: AbortSignal): Promise<StopMap> {
  const key = CACHE_PREFIX + coin;
  const cached = readStorage<{ map: StopMap; fetchedAt: number }>(key);
  const age = cached ? Date.now() - cached.fetchedAt : Infinity;
  if (cached && age < CACHE_MS) return cached.map;
  try {
    if (Date.now() < (readStorage<number>(BLOCKED_KEY) ?? 0)) throw new Error(DAILY_LIMIT_MESSAGE);
    const map = await requestStopMap(coin, signal);
    writeStorage(key, { map, fetchedAt: Date.now() });
    return map;
  } catch (error) {
    if (cached && age < FALLBACK_MS && !signal.aborted) return cached.map;
    throw error;
  }
}

async function loadReportedStops(symbol: string, signal: AbortSignal): Promise<LevelSnapshot> {
  const coin = symbol.slice(0, -4);
  const [map, usdPerUsdt] = await Promise.all([fetchStopMap(coin, signal), indexPrice('USDT-USD', signal)]);
  const levels: IndicatorLevel[] = [];
  for (const { px, top, stopBuyUsd, stopSellUsd } of map.buckets) {
    if (!Number.isFinite(px) || !Number.isFinite(top) || px <= 0 || top <= px) continue;
    const price = Number(((px + (top - px) / 2) / usdPerUsdt).toPrecision(8));
    for (const side of ['Buy', 'Sell'] as const) {
      const amount = side === 'Buy' ? stopBuyUsd : stopSellUsd;
      if (!Number.isFinite(amount) || amount <= 0) continue;
      const notional = amount < MILLION ? dollars.format(amount) : `$${millions.format(amount / MILLION)}M`;
      levels.push({
        price, label: `${side} stops ${notional}`,
        notionalUsd: amount,
        colorKey: side === 'Sell' ? 'sellColor' : undefined,
      });
    }
  }
  const updated = Date.parse(map.updatedAt ?? '');
  const asOf = Number.isFinite(updated) ? new Date(updated).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : 'Time unavailable';
  return {
    levels, message: `Hyperliquid tracked wallets · ${asOf}`,
    attribution: { text: 'Data by Blockmetric', url: 'https://blockmetric.io/' },
  };
}

/** Combine the estimated heatmap with reported stops. Either source works without the other. */
export async function loadStopLiquidity(symbol: string, signal: AbortSignal): Promise<LevelSnapshot> {
  if (!isUsdtPair(symbol)) throw new Error('Stop liquidity requires a USDT pair');
  const [estimate, stops] = await Promise.allSettled([
    loadLiquidationHeatmap(symbol, signal), loadReportedStops(symbol, signal),
  ]);
  const reason = (result: PromiseRejectedResult) => result.reason instanceof Error ? result.reason.message : 'Request failed';
  if (estimate.status === 'rejected' && stops.status === 'rejected') {
    throw new Error(`${reason(estimate)} · ${reason(stops)}`);
  }
  const heatmapStatus = estimate.status === 'fulfilled'
    ? `Heatmap estimated from ${estimate.value.venues.join(' + ')}` : `Heatmap unavailable: ${reason(estimate)}`;
  const stopStatus = stops.status === 'fulfilled' ? stops.value.message : `Stops unavailable: ${reason(stops)}`;
  return {
    levels: stops.status === 'fulfilled' ? stops.value.levels : [],
    heatmap: estimate.status === 'fulfilled' ? estimate.value.heatmap : undefined,
    message: `${heatmapStatus} · ${stopStatus}`,
    attribution: stops.status === 'fulfilled' ? stops.value.attribution : undefined,
  };
}
