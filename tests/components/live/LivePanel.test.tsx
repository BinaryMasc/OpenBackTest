import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActualAccountPanel } from '../../../src/components/ActualAccountPanel';
import { registerLivePanel } from '../../../src/components/live/livePanelRegistry';
import type { ExecutionAccountState, ExecutionConnection, ExecutionQuote } from '../../../src/services/execution';
import { registerExecutionProvider } from '../../../src/services/executionRegistry';
import { useBacktestStore } from '../../../src/store/useBacktestStore';
import { useExecutionStore } from '../../../src/store/useExecutionStore';

const instrument = (symbol: string, marginAsset: string) => ({
  symbol, baseAsset: 'BTC', marginAsset, tickSize: 0.1, quantityStep: 0.001, minQuantity: 0.001, minNotional: 5,
});
const accountState: ExecutionAccountState = {
  account: { id: 'main' },
  balances: [{ asset: 'USDC', balance: 200, equity: 201, available: 150 }],
  positions: [{ symbol: 'BTCUSDC', side: 'long', quantity: 0.01, averagePrice: 50000, markPrice: 50100, unrealizedPnL: 1 }],
  orders: [{
    orderId: 'sl', symbol: 'BTCUSDC', side: 'sell', orderType: 'stop', stopPrice: 48000, quantity: 0, filledQuantity: 0, status: 'working', closesPosition: true,
  }],
  statistics: { openPositions: 1, workingOrders: 1, updatedAt: 1 },
  updatedAt: 1,
};

