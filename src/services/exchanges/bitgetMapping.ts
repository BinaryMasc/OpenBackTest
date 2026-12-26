import type { ExecutionBalance, ExecutionFill, ExecutionInstrument, ExecutionPosition, OrderType, OrderUpdate } from '../execution';
import { closingSide, toNumber, toPrice } from './exchangeExecution';

export const BITGET_PRODUCTS = ['USDT-FUTURES', 'USDC-FUTURES'] as const;
export type BitgetProduct = typeof BITGET_PRODUCTS[number];

export interface BitgetInstrument extends ExecutionInstrument {
  productType: BitgetProduct;
  marginAsset: string;
}

export interface BitgetContract {
  symbol: string;
  baseCoin: string;
  symbolStatus: string;
  symbolType: string;
  supportMarginCoins: string[];
  pricePlace: string;
  priceEndStep: string;
  sizeMultiplier: string;
  minTradeNum: string;
  minTradeUSDT: string;
}

export interface BitgetAccount {
  marginCoin: string;
  accountEquity: string;
  unrealizedPL: string | null;
  crossedMaxAvailable: string;
}

export interface BitgetPosition {
  symbol: string;
  holdSide: 'long' | 'short';
  total: string;
  marginSize: string;
  leverage: string;
  openPriceAvg: string;
  markPrice: string;
  liquidationPrice: string;
  unrealizedPL: string;
}

interface BitgetOrderBase {
  orderId: string;
  clientOid: string;
  symbol: string;
  size: string;
  side: 'buy' | 'sell';
  posSide?: string;
  tradeSide?: string;
  orderType: string;
  price: string;
  reduceOnly?: string;
}

export interface BitgetOrder extends BitgetOrderBase {
  status: string;
  baseVolume: string;
  priceAvg: string;
  force: string;
  presetStopSurplusPrice?: string;
  presetStopLossPrice?: string;
}

export interface BitgetPlanOrder extends BitgetOrderBase {
  planType: string;
  triggerPrice: string;
}

export interface BitgetFill {
  orderId: string;
  tradeId: string;
  symbol: string;
  side: 'buy' | 'sell';
  price: string;
  baseVolume: string;
  cTime: string;
  feeDetail?: Array<{ totalFee: string }>;
}

const PLAN_PREFIX = 'plan:';
const PLAN_TYPES: Record<string, OrderType> = {
  pos_profit: 'take-profit',
  profit_plan: 'take-profit',
  pos_loss: 'stop',
  loss_plan: 'stop',
};

/** Plan orders live in a separate service, and cancelling one needs its type. */
export const toPlanOrderId = (planType: string, orderId: string) => `${PLAN_PREFIX}${planType}:${orderId}`;

export function parsePlanOrderId(id: string): { planType: string; orderId: string } | undefined {
  if (!id.startsWith(PLAN_PREFIX)) return undefined;
  const [planType, orderId] = id.slice(PLAN_PREFIX.length).split(':');
  return { planType, orderId };
}

/**
 * Hedge-mode closes repeat the side of the position ("buy" closes a long).
 * The app always uses the side of the resulting trade.
 */
function getDirection(order: BitgetOrderBase, protects: boolean) {
  const reduceOnly = protects || order.reduceOnly?.toUpperCase() === 'YES' || /close/i.test(order.tradeSide ?? '');
  const isHedged = order.posSide === 'long' || order.posSide === 'short';
  return {
    reduceOnly,
    side: isHedged && reduceOnly ? closingSide(order.posSide as 'long' | 'short') : order.side,
  };
}

export function mapContract(item: BitgetContract, productType: BitgetProduct): BitgetInstrument {
  return {
    symbol: item.symbol,
    productType,
    assetType: 'crypto-perpetual',
    contractSize: 1,
    baseAsset: item.baseCoin,
    marginAsset: item.supportMarginCoins[0],
    tickSize: Number(`${item.priceEndStep}e-${item.pricePlace}`),
    quantityStep: toNumber(item.sizeMultiplier),
    minQuantity: toNumber(item.minTradeNum),
    minNotional: toNumber(item.minTradeUSDT),
  };
}

export function mapAccount(item: BitgetAccount): ExecutionBalance {
  const equity = Number(item.accountEquity);
  return {
    asset: item.marginCoin,
    equity,
    balance: equity - (toNumber(item.unrealizedPL) ?? 0),
    available: Number(item.crossedMaxAvailable),
  };
}

export function mapPosition(item: BitgetPosition): ExecutionPosition {
  return {
    symbol: item.symbol,
    side: item.holdSide,
    quantity: Number(item.total),
    averagePrice: toPrice(item.openPriceAvg),
    markPrice: toPrice(item.markPrice),
    // Well-collateralized cross positions report a negative price.
    liquidationPrice: Number(item.liquidationPrice) > 0 ? Number(item.liquidationPrice) : undefined,
    unrealizedPnL: toNumber(item.unrealizedPL),
    leverage: toNumber(item.leverage),
  };
}

export function mapOrder(order: BitgetOrder): OrderUpdate {
  return {
    orderId: order.orderId,
    clientOrderId: order.clientOid,
    symbol: order.symbol,
    ...getDirection(order, false),
    orderType: order.orderType === 'market' ? 'market' : 'limit',
    status: order.status === 'partially_filled' ? 'partially-filled' : 'working',
    quantity: Number(order.size),
    filledQuantity: toNumber(order.baseVolume) ?? 0,
    limitPrice: toPrice(order.price),
    averageFillPrice: toPrice(order.priceAvg),
    postOnly: order.force?.toLowerCase() === 'post_only',
    takeProfitPrice: toPrice(order.presetStopSurplusPrice),
    stopLossPrice: toPrice(order.presetStopLossPrice),
  };
}

export function mapPlanOrder(order: BitgetPlanOrder): OrderUpdate {
  const protectionType = PLAN_TYPES[order.planType];
  return {
    orderId: toPlanOrderId(order.planType, order.orderId),
    clientOrderId: order.clientOid,
    symbol: order.symbol,
    ...getDirection(order, protectionType !== undefined),
    orderType: protectionType ?? (order.orderType === 'limit' ? 'stop-limit' : 'stop'),
    status: 'working',
    quantity: toNumber(order.size) ?? 0,
    filledQuantity: 0,
    limitPrice: toPrice(order.price),
    stopPrice: toPrice(order.triggerPrice),
    closesPosition: order.planType.startsWith('pos_'),
  };
}

export function mapFill(fill: BitgetFill): ExecutionFill {
  return {
    orderId: fill.orderId,
    symbol: fill.symbol,
    side: fill.side,
    quantity: Number(fill.baseVolume),
    price: Number(fill.price),
    time: Math.floor(Number(fill.cTime) / 1000),
    fee: fill.feeDetail?.reduce((total, item) => total + Math.abs(Number(item.totalFee)), 0),
  };
}
