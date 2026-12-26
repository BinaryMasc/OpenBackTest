import type { ExecutionCapabilities, ExecutionConnection, ExecutionInstrument, ExecutionQuote, OrderUpdate } from '../execution';
import type { ExecutionConnectOptions } from '../executionRegistry';
import { BitgetClient } from './bitgetClient';
import {
  BITGET_PRODUCTS,
  mapAccount,
  mapContract,
  mapFill,
  mapOrder,
  mapPlanOrder,
  mapPosition,
  parsePlanOrderId,
  toPlanOrderId,
  type BitgetAccount,
  type BitgetContract,
  type BitgetFill,
  type BitgetInstrument,
  type BitgetOrder,
  type BitgetPlanOrder,
  type BitgetPosition,
} from './bitgetMapping';
import { closingSide, ExchangeExecution, targetPosition, type PreparedOrder } from './exchangeExecution';
import { ExchangeError, parseExchangeJson } from './http';
import { openReconnectingSocket } from './reconnectingSocket';
import { createSigner } from './signing';

export const BITGET_EXECUTION_ID = 'bitget';

const HEARTBEAT = { message: 'ping', intervalMs: 25_000 };
const MAX_SILENCE_MS = 60_000;
const MAX_BATCH = 50;
/** Last traded price, the same trigger that the Binance adapter uses. */
const TRIGGER_TYPE = 'fill_price';
const PRIVATE_CHANNELS = ['orders', 'orders-algo', 'fill'];

interface SymbolConfig { posMode: string; marginMode: string }
interface OrderResult { orderId?: string; clientOid?: string }
interface BatchResult { failureList?: Array<{ errorMsg?: string }> }
interface StreamMessage<T> {
  event?: string;
  msg?: string;
  action?: string;
  arg?: { channel?: string };
  data?: T[];
}

/** Bitget USDT-M and USDC-M futures trading for classic accounts. */
export class BitgetExecution extends ExchangeExecution {
  readonly sourceId = BITGET_EXECUTION_ID;
  readonly sourceName = 'Bitget Futures';
  readonly capabilities: ExecutionCapabilities = {
    orderTypes: ['market', 'limit', 'stop'],
    bestPrice: true,
    postOnly: true,
    reduceOnly: true,
    bracket: true,
  };

  private readonly client: BitgetClient;
  private readonly seenTrades = new Set<string>();

  private constructor(client: BitgetClient) {
    const environment = client.isDemo ? 'demo' : 'live';
    super({ id: `bitget-${environment}`, displayName: `Bitget Futures (${environment})` });
    this.client = client;
  }

  static async connect({ credentials, environment }: ExecutionConnectOptions): Promise<ExecutionConnection> {
    const { apiKey, apiSecret, passphrase } = credentials;
    const client = new BitgetClient({ apiKey, passphrase }, await createSigner(apiSecret), environment !== 'live');
    await client.syncClock();
    const connection = new BitgetExecution(client);
    try {
      await connection.start();
      return connection;
    } catch (error) {
      connection.close();
      throw error;
    }
  }

  protected async fetchInstruments(): Promise<ExecutionInstrument[]> {
    const products = await Promise.all(BITGET_PRODUCTS.map(async productType => {
      const contracts = await this.client.get<BitgetContract[]>('/api/v2/mix/market/contracts', { productType });
      return contracts
        .filter(item => item.symbolStatus === 'normal' && item.symbolType === 'perpetual')
        .map(item => mapContract(item, productType));
    }));
    return products.flat();
  }

  protected async fetchAccount() {
    const products = await Promise.all(BITGET_PRODUCTS.map(async productType => {
      const [accounts, positions] = await Promise.all([
        this.client.get<BitgetAccount[] | null>('/api/v2/mix/account/accounts', { productType }),
        this.client.get<BitgetPosition[] | null>('/api/v2/mix/position/all-position', {
          productType, marginCoin: productType === 'USDT-FUTURES' ? 'USDT' : 'USDC',
        }),
      ]);
      return { accounts: accounts ?? [], positions: (positions ?? []).filter(item => Number(item.total) > 0) };
    }));
    const positions = products.flatMap(product => product.positions);
    return {
      balances: products.flatMap(product => product.accounts).map(mapAccount).filter(item => item.equity !== 0),
      positions: positions.map(mapPosition),
      marginUsed: positions.reduce((total, item) => total + Number(item.marginSize), 0),
    };
  }

