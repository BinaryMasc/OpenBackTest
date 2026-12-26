import type { ExecutionBalance, ExecutionFill, ExecutionInstrument, ExecutionPosition, OrderStatus, OrderType, OrderUpdate } from '../execution';
import { toNumber, toPrice } from './exchangeExecution';

/** Marks ids from the separate service that holds conditional orders. */
const ALGO_PREFIX = 'algo:';

export interface BinanceSymbol {
  symbol: string;
  status: string;
  contractType: string;
  baseAsset: string;
  marginAsset: string;
  filters: Array<{ filterType: string; tickSize?: string; stepSize?: string; minQty?: string; notional?: string }>;
}

export interface BinanceAccount {
  totalWalletBalance: string;
  totalMarginBalance: string;
  availableBalance: string;
  totalInitialMargin: string;
  assets: Array<{ asset: string; walletBalance: string; marginBalance: string; availableBalance: string }>;
}

export interface BinancePortfolioAccount {
  /** Without the collateral discount that Binance applies to each asset. */
  actualEquity: string;
  accountInitialMargin: string;
  totalAvailableBalance: string;
}

export interface BinancePortfolioBalance {
  asset: string;
  totalWalletBalance: string;
  umUnrealizedPNL: string;
  cmUnrealizedPNL: string;
}

export interface BinancePosition {
  symbol: string;
  positionSide: 'BOTH' | 'LONG' | 'SHORT';
  positionAmt: string;
  entryPrice: string;
  markPrice: string;
  unRealizedProfit: string;
  liquidationPrice: string;
}

export interface BinanceOrder {
  orderId: string | number;
  clientOrderId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  positionSide: 'BOTH' | 'LONG' | 'SHORT';
  type: string;
  status: string;
  origQty: string;
  executedQty: string;
  price: string;
  avgPrice?: string;
  timeInForce?: string;
  reduceOnly: boolean;
}

export interface BinanceAlgoOrder {
  algoId: string | number;
  clientAlgoId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  positionSide: 'BOTH' | 'LONG' | 'SHORT';
  orderType: string;
  algoStatus: string;
  quantity: string;
  triggerPrice: string;
  price?: string;
  closePosition?: boolean;
  reduceOnly: boolean;
}

/** Fields of the ORDER_TRADE_UPDATE stream event that the adapter reads. */
export interface BinanceOrderEvent {
  s: string;
  S: 'BUY' | 'SELL';
  i: string | number;
  x: string;
  X: string;
  l: string;
  L: string;
  z: string;
  n?: string;
  T: number;
}

const ORDER_STATUS: Record<string, OrderStatus> = {
  NEW: 'working',
  PARTIALLY_FILLED: 'partially-filled',
  FILLED: 'filled',
  CANCELED: 'cancelled',
  EXPIRED: 'cancelled',
  EXPIRED_IN_MATCH: 'cancelled',
  REJECTED: 'rejected',
};

const ORDER_TYPE: Record<string, OrderType> = {
  LIMIT: 'limit',
  STOP: 'stop-limit',
  STOP_MARKET: 'stop',
  TRAILING_STOP_MARKET: 'stop',
  TAKE_PROFIT: 'take-profit',
  TAKE_PROFIT_MARKET: 'take-profit',
};

export const toAlgoOrderId = (algoId: string | number) => `${ALGO_PREFIX}${algoId}`;
export const getAlgoId = (orderId: string) => orderId.startsWith(ALGO_PREFIX) ? orderId.slice(ALGO_PREFIX.length) : undefined;

/** Hedge-mode orders omit reduceOnly and state the position they act on instead. */
const isReducing = (order: Pick<BinanceOrder, 'side' | 'positionSide' | 'reduceOnly'>) =>
  order.positionSide === 'BOTH' ? order.reduceOnly : (order.side === 'SELL') === (order.positionSide === 'LONG');

