import type {
  ClosePositionRequest,
  ExecutionAccount,
  ExecutionAccountState,
  ExecutionBalance,
  ExecutionCapabilities,
  ExecutionConnection,
  ExecutionFill,
  ExecutionInstrument,
  ExecutionPosition,
  ExecutionQuote,
  ExecutionStatus,
  OrderRequest,
  OrderUpdate,
  PositionProtectionRequest,
} from '../execution';
import { getErrorMessage } from '../../lib/errors';
import { floorToStep, roundToStep, toDecimalString } from '../../lib/trading/precision';
import { ExchangeError } from './http';

const ACCOUNT_POLL_MS = 3000;
/** Orders cost more request weight. Streams announce their changes in between. */
const POLLS_PER_ORDER_REFRESH = 5;
const EVENT_REFRESH_MS = 150;
const QUOTE_INTERVAL_MS = 200;
const USD_ASSETS = new Set(['USDT', 'USDC', 'FDUSD', 'BFUSD', 'USD1', 'BUSD']);

export interface ExchangeAccountSnapshot {
  balances: ExecutionBalance[];
  positions: ExecutionPosition[];
  marginUsed?: number;
  /** Account totals, when every asset backs all positions together. */
  sharedCollateral?: { equity?: number; available?: number };
}

/** An order with its values rounded to the instrument and written as decimals. */
export interface PreparedOrder {
  request: OrderRequest;
  instrument: ExecutionInstrument;
  quantity: string;
  limitPrice?: string;
  stopPrice?: string;
  takeProfitPrice?: string;
  stopLossPrice?: string;
}

export const toNumber = (value: unknown): number | undefined => {
  if (value === undefined || value === null || value === '') return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
};

/** Exchanges report 0 or an empty text for prices that do not apply. */
export const toPrice = (value: unknown): number | undefined => toNumber(value) || undefined;

export const closingSide = (position: 'long' | 'short') => position === 'long' ? 'sell' as const : 'buy' as const;

/** Position that an order opens or reduces. Hedge-mode accounts must name it. */
export const targetPosition = ({ side, reduceOnly }: Pick<OrderRequest, 'side' | 'reduceOnly'>) =>
  (side === 'buy') === !reduceOnly ? 'long' as const : 'short' as const;

function createListeners<T>() {
  const listeners = new Set<(value: T) => void>();
  return {
    emit: (value: T) => listeners.forEach(listener => listener(value)),
    subscribe: (listener: (value: T) => void) => {
      // Wrapped so that the same function can subscribe more than once.
      const entry = (value: T) => listener(value);
      listeners.add(entry);
      return { close: () => { listeners.delete(entry); } };
    },
    clear: () => listeners.clear(),
  };
}

/**
 * Shared behavior of REST-plus-stream exchanges with one account per API key.
 *
 * REST snapshots are the single source of account state. Stream events only
 * request an earlier snapshot, so a missed or reordered event cannot leave a
 * wrong position on screen. Subclasses translate requests and responses.
 */
export abstract class ExchangeExecution implements ExecutionConnection {
  abstract readonly sourceId: string;
  abstract readonly sourceName: string;
  abstract readonly capabilities: ExecutionCapabilities;

  protected readonly account: ExecutionAccount;
  protected state: ExecutionAccountState | null = null;
  protected closed = false;
  /** Working orders by id, used to find the symbol that cancel requests need. */
  protected readonly orders = new Map<string, OrderUpdate>();

  private readonly instruments = new Map<string, ExecutionInstrument>();
  private readonly accountListeners = createListeners<ExecutionAccountState>();
  private readonly orderListeners = createListeners<OrderUpdate>();
  private readonly fillListeners = createListeners<ExecutionFill>();
  private readonly statusListeners = createListeners<ExecutionStatus>();
  private readonly streams = new Set<{ close: () => void }>();
  private status: ExecutionStatus = { state: 'live' };
  private running: Promise<unknown> = Promise.resolve();
  private queued: Promise<ExecutionAccountState> | null = null;
  private queuedOrders = false;
  private pollTimer?: ReturnType<typeof setInterval>;
  private eventTimer?: ReturnType<typeof setTimeout>;
  private pausedUntil = 0;

  protected constructor(account: ExecutionAccount) {
    this.account = account;
  }

