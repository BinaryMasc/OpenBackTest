import { create } from 'zustand';
import type {
  ExecutionAccount,
  ExecutionAccountState,
  ExecutionConnection,
  ExecutionConfirmation,
  OrderRequest,
  OrderUpdate,
  ExecutionFill,
  ExecutionInstrument,
  ExecutionStatus,
  ClosePositionRequest,
  PositionProtectionRequest
} from '../services/execution';
import {
  DEFAULT_EXECUTION_PROVIDER_ID,
  getExecutionProvider,
  type ExecutionConnectOptions
} from '../services/executionRegistry';
import { useMarketDataStore } from './useMarketDataStore';
import { getErrorMessage as toErrorMessage } from '../lib/errors';
import { sameSymbol } from '../lib/symbols';
import { playTradeSound } from '../services/tradeSounds';

interface ExecutionStoreState {
  providerId: string;
  /** Contracts the broker can trade, which may differ from the chart's symbols. */
  instruments: ExecutionInstrument[];
  /** Instrument that new orders use. Null follows the charted symbol. */
  tradeSymbol: string | null;
  status: ExecutionStatus | null;
  connection: ExecutionConnection | null;
  accounts: ExecutionAccount[];
  selectedAccountId: string | null;
  accountState: ExecutionAccountState | null;
  isLoading: boolean;
  isSubmitting: boolean;
  askForConfirmations: boolean;
  pendingConfirmation: ExecutionConfirmation | null;
  error: string | null;
  fills: ExecutionFill[];

  selectProvider: (providerId: string) => void;
  /** Uses the broker session shared by the market-data connection. */
  connect: () => Promise<void>;
  /** Signs in to a provider that does not depend on the chart's data source. */
  connectProvider: (options: ExecutionConnectOptions) => Promise<boolean>;
  refresh: () => Promise<void>;
  setTradeSymbol: (symbol: string | null) => void;
  selectAccount: (accountId: string) => Promise<void>;
  placeOrder: (order: OrderRequest) => Promise<OrderUpdate | null>;
  cancelOrder: (orderId: string) => Promise<OrderUpdate | null>;
  /** Moves a working order. Resolves to false when it could not be moved. */
  modifyOrder: (order: OrderUpdate, price: number) => Promise<boolean>;
  closePosition: (request: ClosePositionRequest) => Promise<boolean>;
  setProtection: (request: PositionProtectionRequest) => Promise<boolean>;
  cancelAll: (symbol?: string) => Promise<void>;
  flatten: (symbol?: string) => Promise<void>;
  requestConfirmation: (confirmation: ExecutionConfirmation) => void;
  clearConfirmation: () => void;
  setAskForConfirmations: (ask: boolean) => void;
  disconnect: () => void;
}

let requestSequence = 0;

function getErrorMessage(error: unknown): string {
  return toErrorMessage(error, 'Account connection failed');
}

function closeSubscription(subscription: { close: () => void } | null) {
  subscription?.close();
}

let accountSubscription: { close: () => void } | null = null;
let orderSubscription: { close: () => void } | null = null;
let fillSubscription: { close: () => void } | null = null;
let statusSubscription: { close: () => void } | null = null;
/** Standalone sessions belong to this store. Shared ones belong to the market-data store. */
let ownedConnection: ExecutionConnection | null = null;

function clearSubscriptions() {
  closeSubscription(accountSubscription);
  closeSubscription(orderSubscription);
  closeSubscription(fillSubscription);
  closeSubscription(statusSubscription);
  accountSubscription = null;
  orderSubscription = null;
  fillSubscription = null;
  statusSubscription = null;
}

