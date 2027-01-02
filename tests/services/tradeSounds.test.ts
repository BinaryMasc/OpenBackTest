import '../localStorageStub';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { playSound } from '../../src/lib/sound';
import { DEFAULT_TRADE_SOUND_SETTINGS } from '../../src/lib/trading/tradeSoundSettings';
import type { ExecutionConnection, ExecutionFill, OrderUpdate } from '../../src/services/execution';
import { playTradeSound } from '../../src/services/tradeSounds';
import { useBacktestStore } from '../../src/store/useBacktestStore';
import { useChartStyleStore } from '../../src/store/useChartStyleStore';
import { useExecutionStore } from '../../src/store/useExecutionStore';
import { useTradeStore } from '../../src/store/useTradeStore';

vi.mock('../../src/lib/sound', async importOriginal => ({
  ...await importOriginal<typeof import('../../src/lib/sound')>(),
  playSound: vi.fn(),
}));

const played = vi.mocked(playSound);
let now = 0;

/** Sounds played since the last call. Also moves past the repeat interval. */
const heard = () => {
  const names = played.mock.calls.map(([name]) => name);
  played.mockClear();
  now += 1000;
  return names;
};

beforeEach(() => {
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  useChartStyleStore.setState({ tradeSounds: DEFAULT_TRADE_SOUND_SETTINGS });
  heard();
});

it('follows the settings and joins bursts of one event', () => {
  playTradeSound('fill');
  playTradeSound('fill');
  playTradeSound('order');
  expect(played.mock.calls).toEqual([['chime', 0.5], ['click', 0.5]]);
  heard();

  useChartStyleStore.getState().setTradeSounds({ fill: 'none', order: 'bell', volume: 0.2 });
  playTradeSound('fill');
  playTradeSound('order');
  expect(played.mock.calls).toEqual([['bell', 0.2]]);
  heard();

  useChartStyleStore.getState().setTradeSounds({ enabled: false });
  playTradeSound('order');
  expect(heard()).toEqual([]);
});

it('keeps defaults for sound settings missing from saved ones', async () => {
  localStorage.setItem('chart-style-storage', JSON.stringify({ state: { tradeSounds: { volume: 0.9 } }, version: 0 }));
  await useChartStyleStore.persist.rehydrate();
  expect(useChartStyleStore.getState().tradeSounds).toEqual({ ...DEFAULT_TRADE_SOUND_SETTINGS, volume: 0.9 });
});

it('sounds for simulated fills and TP/SL, but not for refused orders', () => {
  useBacktestStore.setState({ symbol: 'TEST' });
  useTradeStore.getState().reset();
  const trade = useTradeStore.getState();

  trade.flat(100);
  trade.buy(1e9);
  expect(heard()).toEqual([]);
  trade.buy(100);
  expect(heard()).toEqual(['chime']);
  trade.setTakeProfit(110);
  expect(heard()).toEqual(['click']);
  trade.setTakeProfit(null);
  expect(heard()).toEqual([]);
  trade.setStopLoss(90);
  expect(heard()).toEqual(['click']);
  trade.updateUnrealizedPnL(89);
  expect(useTradeStore.getState().position).toBe('flat');
  expect(heard()).toEqual(['chime']);
});

describe('live orders', () => {
  const placeOrder = vi.fn();
  const modifyOrder = vi.fn(async () => undefined);
  const setProtection = vi.fn(async () => undefined);
  const order = { symbol: 'TEST', side: 'buy', quantity: 1, orderType: 'limit', limitPrice: 10 } as const;
  const working: OrderUpdate = { ...order, orderId: '1', status: 'working', filledQuantity: 0 };

  beforeEach(() => {
    placeOrder.mockReset();
    useExecutionStore.setState({
      connection: { sourceName: 'Test', placeOrder, modifyOrder, setProtection } as unknown as ExecutionConnection,
      selectedAccountId: 'a',
    });
  });

  it('sounds once a resting order is accepted', async () => {
    const store = useExecutionStore.getState();
    placeOrder.mockResolvedValueOnce(working);
    await store.placeOrder(order);
    expect(heard()).toEqual(['click']);

    placeOrder.mockResolvedValueOnce({ ...working, status: 'rejected' });
    await store.placeOrder(order);
    placeOrder.mockRejectedValueOnce(new Error('No margin'));
    await store.placeOrder(order);
    // A market order is heard through its fill.
    placeOrder.mockResolvedValueOnce({ ...working, orderType: 'market' });
    await store.placeOrder({ ...order, orderType: 'market' });
    expect(heard()).toEqual([]);
  });

  it('sounds for moved orders and for TP/SL that were set', async () => {
    const store = useExecutionStore.getState();
    await store.modifyOrder(working, 11);
    expect(heard()).toEqual(['click']);
    await store.setProtection({ symbol: 'TEST', side: 'long', stopLossPrice: 9 });
    expect(heard()).toEqual(['click']);
    await store.setProtection({ symbol: 'TEST', side: 'long', stopLossPrice: null });
    modifyOrder.mockRejectedValueOnce(new Error('Too late'));
    await store.modifyOrder(working, 12);
    expect(heard()).toEqual([]);
  });

  it('sounds when the broker reports a fill', async () => {
    let fill: ((fill: ExecutionFill) => void) | undefined;
    const subscription = () => ({ close: () => undefined });
    useExecutionStore.setState({
      accounts: [{ id: 'a' }],
      connection: {
        sourceName: 'Test',
        getAccountState: async () => ({ account: { id: 'a' }, positions: [], orders: [] }),
        subscribeAccountState: subscription,
        subscribeOrderUpdates: subscription,
        subscribeFills: (onFill: typeof fill) => { fill = onFill; return subscription(); },
      } as unknown as ExecutionConnection,
    });
    await useExecutionStore.getState().selectAccount('a');
    expect(heard()).toEqual([]);
    fill?.({ orderId: '1', symbol: 'TEST', side: 'buy', quantity: 1, price: 10, time: 1 });
    expect(heard()).toEqual(['chime']);
  });
});
