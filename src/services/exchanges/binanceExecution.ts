import type {
  ExecutionAccountState,
  ExecutionCapabilities,
  ExecutionConnection,
  ExecutionInstrument,
  ExecutionQuote,
  OrderUpdate,
} from '../execution';
import type { ExecutionConnectOptions } from '../executionRegistry';
import { getErrorMessage } from '../../lib/errors';
import { detectAccountApi, type BinanceAccountApi, type BinanceAccountConfig } from './binanceAccountApi';
import { BinanceClient } from './binanceClient';
import {
  getAlgoId,
  mapAlgoOrder,
  mapFill,
  mapInstrument,
  mapOrder,
  mapPosition,
  type BinanceAlgoOrder,
  type BinanceOrder,
  type BinanceOrderEvent,
  type BinancePosition,
  type BinanceSymbol,
} from './binanceMapping';
import { closingSide, ExchangeExecution, targetPosition, type PreparedOrder } from './exchangeExecution';
import { ExchangeError, getProxyUrl, parseExchangeJson } from './http';
import { openReconnectingSocket } from './reconnectingSocket';
import { createSigner } from './signing';

export const BINANCE_EXECUTION_ID = 'binance';

const LISTEN_KEY_RENEWAL_MS = 30 * 60_000;
const QUOTE_SILENCE_MS = 60_000;
/** Identifies TP/SL orders created here, so clean-up never touches other ones. */
const PROTECTION_PREFIX = 'obt-tpsl-';
const DUPLICATE_PROTECTION = '-4130';

const ENVIRONMENTS = {
  live: { rest: () => 'https://fapi.binance.com', stream: 'wss://fstream.binance.com' },
  // The demo host rejects the CORS preflight of orders.
  demo: { rest: () => getProxyUrl('binance-demo'), stream: 'wss://demo-fstream.binance.com' },
};

/** Portfolio Margin streams also carry COIN-M events, whose order ids are unrelated. */
interface UserEvent { e?: string; fs?: string; o?: unknown; ao?: unknown }
interface AlgoEvent { aid: string | number; X: string; s: string; S: string; rm?: string }
interface PendingBracket { symbol: string; side: 'long' | 'short'; takeProfit?: string; stopLoss?: string }
type Leg = 'take-profit' | 'stop';

/**
 * Binance USD-M Futures trading, for regular and Portfolio Margin accounts.
 *
 * Binance cannot attach TP/SL to an order, so this connection does three jobs
 * itself: it sends a limit entry's TP/SL when the entry fills, replaces a leg
 * without leaving the position unprotected, and cancels the surviving leg once
 * the position closes.
 */
export class BinanceExecution extends ExchangeExecution {
  readonly sourceId = BINANCE_EXECUTION_ID;
  readonly sourceName = 'Binance Futures';
  readonly capabilities: ExecutionCapabilities = {
    orderTypes: ['market', 'limit', 'stop'],
    bestPrice: true,
    postOnly: true,
    reduceOnly: true,
    bracket: true,
  };

  private readonly client: BinanceClient;
  private readonly api: BinanceAccountApi;
  private readonly streamUrl: string;
  private config: BinanceAccountConfig = { dualSidePosition: false, multiAssetsMargin: false };
  private readonly pendingBrackets = new Map<string, PendingBracket>();

  private constructor(client: BinanceClient, api: BinanceAccountApi, streamUrl: string, environment: string) {
    super({ id: `binance-${environment}`, displayName: `${api.label} (${environment})` });
    this.client = client;
    this.api = api;
    this.streamUrl = streamUrl;
  }

  static async connect({ credentials, environment }: ExecutionConnectOptions): Promise<ExecutionConnection> {
    const name = environment === 'live' ? 'live' : 'demo';
    const { rest, stream } = ENVIRONMENTS[name];
    const client = new BinanceClient(rest(), credentials.apiKey, await createSigner(credentials.apiSecret));
    await client.syncClock();
    const connection = new BinanceExecution(client, await detectAccountApi(client, name === 'live'), stream, name);
    try {
      await connection.start();
      return connection;
    } catch (error) {
      connection.close();
      throw error;
    }
  }

  protected async fetchInstruments(): Promise<ExecutionInstrument[]> {
    const { symbols } = await this.client.unsigned<{ symbols: BinanceSymbol[] }>('GET', '/fapi/v1/exchangeInfo');
    return symbols.filter(item => item.status === 'TRADING').map(mapInstrument);
  }

