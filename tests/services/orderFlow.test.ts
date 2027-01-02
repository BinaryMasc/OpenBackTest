import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OrderFlowSink, OrderFlowSource, Trade } from '../../src/services/orderFlow';
import { OrderFlowBook } from '../../src/services/orderFlowBook';
import { binanceOrderFlow } from '../../src/services/providers/binanceOrderFlow';
import { findOrderFlowSource, registerOrderFlowSource, subscribeOrderFlow } from '../../src/services/orderFlowRegistry';
import type { MarketDataConnection } from '../../src/services/marketData';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const usd: OrderFlowSource['measure'] = { unit: 'USD', of: ({ price, size }) => price * size };
const trade = (time: number, price: number, size: number, side: Trade['side'] = 'buy'): Trade => ({ time, price, size, side });

describe('OrderFlowBook', () => {
  it('builds rows for any candle span and infers the tick from traded prices', () => {
    const book = new OrderFlowBook(usd);
    // Batches arrive newest first during backfill.
    book.add([trade(120_000, 100.5, 4), trade(130_000, 101, 1, 'sell')]);
    book.add([trade(60_000, 100.25, 2), trade(61_000, 100.25, 3, 'sell')]);
    expect(book.tick).toBe(0.25);
    expect(book.from).toBe(60_000);
    expect([...book.footprint(60_000, 120_000, 0.25)]).toEqual([[401, { buy: 2, sell: 3 }]]);
    expect([...book.footprint(0, 300_000, 1)].sort()).toEqual([[100, { buy: 6, sell: 3 }], [101, { buy: 0, sell: 1 }]]);
  });

  it('keeps prices on a row boundary in their own row despite float error', () => {
    const book = new OrderFlowBook(usd);
    book.add([trade(1, 0.3, 1), trade(2, 0.7, 1), trade(3, 0.1, 1)]);
    expect([...book.footprint(0, 60_000, 0.1).keys()].sort()).toEqual([1, 3, 7]);
  });

  it('combines the fills of a sweep into one order at the average price', () => {
    const book = new OrderFlowBook(usd);
    book.add([trade(5, 100, 1), trade(5, 102, 3), trade(5, 100, 1, 'sell'), trade(6, 100, 1)]);
    const orders = book.orders(0, 60_000);
    expect(orders).toHaveLength(3);
    expect(orders[0]).toMatchObject({ price: 101.5, size: 4, value: 406, side: 'buy' });
  });

  it('keeps the largest orders of a busy minute', () => {
    const book = new OrderFlowBook(usd);
    book.add(Array.from({ length: 1000 }, (_, i) => trade(i + 1, 1, i === 3 ? 5000 : i + 1)));
    const values = book.orders(0, 60_000).map(order => order.value);
    expect(values).toContain(5000);
    expect(values.length).toBeLessThan(100);
  });
});

class TradeSocket {
  static instances: TradeSocket[] = [];
  onopen?: () => void;
  onmessage?: (event: { data: string }) => void;
  onclose?: () => void;
  close = vi.fn();
  url: string;
  constructor(url: string) { this.url = url; TradeSocket.instances.push(this); }
  trade(id: number) { this.onmessage?.({ data: JSON.stringify(raw(id)) }); }
}
const raw = (id: number) => ({ a: id, p: String(id), q: '1', T: Date.now() - 1000, m: id % 2 === 0 });

it('delivers each Binance trade once across backfill, live updates, and reconnects', async () => {
  TradeSocket.instances = [];
  let newest = 1500;
  vi.stubGlobal('WebSocket', TradeSocket);
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const from = new URL(input).searchParams.get('fromId');
    const first = from ? Number(from) : newest - 999;
    return Response.json(Array.from({ length: Math.max(0, Math.min(1000, newest - first + 1)) }, (_, i) => raw(first + i)));
  }));
  const received: Trade[] = [];
  const onStatus = vi.fn();
  const sink: OrderFlowSink = { onTrades: trades => received.push(...trades), onStatus };
  const controller = new AbortController();
  binanceOrderFlow.start({ sourceId: 'binance', symbol: 'BTCUSDT' }, null, sink, controller.signal);
  const [socket] = TradeSocket.instances;
  expect(socket.url).toContain('btcusdt@aggTrade');
  socket.onopen?.();
  // These arrive before history: one overlaps the REST page and one is new.
  socket.trade(1500);
  socket.trade(1501);
  await vi.advanceTimersByTimeAsync(2000);
  expect(onStatus).toHaveBeenLastCalledWith('Live');

  newest = 2600;
  socket.onclose?.();
  await vi.advanceTimersByTimeAsync(0);
  expect(onStatus).toHaveBeenLastCalledWith('Reconnecting…');
  await vi.advanceTimersByTimeAsync(3000);
  TradeSocket.instances[1].onopen?.();
  await vi.advanceTimersByTimeAsync(1000);
  const ids = received.map(item => item.price).sort((a, b) => a - b);
  expect(ids).toEqual(Array.from({ length: 2600 }, (_, i) => i + 1));
  // The buyer being the maker means the seller was the aggressor.
  expect(received.find(item => item.price === 2)?.side).toBe('sell');
  controller.abort();
  expect(TradeSocket.instances[1].close).toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(TradeSocket.instances).toHaveLength(2);
});

describe('order-flow registry', () => {
  it('selects a source per instrument', () => {
    expect(findOrderFlowSource({ sourceId: 'binance', symbol: 'BTCUSDT' })?.measure.unit).toBe('USD');
    expect(findOrderFlowSource({ sourceId: 'rithmic', symbol: 'NQH7.CME' })?.measure.unit).toBe('contracts');
    expect(findOrderFlowSource({ sourceId: null, symbol: 'BTCUSDT' })).toBeUndefined();
  });

  it('shares one stream, survives a short release, and stops after the linger or a new connection', async () => {
    const signals: AbortSignal[] = [];
    let sink: OrderFlowSink | undefined;
    const unregister = registerOrderFlowSource({
      id: 'custom', name: 'Custom', measure: usd, supports: ({ sourceId }) => sourceId === 'custom',
      start: (_instrument, _connection, target, signal) => { sink = target; signals.push(signal); },
    });
    const instrument = { sourceId: 'custom', symbol: 'ABC' };
    const first = { onStatus: vi.fn(), onTrades: vi.fn() };
    const second = { onStatus: vi.fn(), onTrades: vi.fn() };
    const release = subscribeOrderFlow(instrument, null, first);
    const releaseSecond = subscribeOrderFlow(instrument, null, second);
    sink!.onTrades([trade(1, 10, 1)]);
    expect(signals).toHaveLength(1);
    expect(second.onTrades).toHaveBeenCalledTimes(1);
    release();
    releaseSecond();
    await vi.advanceTimersByTimeAsync(10_000);
    const releaseThird = subscribeOrderFlow(instrument, null, first);
    expect(first.onStatus.mock.lastCall?.[0].book.from).toBe(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(signals[0].aborted).toBe(false);
    const releaseFourth = subscribeOrderFlow(instrument, {} as MarketDataConnection, second);
    expect(signals[0].aborted).toBe(true);
    releaseThird();
    releaseFourth();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(signals[1].aborted).toBe(true);
    unregister();
  });
});
