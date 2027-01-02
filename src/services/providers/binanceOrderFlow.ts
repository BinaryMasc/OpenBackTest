import { BinanceService } from './binance';
import type { OrderFlowSource, Trade } from '../orderFlow';

const PAGE = 1000;
/** Each page costs 20 of the 2,400 request weight Binance allows per minute. */
const BACKFILL_PAGES = 200;
const FAST_PAGES = 30;
const SLOW_PAUSE_MS = 1200;
const BACKFILL_MS = 12 * 3_600_000;
const PAGE_PAUSE_MS = 200;
const FLUSH_MS = 200;
const RECONNECT_MS = 3000;

/** a: id, p: price, q: size, T: time, m: whether the buyer was the maker. */
interface AggregateTrade { a: number; p: string; q: string; T: number; m: boolean }

const toTrade = ({ p, q, T, m }: AggregateTrade): Trade =>
  ({ time: T, price: Number(p), size: Number(q), side: m ? 'sell' : 'buy' });

function pause(ms: number, signal: AbortSignal) {
  return new Promise<void>(resolve => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done);
  });
}

async function fetchPage(symbol: string, signal: AbortSignal, fromId?: number): Promise<AggregateTrade[]> {
  const params = new URLSearchParams({ symbol, limit: String(PAGE) });
  if (fromId !== undefined) params.set('fromId', String(fromId));
  const response = await fetch(`https://fapi.binance.com/fapi/v1/aggTrades?${params}`, { signal });
  if (!response.ok) throw new Error(`Binance trades HTTP ${response.status}`);
  const page = await response.json();
  if (!Array.isArray(page)) throw new Error('Unexpected Binance trades');
  return page;
}

export const binanceOrderFlow: OrderFlowSource = {
  id: 'binance-futures',
  name: 'Binance Futures',
  measure: { unit: 'USD', of: ({ price, size }) => price * size },
  supports: ({ sourceId, symbol }) => sourceId === BinanceService.id && symbol.length > 0,

  start({ symbol }, _connection, { onTrades, onStatus }, signal) {
    // The newest delivered id. Live trades wait in the queue until REST has caught up to them.
    let lastId: number | undefined;
    let caughtUp = false;
    let queue: AggregateTrade[] = [];

    const flush = () => {
      if (!caughtUp || !queue.length) return;
      const fresh = queue.filter(trade => trade.a > lastId!);
      queue = [];
      if (!fresh.length) return;
      lastId = fresh[fresh.length - 1].a;
      onTrades(fresh.map(toTrade));
    };

    const backfill = async (firstId: number) => {
      const oldest = Date.now() - BACKFILL_MS;
      for (let page = 1; page < BACKFILL_PAGES && firstId > 1; page++) {
        // Fill the screen quickly, then leave most of the request limit to the charts.
        await pause(page < FAST_PAGES ? PAGE_PAUSE_MS : SLOW_PAUSE_MS, signal);
        if (signal.aborted) return;
        const before = firstId;
        const trades = (await fetchPage(symbol, signal, Math.max(1, before - PAGE))).filter(trade => trade.a < before);
        if (!trades.length) return;
        onTrades(trades.map(toTrade));
        firstId = trades[0].a;
        if (trades[0].T < oldest) return;
      }
    };

    const catchUp = async (session: AbortSignal) => {
      if (lastId === undefined) {
        const latest = await fetchPage(symbol, session);
        if (session.aborted) return;
        lastId = latest.at(-1)?.a ?? 0;
        onTrades(latest.map(toTrade));
        // Older history is optional. A rate limit only shortens it.
        if (latest.length) void backfill(latest[0].a).catch(() => undefined);
      } else {
        // Page forward after a disconnect so the book has no hole.
        for (let full = true; full;) {
          const missed = await fetchPage(symbol, session, lastId + 1);
          if (session.aborted) return;
          full = missed.length === PAGE;
          if (missed.length) {
            lastId = missed[missed.length - 1].a;
            onTrades(missed.map(toTrade));
          }
          if (full) await pause(PAGE_PAUSE_MS, session);
        }
      }
      caughtUp = true;
      onStatus('Live');
      flush();
    };

    /** Runs one socket session and resolves when it ends. */
    const connect = () => new Promise<void>(resolve => {
      const session = new AbortController();
      const socket = new WebSocket(`wss://fstream.binance.com/market/ws/${symbol.toLowerCase()}@aggTrade`);
      const timer = setInterval(flush, FLUSH_MS);
      const end = () => {
        if (session.signal.aborted) return;
        flush();
        session.abort();
        clearInterval(timer);
        signal.removeEventListener('abort', end);
        caughtUp = false;
        queue = [];
        socket.close();
        resolve();
      };
      signal.addEventListener('abort', end);
      socket.onmessage = event => { queue.push(JSON.parse(String(event.data)) as AggregateTrade); };
      // Listen first, then read history, so no trade falls between the two.
      socket.onopen = () => { catchUp(session.signal).catch(end); };
      socket.onerror = end;
      socket.onclose = end;
    });

    void (async () => {
      while (!signal.aborted) {
        await connect();
        if (signal.aborted) return;
        onStatus('Reconnecting…');
        await pause(RECONNECT_MS, signal);
      }
    })();
  },
};