  protected async fetchAccount() {
    const [capital, positions] = await Promise.all([
      this.api.fetchCapital(this.client, this.config),
      this.client.signed<BinancePosition[]>('GET', this.api.paths.positions),
    ]);
    return { ...capital, positions: positions.filter(item => Number(item.positionAmt) !== 0).map(mapPosition) };
  }

  protected async fetchOrders(): Promise<OrderUpdate[]> {
    const { paths } = this.api;
    const [orders, algoOrders, config] = await Promise.all([
      this.client.signed<BinanceOrder[]>('GET', paths.openOrders),
      this.client.signed<BinanceAlgoOrder[]>('GET', paths.openAlgoOrders),
      // The user can change the position mode on the exchange at any time.
      this.client.signed<BinanceAccountConfig>('GET', paths.accountConfig),
    ]);
    this.config = config;
    const working = orders.map(mapOrder);
    await this.reconcileBrackets(working);
    return [...working.map(order => this.withPendingBracket(order)), ...algoOrders.map(mapAlgoOrder)];
  }

  protected async isHedgeMode(): Promise<boolean> {
    return this.config.dualSidePosition;
  }

  protected async submitOrder(order: PreparedOrder): Promise<OrderUpdate> {
    const { request, quantity } = order;
    const common = {
      symbol: request.symbol,
      side: request.side.toUpperCase(),
      quantity,
      ...this.positionParams(targetPosition(request), request.reduceOnly),
    };

    if (request.orderType !== 'market' && request.orderType !== 'limit') {
      return mapAlgoOrder(await this.client.signed<BinanceAlgoOrder>('POST', this.api.paths.algoOrder, {
        ...common,
        algoType: 'CONDITIONAL',
        type: request.orderType === 'stop-limit' ? 'STOP' : request.orderType === 'stop' ? 'STOP_MARKET' : 'TAKE_PROFIT_MARKET',
        triggerPrice: order.stopPrice,
        ...(request.orderType === 'stop-limit' && { price: order.limitPrice, timeInForce: 'GTC' }),
      }));
    }

    const response = await this.client.signed<BinanceOrder>('POST', this.api.paths.order, {
      ...common,
      type: request.orderType.toUpperCase(),
      newClientOrderId: request.clientOrderId,
      newOrderRespType: 'RESULT',
      ...(request.orderType === 'limit' && {
        timeInForce: request.postOnly ? 'GTX' : 'GTC',
        ...(request.bestPrice
          ? { priceMatch: request.bestPrice === 'join' ? 'QUEUE' : 'OPPONENT' }
          : { price: order.limitPrice }),
      }),
    });

    const update = mapOrder(response);
    if (order.takeProfitPrice || order.stopLossPrice) {
      this.pendingBrackets.set(update.orderId, {
        symbol: request.symbol,
        side: targetPosition(request),
        takeProfit: order.takeProfitPrice,
        stopLoss: order.stopLossPrice,
      });
      if (update.filledQuantity > 0) await this.sendBracket(update.orderId);
    }
    return this.withPendingBracket(update);
  }

  protected async submitCancel(order: OrderUpdate): Promise<void> {
    const algoId = getAlgoId(order.orderId);
    if (algoId) await this.client.signed('DELETE', this.api.paths.algoOrder, { algoId });
    else await this.client.signed('DELETE', this.api.paths.order, { symbol: order.symbol, orderId: order.orderId });
  }

  protected submitCancelSymbol(symbol: string): Promise<void> {
    return this.runAll([
      () => this.client.signed('DELETE', this.api.paths.allOpenOrders, { symbol }),
      () => this.client.signed('DELETE', this.api.paths.allOpenAlgoOrders, { symbol }),
    ]);
  }

  protected async submitModify(order: OrderUpdate, instrument: ExecutionInstrument, price: string): Promise<void> {
    if (order.closesPosition && (order.orderType === 'stop' || order.orderType === 'take-profit')) {
      await this.replaceLeg(order.symbol, order.side === 'sell' ? 'long' : 'short', order.orderType, price);
      return;
    }
    if (!getAlgoId(order.orderId)) {
      await this.client.signed('PUT', this.api.paths.order, {
        symbol: order.symbol,
        side: order.side.toUpperCase(),
        orderId: order.orderId,
        quantity: order.quantity,
        price,
      });
      return;
    }
    // Conditional orders cannot be amended. Reducing orders may overlap, so the
    // replacement goes first and the position keeps its stop throughout.
    const place = () => this.submitOrder({
      request: { ...order, clientOrderId: undefined, takeProfitPrice: undefined, stopLossPrice: undefined },
      instrument,
      quantity: String(order.quantity),
      stopPrice: price,
      limitPrice: order.limitPrice?.toString(),
    });
    if (order.reduceOnly) {
      await place();
      await this.submitCancel(order);
    } else {
      await this.submitCancel(order);
      await place();
    }
  }