  protected abstract fetchInstruments(): Promise<ExecutionInstrument[]>;
  protected abstract fetchAccount(): Promise<ExchangeAccountSnapshot>;
  protected abstract fetchOrders(): Promise<OrderUpdate[]>;
  protected abstract submitOrder(order: PreparedOrder): Promise<OrderUpdate>;
  protected abstract submitCancel(order: OrderUpdate): Promise<void>;
  /** Cancels every working order of one symbol. */
  protected abstract submitCancelSymbol(symbol: string, orders: OrderUpdate[]): Promise<void>;
  protected abstract submitModify(order: OrderUpdate, instrument: ExecutionInstrument, price: string): Promise<void>;
  protected abstract submitProtection(
    request: { symbol: string; side: 'long' | 'short'; takeProfit?: string | null; stopLoss?: string | null }
  ): Promise<void>;
  protected abstract openPrivateStream(): { close: () => void };
  protected abstract openQuoteStream(
    instrument: ExecutionInstrument,
    onQuote: (quote: ExecutionQuote | null) => void
  ): { close: () => void };
  protected abstract isHedgeMode(instrument: ExecutionInstrument): Promise<boolean>;
  /** Runs after each snapshot, for housekeeping the exchange leaves to its clients. */
  protected afterSnapshot?(previous: ExecutionAccountState | null, next: ExecutionAccountState): void;

  /** Loads the account and starts live updates. Rejects when the keys are invalid. */
  protected async start(): Promise<void> {
    const [instruments] = await Promise.all([this.fetchInstruments(), this.refresh(true)]);
    instruments.forEach(instrument => this.instruments.set(instrument.symbol, instrument));
    if (this.closed) return;

    let polls = 0;
    this.pollTimer = setInterval(() => {
      if (this.queued || Date.now() < this.pausedUntil) return;
      polls += 1;
      void this.refresh(polls % POLLS_PER_ORDER_REFRESH === 0).catch(() => undefined);
    }, ACCOUNT_POLL_MS);
    this.trackStream(this.openPrivateStream());
  }

  listAccounts = async () => [this.account];

  listInstruments = async () => [...this.instruments.values()];

  getAccountState = () => this.refresh(true);

  subscribeAccountState = (_accountId: string, onUpdate: (state: ExecutionAccountState) => void) =>
    this.accountListeners.subscribe(onUpdate);

  subscribeOrderUpdates = (onUpdate: (update: OrderUpdate) => void) => this.orderListeners.subscribe(onUpdate);

  subscribeFills = (onFill: (fill: ExecutionFill) => void) => this.fillListeners.subscribe(onFill);

  subscribeExecutionStatus = (onStatus: (status: ExecutionStatus) => void) => {
    onStatus(this.status);
    return this.statusListeners.subscribe(onStatus);
  };

  subscribeQuote = (symbol: string, onQuote: (quote: ExecutionQuote | null) => void) => {
    let latest: ExecutionQuote | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Busy books change hundreds of times per second.
    const stream = this.openQuoteStream(this.getInstrument(symbol), quote => {
      latest = quote;
      timer ??= setTimeout(() => {
        timer = undefined;
        onQuote(latest);
      }, QUOTE_INTERVAL_MS);
    });
    const tracked = this.trackStream({
      close: () => {
        clearTimeout(timer);
        stream.close();
      },
    });
    return { close: () => { tracked.close(); this.streams.delete(tracked); } };
  };

  placeOrder = async (request: OrderRequest): Promise<OrderUpdate> => {
    const order = this.prepareOrder(request);
    if (request.takeProfitPrice || request.stopLossPrice) await this.assertBracketAllowed(order);
    try {
      const update = await this.submitOrder(order);
      this.orders.set(update.orderId, update);
      return update;
    } finally {
      // Also after a failure: a request that timed out may have been accepted.
      this.requestRefresh(true);
    }
  };

  cancelOrder = async (orderId: string): Promise<OrderUpdate> => {
    if (!this.orders.has(orderId)) await this.refresh(true);
    const order = this.orders.get(orderId);
    if (!order) throw new ExchangeError('The order is no longer working.');
    try {
      await this.submitCancel(order);
      this.orders.delete(orderId);
      return { ...order, status: 'cancelled' };
    } finally {
      this.requestRefresh(true);
    }
  };