export const useExecutionStore = create<ExecutionStoreState>((set, get) => {
  const loadSelectedAccount = async (connection: ExecutionConnection, accountId: string, sequence: number) => {
    const accountState = await connection.getAccountState(accountId);
    if (sequence !== requestSequence || get().connection !== connection) return;

    clearSubscriptions();
    accountSubscription = connection.subscribeAccountState(accountId, state => {
      if (get().connection === connection && get().selectedAccountId === accountId) {
        // Keep the last error: streams update every few seconds and would hide it.
        set({ accountState: state });
      }
    });
    statusSubscription = connection.subscribeExecutionStatus?.(status => {
      if (get().connection === connection) set({ status });
    }) ?? null;
    orderSubscription = connection.subscribeOrderUpdates(update => {
      if (get().connection !== connection) return;
      if (update.status === 'rejected' && update.rejectReason) set({ error: update.rejectReason });
      const current = get().accountState;
      if (!current || current.account.id !== accountId) return;
      if (update.accountId && update.accountId !== accountId) return;
      set({
        accountState: {
          ...current,
          orders: [
            ...current.orders.filter(order =>
              order.orderId !== update.orderId
              && (!update.clientOrderId || order.clientOrderId !== update.clientOrderId)
            ),
            update
          ]
        }
      });
    });
    fillSubscription = connection.subscribeFills(fill => {
      if (get().connection !== connection || get().selectedAccountId !== accountId) return;
      set(state => ({ fills: [...state.fills, fill] }));
      playTradeSound('fill');
      void connection.getAccountState(accountId).then(state => {
        if (get().connection === connection && get().selectedAccountId === accountId) {
          set({ accountState: state });
        }
      }).catch(() => undefined);
    });
    set({ accountState, isLoading: false, error: null });
  };

  /** Loads accounts, instruments and live updates of an authenticated connection. */
  const attach = async (connection: ExecutionConnection, sequence: number) => {
    clearSubscriptions();
    set({ connection, isLoading: true, error: null, status: null, accountState: null, fills: [] });
    try {
      const [accounts, instruments] = await Promise.all([
        connection.listAccounts(),
        connection.listInstruments?.() ?? []
      ]);
      if (sequence !== requestSequence || get().connection !== connection) return;
      set({ accounts, instruments });
      const selectedAccountId = accounts.some(account => account.id === get().selectedAccountId)
        ? get().selectedAccountId
        : accounts[0]?.id || null;
      if (!selectedAccountId) {
        set({ isLoading: false, error: 'The broker returned no trading accounts.' });
        return;
      }
      set({ selectedAccountId });
      await loadSelectedAccount(connection, selectedAccountId, sequence);
    } catch (error) {
      if (sequence === requestSequence) set({ isLoading: false, error: getErrorMessage(error) });
    }
  };

  /** Runs one broker action and reports whether it succeeded. */
  const submit = async (action: (connection: ExecutionConnection) => Promise<unknown> | undefined): Promise<boolean> => {
    const connection = get().connection;
    if (!connection) return false;
    set({ isSubmitting: true, error: null });
    try {
      const pending = action(connection);
      if (!pending) throw new Error(`${connection.sourceName} does not support this action.`);
      await pending;
      return true;
    } catch (error) {
      set({ error: getErrorMessage(error) });
      return false;
    } finally {
      set({ isSubmitting: false });
    }
  };

  return {
    providerId: DEFAULT_EXECUTION_PROVIDER_ID,
    instruments: [],
    tradeSymbol: null,
    status: null,
    connection: null,
    accounts: [],
    selectedAccountId: null,
    accountState: null,
    isLoading: false,
    isSubmitting: false,
    askForConfirmations: true,
    pendingConfirmation: null,
    error: null,
    fills: [],

    connect: async () => {
      const marketConnection = useMarketDataStore.getState().connectionRef;
      const connection = marketConnection?.getExecutionConnection?.();
      if (!connection) {
        set({ error: 'Connect a broker that supports account trading first.' });
        return;
      }

      await attach(connection, ++requestSequence);
    },

    selectProvider: (providerId: string) => {
      if (providerId === get().providerId || !getExecutionProvider(providerId)) return;
      get().disconnect();
      set({ providerId, tradeSymbol: null });
    },

    connectProvider: async (options: ExecutionConnectOptions) => {
      const provider = getExecutionProvider(get().providerId);
      if (provider?.kind !== 'standalone') return false;
      get().disconnect();
      const sequence = ++requestSequence;
      set({ isLoading: true });
      try {
        const connection = await provider.connect(options);
        if (sequence !== requestSequence) {
          connection.close();
          return false;
        }
        ownedConnection = connection;
        await attach(connection, sequence);
        return get().connection === connection;
      } catch (error) {
        if (sequence === requestSequence) set({ isLoading: false, error: getErrorMessage(error) });
        return false;
      }
    },

    refresh: async () => {
      if (ownedConnection) await attach(ownedConnection, ++requestSequence);
      else await get().connect();
    },

    setTradeSymbol: (symbol: string | null) => set({ tradeSymbol: symbol }),

    selectAccount: async (accountId: string) => {
      const connection = get().connection;
      if (!connection) return;
      const account = get().accounts.find(item => item.id === accountId);
      if (!account) return;

      const sequence = ++requestSequence;
      clearSubscriptions();
      set({ selectedAccountId: accountId, accountState: null, isLoading: true, error: null, fills: [] });
      try {
        await loadSelectedAccount(connection, accountId, sequence);
      } catch (error) {
        if (sequence === requestSequence) set({ isLoading: false, error: getErrorMessage(error) });
      }
    },

    placeOrder: async (order: OrderRequest) => {
      const connection = get().connection;
      const accountId = get().selectedAccountId;
      if (!connection || !accountId) {
        set({ error: 'Select a connected trading account first.' });
        return null;
      }

      set({ isSubmitting: true, error: null });
      try {
        const update = await connection.placeOrder({
          ...order,
          accountId,
          clientOrderId: order.clientOrderId || `openbacktest-${Date.now()}`
        });
        const normalizedUpdate: OrderUpdate = {
          ...order,
          ...update,
          accountId: update.accountId || accountId,
          limitPrice: update.limitPrice ?? order.limitPrice,
          stopPrice: update.stopPrice ?? order.stopPrice,
        };
        if (get().connection === connection && get().selectedAccountId === accountId) {
          const current = get().accountState;
          if (current) {
            set({
              accountState: {
                ...current,
                orders: [
                  ...current.orders.filter(order =>
                    order.orderId !== normalizedUpdate.orderId
                    && (!normalizedUpdate.clientOrderId || order.clientOrderId !== normalizedUpdate.clientOrderId)
                  ),
                  normalizedUpdate
                ]
              }
            });
          }
        }
        // A market order is heard when it fills.
        if (normalizedUpdate.orderType !== 'market' && normalizedUpdate.status !== 'rejected') playTradeSound('order');
        return normalizedUpdate;
      } catch (error) {
        set({ error: getErrorMessage(error) });
        return null;
      } finally {
        set({ isSubmitting: false });
      }
    },

    cancelOrder: async (orderId: string) => {
      const connection = get().connection;
      if (!connection) return null;
      set({ isSubmitting: true, error: null });
      try {
        const update = await connection.cancelOrder(orderId);
        const accountId = get().selectedAccountId;
        const current = get().accountState;
        if (accountId && current && update.accountId && update.accountId !== accountId) return update;
        if (current) {
          set({
            accountState: {
              ...current,
              orders: [
                ...current.orders.filter(order => order.orderId !== update.orderId),
                update,
              ],
            },
          });
        }
        return update;
      } catch (error) {
        set({ error: getErrorMessage(error) });
        return null;
      } finally {
        set({ isSubmitting: false });
      }
    },

    modifyOrder: async (order: OrderUpdate, price: number) => {
      if (get().connection?.modifyOrder) {
        const moved = await submit(connection => connection.modifyOrder?.(order, price));
        if (moved) playTradeSound('order');
        return moved;
      }

      // Without native support the order is cancelled and submitted again.
      if (!await get().cancelOrder(order.orderId)) return false;
      const isTrigger = order.orderType !== 'limit';
      return Boolean(await get().placeOrder({
        symbol: order.symbol,
        side: order.side,
        quantity: order.quantity - order.filledQuantity,
        orderType: order.orderType,
        reduceOnly: order.reduceOnly,
        limitPrice: isTrigger ? order.limitPrice : price,
        ...(isTrigger && { stopPrice: price }),
        clientOrderId: `${order.clientOrderId || order.orderId}-move-${Date.now()}`
      }));
    },

    closePosition: (request: ClosePositionRequest) => submit(connection => connection.closePosition?.(request)),

    setProtection: async (request: PositionProtectionRequest) => {
      const saved = await submit(connection => connection.setProtection?.(request));
      // Removing a TP/SL places nothing.
      if (saved && (request.takeProfitPrice || request.stopLossPrice)) playTradeSound('order');
      return saved;
    },

    cancelAll: async (symbol?: string) => {
      const connection = get().connection;
      if (!connection) return;
      set({ isSubmitting: true, error: null });
      try {
        await connection.cancelAll(symbol);
      } catch (error) {
        set({ error: getErrorMessage(error) });
      } finally {
        set({ isSubmitting: false });
      }
    },

    flatten: async (symbol?: string) => {
      const connection = get().connection;
      const accountId = get().selectedAccountId;
      if (!connection || !accountId) return;
      set({ isSubmitting: true, error: null });
      try {
        await connection.flatten(symbol);
        // Flatten is asynchronous at the broker. Refresh until the account
        // snapshot no longer reports a position or working order for symbol,
        // so stale entry/exit lines do not look like an opposite trade.
        for (let attempt = 0; attempt < 6; attempt += 1) {
          await new Promise(resolve => setTimeout(resolve, attempt === 0 ? 150 : 250));
          const state = await connection.getAccountState(accountId);
          if (get().connection !== connection || get().selectedAccountId !== accountId) return;
          set({ accountState: state });
          if (!symbol) {
            const hasPosition = state.positions.some(position => position.quantity > 0);
            const hasWorkingOrder = state.orders.some(order =>
              order.status === 'pending' || order.status === 'working' || order.status === 'partially-filled'
            );
            if (!hasPosition && !hasWorkingOrder) break;
            continue;
          }
          const hasPosition = state.positions.some(position => sameSymbol(position.symbol, symbol) && position.quantity > 0);
          const hasWorkingOrder = state.orders.some(order =>
            sameSymbol(order.symbol, symbol) && (order.status === 'pending' || order.status === 'working' || order.status === 'partially-filled')
          );
          if (!hasPosition && !hasWorkingOrder) break;
        }
      } catch (error) {
        set({ error: getErrorMessage(error) });
      } finally {
        set({ isSubmitting: false });
      }
    },

    requestConfirmation: (confirmation: ExecutionConfirmation) => set({ pendingConfirmation: confirmation }),
    clearConfirmation: () => set({ pendingConfirmation: null }),
    setAskForConfirmations: (ask: boolean) => set({ askForConfirmations: ask }),

    disconnect: () => {
      requestSequence += 1;
      clearSubscriptions();
      ownedConnection?.close();
      ownedConnection = null;
      set({ connection: null, status: null, instruments: [], accounts: [], selectedAccountId: null, accountState: null, fills: [], isLoading: false, isSubmitting: false, pendingConfirmation: null, error: null });
    }
  };
});
