import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExecutionAccountState, ExecutionConnection, ExecutionStatus, OrderUpdate } from '../../src/services/execution';
import { registerExecutionProvider } from '../../src/services/executionRegistry';
import { useBacktestStore } from '../../src/store/useBacktestStore';
import { useExecutionStore } from '../../src/store/useExecutionStore';
import { useMarketDataStore } from '../../src/store/useMarketDataStore';

const order: OrderUpdate = {
  orderId: '1', symbol: 'BTCUSDC', side: 'sell', quantity: 2, filledQuantity: 0.5, orderType: 'stop', stopPrice: 90, status: 'working', reduceOnly: true,
};
const accountState: ExecutionAccountState = {
  account: { id: 'main' }, positions: [], orders: [order], statistics: { openPositions: 0, workingOrders: 1, updatedAt: 1 }, updatedAt: 1,
};

describe('standalone execution providers', () => {
  let connection: ExecutionConnection;
  let emitAccount: (state: ExecutionAccountState) => void;
  let emitOrder: (update: OrderUpdate) => void;
  let emitStatus: (status: ExecutionStatus) => void;
  const connect = vi.fn<() => Promise<ExecutionConnection>>();
  const store = () => useExecutionStore.getState();
  const signIn = () => store().connectProvider({ environment: 'demo', credentials: {} });

  beforeEach(() => {
    connection = {
      sourceId: 'standalone', sourceName: 'Standalone',
      listAccounts: async () => [{ id: 'main' }],
      listInstruments: async () => [{ symbol: 'BTCUSDC' }],
      getAccountState: vi.fn(async () => accountState),
      subscribeAccountState: (_id, listener) => { emitAccount = listener; return { close: vi.fn() }; },
      subscribeOrderUpdates: listener => { emitOrder = listener; return { close: vi.fn() }; },
      subscribeExecutionStatus: listener => { emitStatus = listener; return { close: vi.fn() }; },
      subscribeFills: () => ({ close: vi.fn() }),
      placeOrder: vi.fn(async request => ({ ...request, orderId: '2', status: 'working' as const, filledQuantity: 0 })),
      cancelOrder: vi.fn(async () => ({ ...order, status: 'cancelled' as const })),
      cancelAll: vi.fn(async () => undefined),
      flatten: vi.fn(async () => undefined),
      close: vi.fn(),
    };
    connect.mockReset().mockImplementation(async () => connection);
    registerExecutionProvider({
      id: 'standalone', name: 'Standalone', kind: 'standalone', environments: [{ id: 'demo', label: 'Demo' }], credentialFields: [], notes: [], connect,
    });
    store().selectProvider('standalone');
  });

  afterEach(() => {
    store().disconnect();
    store().selectProvider('rithmic');
  });

  it('trades without a market-data connection and survives changes to it', async () => {
    expect(await signIn()).toBe(true);
    expect(store()).toMatchObject({ instruments: [{ symbol: 'BTCUSDC' }], selectedAccountId: 'main', isLoading: false });

    useMarketDataStore.getState().disconnectSource();
    useBacktestStore.setState({ symbol: 'BTCUSDT' });
    expect(store().connection).toBe(connection);
    expect(connection.close).not.toHaveBeenCalled();
  });

  it('closes its own session on disconnect and on provider change', async () => {
    await signIn();
    store().setTradeSymbol('BTCUSDC');
    store().selectProvider('rithmic');
    expect(connection.close).toHaveBeenCalledTimes(1);
    expect(store()).toMatchObject({ connection: null, accountState: null, tradeSymbol: null, instruments: [] });
  });

  it('discards a sign-in that finishes after the user moved on', async () => {
    let finish!: (value: ExecutionConnection) => void;
    connect.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const pending = signIn();
    store().selectProvider('rithmic');
    finish(connection);
    expect(await pending).toBe(false);
    expect(connection.close).toHaveBeenCalled();
    expect(store().connection).toBeNull();
  });

  it('reports a failed sign-in', async () => {
    connect.mockRejectedValue(new Error('Invalid API key'));
    expect(await signIn()).toBe(false);
    expect(store()).toMatchObject({ error: 'Invalid API key', isLoading: false, connection: null });
  });

  it('keeps an order error visible while account updates keep arriving', async () => {
    await signIn();
    emitOrder({ ...order, orderId: 'x', status: 'rejected', rejectReason: 'Stop loss was not placed' });
    emitAccount({ ...accountState, updatedAt: 2 });
    expect(store()).toMatchObject({ error: 'Stop loss was not placed', accountState: { updatedAt: 2 } });
  });

  it('exposes degraded updates', async () => {
    await signIn();
    emitStatus({ state: 'degraded', message: 'offline' });
    expect(store().status).toEqual({ state: 'degraded', message: 'offline' });
  });

  it('moves orders natively when supported', async () => {
    connection = { ...connection, modifyOrder: vi.fn(async () => undefined) };
    await signIn();
    expect(await store().modifyOrder(order, 95)).toBe(true);
    expect(connection.modifyOrder).toHaveBeenCalledWith(order, 95);
    expect(connection.cancelOrder).not.toHaveBeenCalled();
  });

  it('otherwise cancels and resubmits the open quantity', async () => {
    await signIn();
    expect(await store().modifyOrder(order, 95)).toBe(true);
    expect(connection.cancelOrder).toHaveBeenCalledWith('1');
    expect(connection.placeOrder).toHaveBeenCalledWith(expect.objectContaining({
      quantity: 1.5, orderType: 'stop', stopPrice: 95, reduceOnly: true, limitPrice: undefined,
    }));
  });

  it('explains actions the provider does not support', async () => {
    await signIn();
    expect(await store().closePosition({ symbol: 'BTCUSDC', side: 'long', quantity: 1 })).toBe(false);
    expect(store().error).toBe('Standalone does not support this action.');
  });
});