describe('live panel with a standalone provider', () => {
  const placeOrder = vi.fn();
  const closePosition = vi.fn(async () => undefined);
  const setProtection = vi.fn(async () => undefined);
  const connect = vi.fn();
  let emitQuote: Record<string, (quote: ExecutionQuote | null) => void>;

  const signIn = async () => {
    render(<ActualAccountPanel />);
    fireEvent.change(screen.getByLabelText('API key'), { target: { value: ' key ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Connect Panel Test' }));
    await screen.findByText('Connected to Panel Test');
    act(() => Object.values(emitQuote).forEach(emit => emit({ bid: 50000, ask: 50000.1 })));
  };
  const confirm = async (label: string) => {
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: label }));
    await waitFor(() => expect(useExecutionStore.getState().isSubmitting).toBe(false));
  };

  beforeEach(() => {
    vi.clearAllMocks();
    emitQuote = {};
    placeOrder.mockImplementation(async request => ({ ...request, orderId: 'new', status: 'filled', filledQuantity: 0 }));
    connect.mockImplementation(async (): Promise<ExecutionConnection> => ({
      sourceId: 'panel-test', sourceName: 'Panel Test',
      capabilities: { orderTypes: ['market', 'limit', 'stop'], bestPrice: true, postOnly: true, reduceOnly: true, bracket: true },
      listAccounts: async () => [{ id: 'main' }],
      listInstruments: async () => [instrument('BTCUSDT', 'USDT'), instrument('BTCUSDC', 'USDC')],
      getAccountState: async () => accountState,
      subscribeAccountState: () => ({ close: vi.fn() }),
      subscribeOrderUpdates: () => ({ close: vi.fn() }),
      subscribeFills: () => ({ close: vi.fn() }),
      subscribeQuote: (symbol, listener) => {
        emitQuote[symbol] = listener;
        return { close: () => { delete emitQuote[symbol]; } };
      },
      placeOrder, closePosition, setProtection,
      cancelOrder: vi.fn(), cancelAll: vi.fn(), flatten: vi.fn(), close: vi.fn(),
    }));
    registerExecutionProvider({
      id: 'panel-test', name: 'Panel Test', kind: 'standalone', connect,
      environments: [{ id: 'demo', label: 'Demo' }], credentialFields: [{ id: 'apiKey', label: 'API key' }], notes: ['Read me first'],
    });
    useBacktestStore.setState({ mode: 'live', symbol: 'BTCUSDT', rawData: [], currentIndex: -1 });
    useExecutionStore.getState().selectProvider('panel-test');
  });

  afterEach(() => {
    useExecutionStore.getState().selectProvider('rithmic');
    useExecutionStore.setState({ askForConfirmations: true, pendingConfirmation: null, error: null });
  });

  it('builds the sign-in form from the provider definition', async () => {
    await signIn();
    expect(connect).toHaveBeenCalledWith({ environment: 'demo', credentials: { apiKey: 'key' } });
    expect(screen.getByLabelText('Broker')).toBeDisabled();
  });

  it('trades BTCUSDC while the chart stays on BTCUSDT', async () => {
    await signIn();
    expect(screen.getByLabelText('Traded instrument')).toHaveValue('BTCUSDT');

    fireEvent.change(screen.getByLabelText('Traded instrument'), { target: { value: 'btcusdc' } });
    expect(screen.getByText('Chart: BTCUSDT · Orders go to BTCUSDC')).toBeInTheDocument();
    expect(useBacktestStore.getState().symbol).toBe('BTCUSDT');
    act(() => emitQuote.BTCUSDC({ bid: 50000, ask: 50000.1 }));

    fireEvent.change(screen.getByLabelText('Order Size (BTC)'), { target: { value: '0.02' } });
    fireEvent.change(screen.getByLabelText('Stop loss'), { target: { value: '49000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Buy Market' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('BUY MARKET 0.02 BTCUSDC · SL 49000');
    expect(placeOrder).not.toHaveBeenCalled();
    await confirm('Send live order');
    expect(placeOrder).toHaveBeenCalledWith(expect.objectContaining({ symbol: 'BTCUSDC', quantity: 0.02, stopLossPrice: 49000 }));

    // The chart can move on without redirecting orders, until the link is restored.
    act(() => useBacktestStore.setState({ symbol: 'ETHUSDT' }));
    expect(screen.getByLabelText('Traded instrument')).toHaveValue('BTCUSDC');
    fireEvent.click(screen.getByRole('button', { name: 'Follow the chart symbol' }));
    expect(screen.getByText(/ETHUSDT cannot be traded/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Buy Market' })).toBeDisabled();
  });

  it('shows account-wide capital when all assets share collateral', async () => {
    const base = await connect();
    connect.mockResolvedValue({
      ...base,
      getAccountState: async () => ({
        ...accountState, sharedCollateral: true, equity: 1000, buyingPower: 740, balances: [{ asset: 'BTC', balance: 0.002, equity: 0.002 }],
      }),
    });
    await signIn();
    expect(screen.getByText('0.002')).toBeVisible();
    expect(screen.getByText('$1,000.00')).toBeVisible();
    // In the summary and next to the order size, although BTC is not the margin asset.
    expect(screen.getAllByText('$740.00 available')).toHaveLength(2);
  });

  it('clears prices when the traded instrument changes', async () => {
    await signIn();
    fireEvent.click(screen.getByRole('button', { name: 'Limit' }));
    fireEvent.change(screen.getByLabelText('Limit price'), { target: { value: '49000' } });
    fireEvent.change(screen.getByLabelText('Traded instrument'), { target: { value: 'BTCUSDC' } });
    expect(screen.getByLabelText('Limit price')).toHaveValue(null);
  });

  it('sends BBO orders and explains invalid tickets', async () => {
    await signIn();
    fireEvent.click(screen.getByRole('button', { name: 'BBO' }));
    fireEvent.change(screen.getByLabelText('Stop loss'), { target: { value: '60000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Buy BBO' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Stop loss must be below');
    fireEvent.change(screen.getByLabelText('Stop loss'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Buy BBO' }));
    await confirm('Send live order');
    expect(placeOrder).toHaveBeenCalledWith(expect.objectContaining({ orderType: 'limit', bestPrice: 'join' }));
  });

  it('closes half of a position and edits only the changed TP/SL leg', async () => {
    await signIn();
    fireEvent.click(screen.getByRole('button', { name: 'Close 50%' }));
    await confirm('Close position');
    expect(closePosition).toHaveBeenCalledWith({ symbol: 'BTCUSDC', side: 'long', quantity: 0.005 });

    fireEvent.click(screen.getByRole('button', { name: 'TP/SL' }));
    expect(screen.getByLabelText('BTCUSDC stop loss')).toHaveValue(48000);
    fireEvent.change(screen.getByLabelText('BTCUSDC take profit'), { target: { value: '52000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save TP/SL' }));
    await confirm('Update TP/SL');
    expect(setProtection).toHaveBeenCalledWith({ symbol: 'BTCUSDC', side: 'long', takeProfitPrice: 52000 });
  });

  it('asks before disconnecting while a TP/SL is waiting for its entry', async () => {
    await signIn();
    act(() => useExecutionStore.setState({
      accountState: { ...accountState, orders: [{ ...accountState.orders[0], bracketPending: true }] },
    }));
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('fill without protection');
    expect(useExecutionStore.getState().connection).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect anyway' }));
    await waitFor(() => expect(useExecutionStore.getState().connection).toBeNull());
  });

  it('lets a provider replace the panel body', async () => {
    registerLivePanel('panel-test', { Body: ({ snapshot }) => <p>Custom body for {snapshot.account.id}</p> });
    await signIn();
    expect(screen.getByText('Custom body for main')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Buy Market' })).not.toBeInTheDocument();
    registerLivePanel('panel-test', {});
  });
});