  protected async fetchOrders(): Promise<OrderUpdate[]> {
    const products = await Promise.all(BITGET_PRODUCTS.map(async productType => {
      const [orders, triggers, protections] = await Promise.all([
        this.client.get<{ entrustedList: BitgetOrder[] | null }>('/api/v2/mix/order/orders-pending', { productType }),
        this.fetchPlans(productType, 'normal_plan'),
        this.fetchPlans(productType, 'profit_loss'),
      ]);
      return [...(orders.entrustedList ?? []).map(mapOrder), ...[...triggers, ...protections].map(mapPlanOrder)];
    }));
    return products.flat();
  }

  protected async isHedgeMode(instrument: ExecutionInstrument): Promise<boolean> {
    return (await this.fetchConfig(instrument as BitgetInstrument)).posMode === 'hedge_mode';
  }

  protected async submitOrder(order: PreparedOrder): Promise<OrderUpdate> {
    const { request, quantity } = order;
    const instrument = order.instrument as BitgetInstrument;
    const config = await this.fetchConfig(instrument);
    const isHedged = config.posMode === 'hedge_mode';
    const position = targetPosition(request);
    const common = {
      ...this.contractParams(instrument),
      clientOid: request.clientOrderId,
      size: quantity,
    };
    const toUpdate = (result: OrderResult, planType?: string): OrderUpdate => {
      // One-way reduce-only orders may be acknowledged with the client id alone.
      const orderId = result.orderId ?? result.clientOid ?? request.clientOrderId ?? '';
      return {
        ...request,
        orderId: planType ? toPlanOrderId(planType, orderId) : orderId,
        status: request.orderType === 'market' ? 'pending' : 'working',
        filledQuantity: 0,
      };
    };

    const isTrigger = request.orderType !== 'market' && request.orderType !== 'limit';
    if (isTrigger && request.reduceOnly && request.orderType !== 'stop-limit') {
      const planType = request.orderType === 'stop' ? 'loss_plan' : 'profit_plan';
      return toUpdate(await this.client.post<OrderResult>('/api/v2/mix/order/place-tpsl-order', {
        ...common,
        planType,
        triggerPrice: order.stopPrice,
        triggerType: TRIGGER_TYPE,
        holdSide: this.getHoldSide(position, isHedged),
      }), planType);
    }

    const entry = {
      ...common,
      marginMode: config.marginMode,
      // Hedge mode names the position with `side` and the action with `tradeSide`.
      ...(isHedged
        ? { side: position === 'long' ? 'buy' : 'sell', tradeSide: request.reduceOnly ? 'close' : 'open' }
        : { side: request.side, ...(request.reduceOnly && { reduceOnly: 'YES' }) }),
    };

    if (isTrigger) {
      return toUpdate(await this.client.post<OrderResult>('/api/v2/mix/order/place-plan-order', {
        ...entry,
        planType: 'normal_plan',
        triggerPrice: order.stopPrice,
        triggerType: TRIGGER_TYPE,
        orderType: request.orderType === 'stop-limit' ? 'limit' : 'market',
        ...(request.orderType === 'stop-limit' && { price: order.limitPrice }),
      }), 'normal_plan');
    }

    const price = request.bestPrice ? await this.fetchBestPrice(instrument, request.side, request.bestPrice) : order.limitPrice;
    const result = await this.client.post<OrderResult>('/api/v2/mix/order/place-order', {
      ...entry,
      orderType: request.orderType,
      ...(request.orderType === 'limit' && { price, force: request.postOnly ? 'post_only' : 'gtc' }),
      presetStopSurplusPrice: order.takeProfitPrice,
      presetStopLossPrice: order.stopLossPrice,
    });
    return { ...toUpdate(result), limitPrice: price === undefined ? undefined : Number(price) };
  }

  protected async submitCancel(order: OrderUpdate): Promise<void> {
    const instrument = this.getInstrument(order.symbol) as BitgetInstrument;
    const plan = parsePlanOrderId(order.orderId);
    if (plan) await this.cancelPlans(instrument, plan.planType, [plan.orderId]);
    else await this.client.post('/api/v2/mix/order/cancel-order', { ...this.contractParams(instrument), orderId: order.orderId });
  }