  cancelAll = async (symbol?: string): Promise<void> => {
    const bySymbol = new Map<string, OrderUpdate[]>();
    for (const order of await this.fetchOrders()) {
      bySymbol.set(order.symbol, [...bySymbol.get(order.symbol) ?? [], order]);
    }
    try {
      await this.runAll([...bySymbol]
        .filter(([orderSymbol]) => !symbol || orderSymbol === symbol)
        .map(([orderSymbol, orders]) => () => this.submitCancelSymbol(orderSymbol, orders)));
    } finally {
      this.requestRefresh(true);
    }
  };

  flatten = async (symbol?: string): Promise<void> => {
    // Cancel first so an entry cannot reopen a position. A failed cancellation
    // must not stop the exits, so errors are reported at the end.
    const exitPositions = async () => {
      const { positions } = await this.fetchAccount();
      await this.runAll(positions
        .filter(position => position.side !== 'flat' && (!symbol || position.symbol === symbol))
        .map(position => () => this.closePosition(position as ClosePositionRequest)));
    };
    await this.runAll([() => this.cancelAll(symbol), exitPositions]);
  };

  closePosition = async ({ symbol, side, quantity }: ClosePositionRequest): Promise<void> => {
    await this.placeOrder({ symbol, side: closingSide(side), quantity, orderType: 'market', reduceOnly: true });
  };

  setProtection = async ({ symbol, side, takeProfitPrice, stopLossPrice }: PositionProtectionRequest): Promise<void> => {
    const { tickSize } = this.getInstrument(symbol);
    const format = (price?: number | null) => price ? toDecimalString(roundToStep(price, tickSize), tickSize) : price as null | undefined;
    try {
      await this.submitProtection({ symbol, side, takeProfit: format(takeProfitPrice), stopLoss: format(stopLossPrice) });
    } finally {
      this.requestRefresh(true);
    }
  };

  modifyOrder = async (order: OrderUpdate, price: number): Promise<void> => {
    const instrument = this.getInstrument(order.symbol);
    try {
      await this.submitModify(order, instrument, toDecimalString(roundToStep(price, instrument.tickSize), instrument.tickSize));
    } finally {
      this.requestRefresh(true);
    }
  };

  close = (): void => {
    this.closed = true;
    clearInterval(this.pollTimer);
    clearTimeout(this.eventTimer);
    this.streams.forEach(stream => stream.close());
    this.streams.clear();
    this.accountListeners.clear();
    this.orderListeners.clear();
    this.fillListeners.clear();
    this.statusListeners.clear();
  };

  protected getInstrument(symbol: string): ExecutionInstrument {
    const instrument = this.instruments.get(symbol);
    if (!instrument) throw new ExchangeError(`${symbol} is not available on ${this.sourceName}.`);
    return instrument;
  }

  protected emitFill(fill: ExecutionFill): void {
    this.fillListeners.emit({ ...fill, accountId: this.account.id });
  }

  protected emitOrder(update: OrderUpdate): void {
    this.orderListeners.emit({ ...update, accountId: this.account.id });
  }

  /** Runs tasks in order, even after a failure, then throws the collected errors. */
  protected async runAll(tasks: Array<() => Promise<unknown>>): Promise<void> {
    const errors: string[] = [];
    for (const task of tasks) {
      try {
        await task();
      } catch (error) {
        errors.push(getErrorMessage(error, 'Unknown exchange error'));
      }
    }
    if (errors.length) throw new ExchangeError([...new Set(errors)].join(' '));
  }

  /** Requests a snapshot soon. Bursts of stream events share one. */
  protected requestRefresh(includeOrders: boolean): void {
    this.queuedOrders ||= includeOrders;
    if (this.closed) return;
    this.eventTimer ??= setTimeout(() => {
      this.eventTimer = undefined;
      void this.refresh(false).catch(() => undefined);
    }, Math.max(EVENT_REFRESH_MS, this.pausedUntil - Date.now()));
  }

