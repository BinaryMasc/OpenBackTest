import type { MarketSymbol } from '../types';

export interface ExecutionAccount {
  id: string;
  fcmId?: string;
  ibId?: string;
  displayName?: string;
}

export interface ExecutionAccountStatistics {
  dailyPnL?: number;
  realizedPnL?: number;
  unrealizedPnL?: number;
  openPositions: number;
  workingOrders: number;
  updatedAt: number;
}

/** One margin asset. Exchanges keep USDT and USDC collateral apart. */
export interface ExecutionBalance {
  asset: string;
  balance: number;
  equity: number;
  /** Missing when the account shares its collateral across assets. */
  available?: number;
}

export interface ExecutionAccountState {
  account: ExecutionAccount;
  balance?: number;
  equity?: number;
  buyingPower?: number;
  marginUsed?: number;
  realizedPnL?: number;
  unrealizedPnL?: number;
  commissions?: number;
  balances?: ExecutionBalance[];
  /** Every asset backs all positions, so `buyingPower` applies to any instrument. */
  sharedCollateral?: boolean;
  positions: ExecutionPosition[];
  orders: OrderUpdate[];
  statistics: ExecutionAccountStatistics;
  updatedAt: number;
}

export interface ExecutionConfirmation {
  description: string;
  confirmLabel: string;
  submit: () => Promise<void>;
}

export type OrderSide = 'buy' | 'sell';
/** `stop` and `take-profit` send a market order once `stopPrice` trades. */
export type OrderType = 'market' | 'limit' | 'stop' | 'stop-limit' | 'take-profit';
export type OrderStatus = 'pending' | 'working' | 'partially-filled' | 'filled' | 'cancelled' | 'rejected';

/** Provider-neutral order contract used by live-account mode. */
export interface OrderRequest {
  /** Selected account context, supplied by the account store when needed. */
  accountId?: string;
  clientOrderId?: string;
  symbol: string;
  side: OrderSide;
  quantity: number;
  orderType: OrderType;
  limitPrice?: number;
  stopPrice?: number;
  /**
   * Prices a limit order from the best bid and offer instead of `limitPrice`.
   * `join` rests on the order's own side of the book. `cross` takes the other side.
   */
  bestPrice?: 'join' | 'cross';
  postOnly?: boolean;
  reduceOnly?: boolean;
  takeProfitPrice?: number;
  stopLossPrice?: number;
}

export interface OrderUpdate extends OrderRequest {
  orderId: string;
  status: OrderStatus;
  filledQuantity: number;
  averageFillPrice?: number;
  rejectReason?: string;
  /** Closes the whole position whatever its size, so `quantity` is not meaningful. */
  closesPosition?: boolean;
  /** This app sends the order's TP/SL when it fills, so it must stay open until then. */
  bracketPending?: boolean;
}

export interface ExecutionFill {
  accountId?: string;
  orderId: string;
  symbol: string;
  side: OrderSide;
  quantity: number;
  price: number;
  time: number;
  fee?: number;
}

export interface ExecutionPosition {
  symbol: string;
  side: 'long' | 'short' | 'flat';
  quantity: number;
  averagePrice?: number;
  unrealizedPnL?: number;
  realizedPnL?: number;
  markPrice?: number;
  liquidationPrice?: number;
  leverage?: number;
}

/** A tradable contract with the limits needed to build a valid order. */
export interface ExecutionInstrument extends MarketSymbol {
  baseAsset?: string;
  marginAsset?: string;
  quantityStep?: number;
  minQuantity?: number;
  minNotional?: number;
}

export interface ExecutionQuote {
  bid: number;
  ask: number;
}

export interface ExecutionStatus {
  /** `degraded` means the displayed account state may be out of date. */
  state: 'live' | 'degraded';
  message?: string;
}

/** What a provider can do. The live panel only offers supported controls. */
export interface ExecutionCapabilities {
  orderTypes: readonly OrderType[];
  /** Limit orders priced from the best bid and offer. */
  bestPrice: boolean;
  postOnly: boolean;
  reduceOnly: boolean;
  /** TP/SL sent together with a market or limit entry. */
  bracket: boolean;
}

/** Applied to connections that do not declare their capabilities. */
export const BASIC_EXECUTION_CAPABILITIES: ExecutionCapabilities = {
  orderTypes: ['market', 'limit'],
  bestPrice: false,
  postOnly: false,
  reduceOnly: false,
  bracket: false,
};

export interface ClosePositionRequest {
  symbol: string;
  side: 'long' | 'short';
  quantity: number;
}

/** Leaves a price unchanged when omitted and removes it when null. */
export interface PositionProtectionRequest {
  symbol: string;
  side: 'long' | 'short';
  takeProfitPrice?: number | null;
  stopLossPrice?: number | null;
}

/**
 * An authenticated trading session. The required members cover every broker.
 * A provider adds the optional ones it supports, and the panel adapts.
 */
export interface ExecutionConnection {
  readonly sourceId: string;
  readonly sourceName: string;
  readonly capabilities?: ExecutionCapabilities;

  /** Contracts that can be traded, independently of the charted symbol. */
  listInstruments?: () => Promise<ExecutionInstrument[]>;
  /** Streams the best bid and offer, or null while the feed is down. */
  subscribeQuote?: (symbol: string, onQuote: (quote: ExecutionQuote | null) => void) => { close: () => void };
  subscribeExecutionStatus?: (onStatus: (status: ExecutionStatus) => void) => { close: () => void };
  /** Exits one position at market without touching other instruments. */
  closePosition?: (request: ClosePositionRequest) => Promise<void>;
  /** Sets, moves or removes the TP/SL of an open position. */
  setProtection?: (request: PositionProtectionRequest) => Promise<void>;
  /** Moves a working order to a new limit or trigger price. */
  modifyOrder?: (order: OrderUpdate, price: number) => Promise<void>;

  placeOrder: (order: OrderRequest) => Promise<OrderUpdate>;
  cancelOrder: (orderId: string) => Promise<OrderUpdate>;
  cancelAll: (symbol?: string) => Promise<void>;
  flatten: (symbol?: string) => Promise<void>;
  listAccounts: () => Promise<ExecutionAccount[]>;
  getAccountState: (accountId: string) => Promise<ExecutionAccountState>;
  subscribeAccountState: (
    accountId: string,
    onUpdate: (state: ExecutionAccountState) => void
  ) => { close: () => void };
  subscribeOrderUpdates: (onUpdate: (update: OrderUpdate) => void) => { close: () => void };
  subscribeFills: (onFill: (fill: ExecutionFill) => void) => { close: () => void };
  close: () => void;
}