  protected submitCancelSymbol(symbol: string, orders: OrderUpdate[]): Promise<void> {
    const instrument = this.getInstrument(symbol) as BitgetInstrument;
    const regular: string[] = [];
    const plans = new Map<string, string[]>();
    for (const { orderId } of orders) {
      const plan = parsePlanOrderId(orderId);
      if (plan) plans.set(plan.planType, [...plans.get(plan.planType) ?? [], plan.orderId]);
      else regular.push(orderId);
    }
    return this.runAll([
      ...this.inBatches(regular, orderIds => this.cancelBatch('/api/v2/mix/order/batch-cancel-orders', instrument, orderIds)),
      ...[...plans].flatMap(([planType, ids]) => this.inBatches(ids, orderIds => this.cancelPlans(instrument, planType, orderIds))),
    ]);
  }

  protected async submitModify(order: OrderUpdate, contract: ExecutionInstrument, price: string): Promise<void> {
    const instrument = contract as BitgetInstrument;
    const plan = parsePlanOrderId(order.orderId);
    if (!plan) {
      // Bitget cancels and re-creates the order, so only the open part is sent.
      await this.client.post('/api/v2/mix/order/modify-order', {
        ...this.contractParams(instrument),
        orderId: order.orderId,
        newClientOid: crypto.randomUUID(),
        newSize: String(Number((order.quantity - order.filledQuantity).toFixed(12))),
        newPrice: price,
        newPresetStopSurplusPrice: order.takeProfitPrice?.toString(),
        newPresetStopLossPrice: order.stopLossPrice?.toString(),
      });
    } else if (plan.planType === 'normal_plan') {
      await this.client.post('/api/v2/mix/order/modify-plan-order', {
        ...this.contractParams(instrument),
        orderId: plan.orderId,
        newSize: String(order.quantity),
        newTriggerPrice: price,
      });
    } else {
      await this.modifyProtection(instrument, plan.orderId, price, order.closesPosition ? '' : String(order.quantity));
    }
  }

  protected async submitProtection({ symbol, side, takeProfit, stopLoss }: {
    symbol: string; side: 'long' | 'short'; takeProfit?: string | null; stopLoss?: string | null;
  }): Promise<void> {
    const instrument = this.getInstrument(symbol) as BitgetInstrument;
    const [isHedged, plans] = await Promise.all([
      this.isHedgeMode(instrument),
      this.fetchPlans(instrument.productType, 'profit_loss', symbol),
    ]);
    const setLeg = async (planType: 'pos_profit' | 'pos_loss', triggerPrice: string | null) => {
      const existing = plans.find(plan =>
        plan.planType === planType && (!isHedged || mapPlanOrder(plan).side === closingSide(side)));
      if (triggerPrice === null) {
        if (existing) await this.cancelPlans(instrument, planType, [existing.orderId]);
      } else if (existing) {
        await this.modifyProtection(instrument, existing.orderId, triggerPrice, '');
      } else {
        await this.client.post('/api/v2/mix/order/place-tpsl-order', {
          ...this.contractParams(instrument),
          planType,
          triggerPrice,
          triggerType: TRIGGER_TYPE,
          holdSide: this.getHoldSide(side, isHedged),
        });
      }
    };
    await this.runAll([
      ...(stopLoss !== undefined ? [() => setLeg('pos_loss', stopLoss)] : []),
      ...(takeProfit !== undefined ? [() => setLeg('pos_profit', takeProfit)] : []),
    ]);
  }

  protected openPrivateStream() {
    const connectedAt = Date.now();
    return openReconnectingSocket({
      url: () => this.getStreamUrl('private'),
      heartbeat: HEARTBEAT,
      maxSilenceMs: MAX_SILENCE_MS,
      onOpen: send => {
        void this.client.createLogin().then(send);
        // Catch up on anything that happened while disconnected.
        this.requestRefresh(true);
      },
      onMessage: (text, send) => {
        if (text === 'pong') return;
        const message = parseExchangeJson<StreamMessage<BitgetFill>>(text);
        if (message.event === 'login') {
          send(JSON.stringify({
            op: 'subscribe',
            args: BITGET_PRODUCTS.flatMap(instType => PRIVATE_CHANNELS.map(channel => ({ instType, channel, instId: 'default' }))),
          }));
          return;
        }
        if (!message.data) return;
        if (message.arg?.channel === 'fill') {
          // A reconnect replays recent fills.
          message.data
            .filter(fill => Number(fill.cTime) >= connectedAt && !this.seenTrades.has(fill.tradeId))
            .forEach(fill => {
              this.seenTrades.add(fill.tradeId);
              this.emitFill(mapFill(fill));
            });
        }
        this.requestRefresh(true);
      },
    });
  }