  /** Loads a snapshot that starts after this call. Concurrent calls share it. */
  private refresh(includeOrders: boolean): Promise<ExecutionAccountState> {
    this.queuedOrders ||= includeOrders;
    this.queued ??= this.running.catch(() => undefined).then(() => {
      const withOrders = this.queuedOrders;
      this.queued = null;
      this.queuedOrders = false;
      const load = this.loadState(withOrders);
      this.running = load;
      return load;
    });
    return this.queued;
  }

  private async loadState(includeOrders: boolean): Promise<ExecutionAccountState> {
    try {
      // Orders first: a position seen as closed was then closed after them.
      if (includeOrders) {
        const orders = await this.fetchOrders();
        this.orders.clear();
        orders.forEach(order => this.orders.set(order.orderId, { ...order, accountId: this.account.id }));
      }
      const snapshot = await this.fetchAccount();
      const previous = this.state;
      const next = this.buildState(snapshot);
      if (this.closed) return next;
      this.state = next;
      this.setStatus({ state: 'live' });
      this.accountListeners.emit(next);
      this.afterSnapshot?.(previous, next);
      return next;
    } catch (error) {
      if (error instanceof ExchangeError && error.retryAfterMs) this.pausedUntil = Date.now() + error.retryAfterMs;
      this.setStatus({ state: 'degraded', message: getErrorMessage(error, 'Account updates are unavailable.') });
      throw error;
    }
  }

  private buildState({ balances, positions, marginUsed, sharedCollateral }: ExchangeAccountSnapshot): ExecutionAccountState {
    const usdBalances = balances.filter(item => USD_ASSETS.has(item.asset));
    const sum = (key: 'balance' | 'equity' | 'available') => usdBalances.reduce((total, item) => total + (item[key] ?? 0), 0);
    const orders = [...this.orders.values()].filter(order => order.status === 'working' || order.status === 'partially-filled');
    const unrealizedPnL = positions.reduce((total, position) => total + (position.unrealizedPnL ?? 0), 0);
    const updatedAt = Math.floor(Date.now() / 1000);
    return {
      account: this.account,
      balance: sum('balance'),
      equity: sharedCollateral ? sharedCollateral.equity : sum('equity'),
      buyingPower: sharedCollateral ? sharedCollateral.available : sum('available'),
      sharedCollateral: sharedCollateral !== undefined,
      marginUsed,
      unrealizedPnL,
      balances,
      positions,
      orders,
      statistics: { unrealizedPnL, openPositions: positions.length, workingOrders: orders.length, updatedAt },
      updatedAt,
    };
  }

  private setStatus(status: ExecutionStatus): void {
    if (this.closed || (status.state === this.status.state && status.message === this.status.message)) return;
    this.status = status;
    this.statusListeners.emit(status);
  }

  private trackStream<T extends { close: () => void }>(stream: T): T {
    this.streams.add(stream);
    return stream;
  }

  private prepareOrder(request: OrderRequest): PreparedOrder {
    const instrument = this.getInstrument(request.symbol);
    const { tickSize, quantityStep, minQuantity } = instrument;
    const quantity = floorToStep(request.quantity, quantityStep);
    if (!(quantity > 0)) throw new ExchangeError(`The minimum size is ${minQuantity ?? quantityStep} ${instrument.baseAsset ?? ''}`.trimEnd() + '.');
    const format = (price?: number) => price === undefined ? undefined : toDecimalString(roundToStep(price, tickSize), tickSize);
    return {
      request: { ...request, quantity },
      instrument,
      quantity: toDecimalString(quantity, quantityStep),
      limitPrice: format(request.limitPrice),
      stopPrice: format(request.stopPrice),
      takeProfitPrice: format(request.takeProfitPrice),
      stopLossPrice: format(request.stopLossPrice),
    };
  }

  /** In one-way mode an opposite order nets, so its TP/SL could guard the wrong position. */
  private async assertBracketAllowed({ request, instrument }: PreparedOrder): Promise<void> {
    if (request.reduceOnly || (request.orderType !== 'market' && request.orderType !== 'limit')) {
      throw new ExchangeError('TP/SL can only be attached to market and limit entries.');
    }
    const opposite = this.state?.positions.some(position =>
      position.symbol === request.symbol && position.side !== targetPosition(request));
    if (opposite && !await this.isHedgeMode(instrument)) {
      throw new ExchangeError('TP/SL cannot be attached to an order against the open position. Close that position first.');
    }
  }
}