  protected submitProtection({ symbol, side, takeProfit, stopLoss }: {
    symbol: string; side: 'long' | 'short'; takeProfit?: string | null; stopLoss?: string | null;
  }): Promise<void> {
    return this.runAll([
      ...(stopLoss !== undefined ? [() => this.replaceLeg(symbol, side, 'stop', stopLoss)] : []),
      ...(takeProfit !== undefined ? [() => this.replaceLeg(symbol, side, 'take-profit', takeProfit)] : []),
    ]);
  }

  protected openPrivateStream() {
    const createListenKey = () => this.client.unsigned<{ listenKey: string }>('POST', this.api.paths.listenKey);
    const socket = openReconnectingSocket({
      // Portfolio Margin documents /pm/ws, but only this path delivers its events.
      url: async () => `${this.streamUrl}/private/ws/${(await createListenKey()).listenKey}`,
      // Catch up on anything that happened while disconnected.
      onOpen: () => this.requestRefresh(true),
      onMessage: text => {
        const event = parseExchangeJson<UserEvent>(text);
        if (event.fs === 'CM') return;
        if (event.e === 'listenKeyExpired') {
          socket.reconnect();
        } else if (event.e === 'ORDER_TRADE_UPDATE') {
          this.handleOrderEvent(event.o as BinanceOrderEvent);
        } else if (event.e === 'ALGO_UPDATE') {
          this.handleAlgoEvent((event.o ?? event.ao) as AlgoEvent);
        } else if (event.e === 'ACCOUNT_UPDATE') {
          this.requestRefresh(false);
        }
      },
    });
    const renewal = setInterval(() => {
      this.client.unsigned('PUT', this.api.paths.listenKey).catch(() => socket.reconnect());
    }, LISTEN_KEY_RENEWAL_MS);
    return {
      close: () => {
        // The key stays valid: other tabs using the same API key share it.
        clearInterval(renewal);
        socket.close();
      },
    };
  }

  protected openQuoteStream({ symbol }: ExecutionInstrument, onQuote: (quote: ExecutionQuote | null) => void) {
    return openReconnectingSocket({
      url: () => `${this.streamUrl}/public/ws/${symbol.toLowerCase()}@bookTicker`,
      maxSilenceMs: QUOTE_SILENCE_MS,
      onDisconnect: () => onQuote(null),
      onMessage: text => {
        const { b, a } = JSON.parse(text) as { b?: string; a?: string };
        if (Number(b) > 0 && Number(a) > 0) onQuote({ bid: Number(b), ask: Number(a) });
      },
    });
  }

  /** Binance keeps the other TP/SL leg after a position closes. It would act on the next one. */
  protected afterSnapshot(previous: ExecutionAccountState | null, next: ExecutionAccountState): void {
    for (const { symbol, side } of previous?.positions ?? []) {
      if (side === 'flat' || next.positions.some(item => item.symbol === symbol && item.side === side)) continue;
      void this.cancelOrphanedLegs(symbol, side).catch(error => {
        this.reportRejection(symbol, closingSide(side),
          `Could not cancel the remaining TP/SL of the closed ${symbol} position. ${getErrorMessage(error, '')}`);
      });
    }
  }

  private positionParams(side: 'long' | 'short', reduceOnly?: boolean) {
    if (this.config.dualSidePosition) return { positionSide: side.toUpperCase() };
    return reduceOnly ? { reduceOnly: true } : {};
  }

  private withPendingBracket(order: OrderUpdate): OrderUpdate {
    const bracket = this.pendingBrackets.get(order.orderId);
    return bracket ? {
      ...order,
      bracketPending: true,
      takeProfitPrice: bracket.takeProfit ? Number(bracket.takeProfit) : undefined,
      stopLossPrice: bracket.stopLoss ? Number(bracket.stopLoss) : undefined,
    } : order;
  }

  private handleOrderEvent(event: BinanceOrderEvent): void {
    if (event.x === 'TRADE') this.emitFill(mapFill(event));
    const orderId = String(event.i);
    if (Number(event.z) > 0) void this.sendBracket(orderId);
    this.requestRefresh(true);
  }