  protected openQuoteStream(contract: ExecutionInstrument, onQuote: (quote: ExecutionQuote | null) => void) {
    const { productType: instType, symbol: instId } = contract as BitgetInstrument;
    return openReconnectingSocket({
      url: () => this.getStreamUrl('public'),
      heartbeat: HEARTBEAT,
      maxSilenceMs: MAX_SILENCE_MS,
      onOpen: send => send(JSON.stringify({ op: 'subscribe', args: [{ instType, channel: 'ticker', instId }] })),
      onDisconnect: () => onQuote(null),
      onMessage: text => {
        if (text === 'pong') return;
        const ticker = (JSON.parse(text) as StreamMessage<{ bidPr: string; askPr: string }>).data?.[0];
        if (Number(ticker?.bidPr) > 0 && Number(ticker?.askPr) > 0) {
          onQuote({ bid: Number(ticker!.bidPr), ask: Number(ticker!.askPr) });
        }
      },
    });
  }

  private getStreamUrl(scope: 'public' | 'private'): string {
    return `wss://${this.client.isDemo ? 'wspap' : 'ws'}.bitget.com/v2/ws/${scope}`;
  }

  private contractParams({ symbol, productType, marginAsset }: BitgetInstrument) {
    return { symbol, productType, marginCoin: marginAsset };
  }

  private getHoldSide(side: 'long' | 'short', isHedged: boolean): string {
    return isHedged ? side : side === 'long' ? 'buy' : 'sell';
  }

  /** Read for every order, because the modes can be changed on the exchange. */
  private fetchConfig(instrument: BitgetInstrument): Promise<SymbolConfig> {
    return this.client.get<SymbolConfig>('/api/v2/mix/account/account', this.contractParams(instrument));
  }

  private async fetchPlans(productType: string, planType: string, symbol?: string): Promise<BitgetPlanOrder[]> {
    const { entrustedList } = await this.client.get<{ entrustedList: BitgetPlanOrder[] | null }>(
      '/api/v2/mix/order/orders-plan-pending',
      { productType, planType, ...(symbol && { symbol }) }
    );
    return entrustedList ?? [];
  }

  /** Bitget v2 has no best-price order, so the current quote becomes the limit. */
  private async fetchBestPrice({ symbol, productType }: BitgetInstrument, side: 'buy' | 'sell', mode: 'join' | 'cross'): Promise<string> {
    const [ticker] = await this.client.get<Array<{ bidPr: string; askPr: string }>>('/api/v2/mix/market/ticker', { symbol, productType });
    const price = (side === 'buy') === (mode === 'join') ? ticker?.bidPr : ticker?.askPr;
    if (!(Number(price) > 0)) throw new ExchangeError(`No current quote for ${symbol}.`);
    return price;
  }

  private async modifyProtection(instrument: BitgetInstrument, orderId: string, triggerPrice: string, size: string): Promise<void> {
    await this.client.post('/api/v2/mix/order/modify-tpsl-order', {
      ...this.contractParams(instrument), orderId, triggerPrice, triggerType: TRIGGER_TYPE, size,
    });
  }

  private cancelPlans(instrument: BitgetInstrument, planType: string, orderIds: string[]): Promise<void> {
    return this.cancelBatch('/api/v2/mix/order/cancel-plan-order', instrument, orderIds, { planType });
  }

  /** Batch endpoints answer with success even when single orders fail. */
  private async cancelBatch(path: string, instrument: BitgetInstrument, orderIds: string[], extra = {}): Promise<void> {
    const { failureList } = await this.client.post<BatchResult>(path, {
      ...this.contractParams(instrument), ...extra, orderIdList: orderIds.map(orderId => ({ orderId })),
    });
    if (failureList?.length) {
      throw new ExchangeError(`Bitget could not cancel ${failureList.length} order(s): ${failureList[0].errorMsg ?? 'no reason given'}`);
    }
  }

  private inBatches(ids: string[], run: (batch: string[]) => Promise<void>): Array<() => Promise<void>> {
    const tasks: Array<() => Promise<void>> = [];
    for (let start = 0; start < ids.length; start += MAX_BATCH) tasks.push(() => run(ids.slice(start, start + MAX_BATCH)));
    return tasks;
  }
}