export function mapInstrument(item: BinanceSymbol): ExecutionInstrument {
  const filter = (type: string) => item.filters.find(({ filterType }) => filterType === type);
  return {
    symbol: item.symbol,
    assetType: item.contractType.endsWith('PERPETUAL') ? 'crypto-perpetual' : 'futures',
    contractSize: 1,
    baseAsset: item.baseAsset,
    marginAsset: item.marginAsset,
    tickSize: toNumber(filter('PRICE_FILTER')?.tickSize),
    quantityStep: toNumber(filter('LOT_SIZE')?.stepSize),
    minQuantity: toNumber(filter('LOT_SIZE')?.minQty),
    minNotional: toNumber(filter('MIN_NOTIONAL')?.notional),
  };
}

export function mapBalances(account: BinanceAccount, multiAssetsMargin: boolean): ExecutionBalance[] {
  // With multi-assets margin all collateral is shared and totals are in USD.
  if (multiAssetsMargin) {
    return [{
      asset: 'USDT',
      balance: Number(account.totalWalletBalance),
      equity: Number(account.totalMarginBalance),
      available: Number(account.availableBalance),
    }];
  }
  return account.assets
    .map(item => ({
      asset: item.asset,
      balance: Number(item.walletBalance),
      equity: Number(item.marginBalance),
      available: Number(item.availableBalance),
    }))
    .filter(item => item.balance !== 0 || item.equity !== 0);
}

/** All assets back every position, so only the account has an available amount. */
export function mapPortfolioBalances(balances: BinancePortfolioBalance[]): ExecutionBalance[] {
  return balances
    .map(item => {
      const balance = Number(item.totalWalletBalance);
      return { asset: item.asset, balance, equity: balance + Number(item.umUnrealizedPNL) + Number(item.cmUnrealizedPNL) };
    })
    .filter(item => item.balance !== 0 || item.equity !== 0);
}

export function mapPosition(item: BinancePosition): ExecutionPosition {
  const amount = Number(item.positionAmt);
  return {
    symbol: item.symbol,
    side: item.positionSide === 'BOTH' ? amount > 0 ? 'long' : 'short' : item.positionSide === 'LONG' ? 'long' : 'short',
    quantity: Math.abs(amount),
    averagePrice: toPrice(item.entryPrice),
    markPrice: toPrice(item.markPrice),
    liquidationPrice: toPrice(item.liquidationPrice),
    unrealizedPnL: toNumber(item.unRealizedProfit),
  };
}

export function mapOrder(order: BinanceOrder): OrderUpdate {
  return {
    orderId: String(order.orderId),
    clientOrderId: order.clientOrderId,
    symbol: order.symbol,
    side: order.side === 'BUY' ? 'buy' : 'sell',
    orderType: ORDER_TYPE[order.type] ?? 'market',
    status: ORDER_STATUS[order.status] ?? 'pending',
    quantity: Number(order.origQty),
    filledQuantity: Number(order.executedQty),
    limitPrice: toPrice(order.price),
    averageFillPrice: toPrice(order.avgPrice),
    postOnly: order.timeInForce === 'GTX',
    reduceOnly: isReducing(order),
  };
}

export function mapAlgoOrder(order: BinanceAlgoOrder): OrderUpdate {
  // Orders for the whole position carry no size of their own.
  const closesPosition = order.closePosition ?? !toNumber(order.quantity);
  return {
    orderId: toAlgoOrderId(order.algoId),
    clientOrderId: order.clientAlgoId,
    symbol: order.symbol,
    side: order.side === 'BUY' ? 'buy' : 'sell',
    orderType: ORDER_TYPE[order.orderType] ?? 'stop',
    status: 'working',
    quantity: toNumber(order.quantity) ?? 0,
    filledQuantity: 0,
    limitPrice: toPrice(order.price),
    stopPrice: toPrice(order.triggerPrice),
    closesPosition,
    reduceOnly: closesPosition || isReducing(order),
  };
}

export function mapFill(event: BinanceOrderEvent): ExecutionFill {
  return {
    orderId: String(event.i),
    symbol: event.s,
    side: event.S === 'BUY' ? 'buy' : 'sell',
    quantity: Number(event.l),
    price: Number(event.L),
    time: Math.floor(event.T / 1000),
    fee: toNumber(event.n),
  };
}