  private handleAlgoEvent(event: AlgoEvent): void {
    if (event.X === 'REJECTED') {
      this.reportRejection(event.s, event.S === 'BUY' ? 'buy' : 'sell',
        `Binance rejected a triggered ${event.s} order: ${event.rm || 'no reason given'}.`);
    }
    this.requestRefresh(true);
  }

  private reportRejection(symbol: string, side: 'buy' | 'sell', rejectReason: string): void {
    this.emitOrder({
      orderId: `rejected-${Date.now()}`, symbol, side, quantity: 0, orderType: 'stop',
      status: 'rejected', filledQuantity: 0, rejectReason,
    });
  }

  /** Finds entries that filled or ended while the stream was not delivering events. */
  private async reconcileBrackets(working: OrderUpdate[]): Promise<void> {
    for (const [orderId, { symbol }] of [...this.pendingBrackets]) {
      const order = working.find(item => item.orderId === orderId)
        ?? mapOrder(await this.client.signed<BinanceOrder>('GET', this.api.paths.order, { symbol, orderId }));
      if (order.filledQuantity > 0) await this.sendBracket(orderId);
      else if (order.status === 'cancelled' || order.status === 'rejected') this.pendingBrackets.delete(orderId);
    }
  }

  /**
   * Sends the TP/SL of an entry on its first fill. The legs close the whole
   * position, so later fills of the same entry are covered too.
   */
  private async sendBracket(orderId: string): Promise<void> {
    const bracket = this.pendingBrackets.get(orderId);
    if (!bracket) return;
    // Removed first: the stream, a snapshot and the order response can all report the fill.
    this.pendingBrackets.delete(orderId);
    try {
      await this.submitProtection(bracket);
    } catch (error) {
      this.reportRejection(bracket.symbol, closingSide(bracket.side),
        `The ${bracket.symbol} entry filled, but its TP/SL is incomplete. Check the position now. ${getErrorMessage(error, '')}`);
    }
    this.requestRefresh(true);
  }

  private async fetchLegs(symbol: string, side: 'long' | 'short'): Promise<OrderUpdate[]> {
    const orders = await this.client.signed<BinanceAlgoOrder[]>('GET', this.api.paths.openAlgoOrders, { symbol });
    return orders
      .filter(order => order.positionSide === 'BOTH' || order.positionSide === side.toUpperCase())
      .map(mapAlgoOrder)
      .filter(order => order.closesPosition && order.side === closingSide(side));
  }

  private async replaceLeg(symbol: string, side: 'long' | 'short', leg: Leg, price: string | null): Promise<void> {
    const existing = (await this.fetchLegs(symbol, side)).filter(order => order.orderType === leg);
    const cancelExisting = () => this.runAll(existing.map(order => () => this.submitCancel(order)));
    if (price === null) return cancelExisting();

    const place = (triggerPrice: string) => this.client.signed('POST', this.api.paths.algoOrder, {
      algoType: 'CONDITIONAL',
      symbol,
      side: closingSide(side).toUpperCase(),
      ...this.positionParams(side),
      type: leg === 'stop' ? 'STOP_MARKET' : 'TAKE_PROFIT_MARKET',
      triggerPrice,
      closePosition: true,
      clientAlgoId: `${PROTECTION_PREFIX}${crypto.randomUUID().slice(0, 18)}`,
    });

    try {
      await place(price);
    } catch (error) {
      const old = existing[0]?.stopPrice;
      if (!(error instanceof ExchangeError) || error.code !== DUPLICATE_PROTECTION || !old) throw error;
      // Only one leg of each kind is allowed. Restore the old one if the new one fails.
      await cancelExisting();
      try {
        await place(price);
      } catch (replacementError) {
        await place(String(old));
        throw replacementError;
      }
      return;
    }
    await cancelExisting();
  }

  private async cancelOrphanedLegs(symbol: string, side: 'long' | 'short'): Promise<void> {
    const legs = (await this.fetchLegs(symbol, side)).filter(order => order.clientOrderId?.startsWith(PROTECTION_PREFIX));
    if (legs.length === 0) return;
    // Read after the legs: if it is flat now, no newer position owns them.
    const positions = await this.client.signed<BinancePosition[]>('GET', this.api.paths.positions, { symbol });
    if (positions.some(item => Number(item.positionAmt) !== 0 && mapPosition(item).side === side)) return;
    await this.runAll(legs.map(order => () => this.submitCancel(order)));
    this.requestRefresh(true);
  }
}
