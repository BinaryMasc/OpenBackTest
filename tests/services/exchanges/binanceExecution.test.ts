import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExecutionConnection, OrderUpdate } from '../../../src/services/execution';
import { BinanceExecution } from '../../../src/services/exchanges/binanceExecution';
import { FakeSocket, HttpReply, installExchange } from './exchangeHarness';

const SECRET = 'secret';
const LONG_ID = '8389765517598049001';

const contract = (symbol: string, marginAsset: string) => ({
  symbol, status: 'TRADING', contractType: 'PERPETUAL', baseAsset: 'BTC', marginAsset,
  filters: [
    { filterType: 'PRICE_FILTER', tickSize: '0.10' },
    { filterType: 'LOT_SIZE', stepSize: '0.001', minQty: '0.001' },
    { filterType: 'MIN_NOTIONAL', notional: '50' },
  ],
});
const position = (positionAmt: string, positionSide = 'BOTH') => ({
  symbol: 'BTCUSDC', positionSide, positionAmt, entryPrice: '50000', markPrice: '50100', unRealizedProfit: '1', liquidationPrice: '0',
});
const order = (changes = {}) => ({
  orderId: 1, clientOrderId: 'c', symbol: 'BTCUSDC', side: 'BUY', positionSide: 'BOTH', type: 'LIMIT', status: 'NEW',
  origQty: '0.010', executedQty: '0', price: '49000', avgPrice: '0', timeInForce: 'GTC', reduceOnly: false, ...changes,
});
const algo = (changes = {}) => ({
  algoId: 9, clientAlgoId: 'obt-tpsl-1', symbol: 'BTCUSDC', side: 'SELL', positionSide: 'BOTH', orderType: 'STOP_MARKET',
  algoStatus: 'NEW', quantity: '0', triggerPrice: '48000', price: '0', closePosition: true, reduceOnly: true, ...changes,
});

const rejectedKey = new HttpReply(401, { code: -2015, msg: 'Invalid API-key, IP, or permissions for action' });

describe('BinanceExecution', () => {
  let connection: ExecutionConnection;
  let server: { positions: unknown[]; orders: unknown[]; algos: unknown[]; hedge: boolean };
  let routes: Record<string, unknown>;

  const connect = async (environment = 'live') => {
    const exchange = installExchange(routes, '/exchange-proxy/binance-demo');
    connection = await BinanceExecution.connect({ environment, credentials: { apiKey: 'key', apiSecret: SECRET } });
    return exchange;
  };
  const settle = (ms = 200) => vi.advanceTimersByTimeAsync(ms);
  const userStream = () => FakeSocket.instances.find(socket => socket.url.includes('/private/'))!;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    server = { positions: [], orders: [], algos: [], hedge: false };
    routes = {
      'GET /fapi/v1/time': () => ({ serverTime: Date.now() }),
      'GET /fapi/v1/exchangeInfo': { symbols: [contract('BTCUSDT', 'USDT'), contract('BTCUSDC', 'USDC')] },
      'GET /fapi/v3/account': {
        totalWalletBalance: '100', totalMarginBalance: '100', availableBalance: '100', totalInitialMargin: '5',
        assets: [
          { asset: 'USDT', walletBalance: '100', marginBalance: '100', availableBalance: '90' },
          { asset: 'USDC', walletBalance: '200', marginBalance: '201', availableBalance: '150' },
          { asset: 'BNB', walletBalance: '0', marginBalance: '0', availableBalance: '0' },
        ],
      },
      'GET /fapi/v3/positionRisk': () => server.positions,
      'GET /fapi/v1/openOrders': () => server.orders,
      'GET /fapi/v1/openAlgoOrders': () => server.algos,
      'GET /fapi/v1/accountConfig': () => ({ dualSidePosition: server.hedge, multiAssetsMargin: false }),
      'POST /fapi/v1/listenKey': { listenKey: 'listen' },
      'POST /fapi/v1/algoOrder': () => algo(),
      'DELETE /fapi/v1/algoOrder': { code: '200' },
      'DELETE /fapi/v1/order': order({ status: 'CANCELED' }),
      'DELETE /fapi/v1/allOpenOrders': { code: 200 },
      'DELETE /fapi/v1/algoOpenOrders': { code: 200 },
    };
  });

  afterEach(() => {
    connection?.close();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('signs requests with the exact query it sends', async () => {
    const { sent } = await connect();
    const [{ url, headers }] = sent('GET', '/fapi/v3/account');
    const [query, signature] = url.split('?')[1].split('&signature=');
    expect(signature).toBe(createHmac('sha256', SECRET).update(query).digest('hex'));
    expect(headers['X-MBX-APIKEY']).toBe('key');
    expect(url).not.toContain(SECRET);
    expect(url.startsWith('https://fapi.binance.com/')).toBe(true);
  });

  it('keeps USDT and USDC capital apart', async () => {
    await connect();
    const state = await connection.getAccountState('any');
    expect(state.balances).toEqual([
      { asset: 'USDT', balance: 100, equity: 100, available: 90 },
      { asset: 'USDC', balance: 200, equity: 201, available: 150 },
    ]);
    expect(state.equity).toBe(301);
  });

  it('refreshes capital and positions without user action', async () => {
    await connect();
    const onUpdate = vi.fn();
    connection.subscribeAccountState('any', onUpdate);
    server.positions = [position('0.010')];
    await settle(3100);
    expect(onUpdate.mock.lastCall![0].positions[0]).toMatchObject({ side: 'long', quantity: 0.01, unrealizedPnL: 1 });
  });

  it('cancels 19-digit order ids without rounding them', async () => {
    routes['GET /fapi/v1/openOrders'] = JSON.stringify([order({ orderId: 'ID' })]).replace('"ID"', LONG_ID);
    const { sent } = await connect();
    await connection.cancelOrder(LONG_ID);
    expect(sent('DELETE', '/fapi/v1/order')[0].params).toMatchObject({ symbol: 'BTCUSDC', orderId: LONG_ID });
  });

  it('sends BBO orders with native price matching and no price', async () => {
    routes['POST /fapi/v1/order'] = order();
    const { sent } = await connect();
    await connection.placeOrder({ symbol: 'BTCUSDC', side: 'buy', quantity: 0.01, orderType: 'limit', bestPrice: 'join', postOnly: true });
    const { params } = sent('POST', '/fapi/v1/order')[0];
    expect(params).toMatchObject({ type: 'LIMIT', priceMatch: 'QUEUE', timeInForce: 'GTX', quantity: '0.010' });
    expect(params).not.toHaveProperty('price');
  });

  it('protects a filled market entry with position-wide stops', async () => {
    routes['POST /fapi/v1/order'] = order({ type: 'MARKET', status: 'FILLED', executedQty: '0.010' });
    const { sent } = await connect();
    await connection.placeOrder({
      symbol: 'BTCUSDC', side: 'buy', quantity: 0.01, orderType: 'market', takeProfitPrice: 51000.04, stopLossPrice: 49000,
    });
    expect(sent('POST', '/fapi/v1/algoOrder').map(({ params }) => params)).toEqual([
      expect.objectContaining({ type: 'STOP_MARKET', side: 'SELL', triggerPrice: '49000.0', closePosition: 'true' }),
      expect.objectContaining({ type: 'TAKE_PROFIT_MARKET', side: 'SELL', triggerPrice: '51000.0', closePosition: 'true' }),
    ]);
  });

  it('waits for a limit entry to fill before sending its TP/SL, and sends it once', async () => {
    routes['POST /fapi/v1/order'] = order();
    const { sent } = await connect();
    const onFill = vi.fn();
    connection.subscribeFills(onFill);
    const placed = await connection.placeOrder({
      symbol: 'BTCUSDC', side: 'buy', quantity: 0.01, orderType: 'limit', limitPrice: 49000, stopLossPrice: 48000,
    });
    expect(placed).toMatchObject({ bracketPending: true, stopLossPrice: 48000 });
    server.orders = [order()];
    await settle();
    expect(sent('POST', '/fapi/v1/algoOrder')).toHaveLength(0);

    const event = { s: 'BTCUSDC', S: 'BUY', i: 1, x: 'TRADE', X: 'PARTIALLY_FILLED', l: '0.004', L: '49000', z: '0.004', T: 1_700_000_000_000 };
    userStream().receive({ e: 'ORDER_TRADE_UPDATE', o: event });
    server.orders = [order({ executedQty: '0.004', status: 'PARTIALLY_FILLED' })];
    await settle(1000);
    expect(onFill).toHaveBeenCalledWith(expect.objectContaining({ quantity: 0.004, price: 49000, time: 1_700_000_000 }));
    expect(sent('POST', '/fapi/v1/algoOrder')).toHaveLength(1);
  });

  it('finds a fill by polling when the stream missed it', async () => {
    routes['POST /fapi/v1/order'] = order();
    routes['GET /fapi/v1/order'] = order({ status: 'FILLED', executedQty: '0.010' });
    const { sent } = await connect();
    await connection.placeOrder({ symbol: 'BTCUSDC', side: 'buy', quantity: 0.01, orderType: 'limit', limitPrice: 49000, stopLossPrice: 48000 });
    await settle(500);
    expect(sent('POST', '/fapi/v1/algoOrder')).toHaveLength(1);
  });

  it('forgets the TP/SL of an entry cancelled without fills', async () => {
    routes['POST /fapi/v1/order'] = order();
    routes['GET /fapi/v1/order'] = order({ status: 'CANCELED' });
    const { sent } = await connect();
    await connection.placeOrder({ symbol: 'BTCUSDC', side: 'buy', quantity: 0.01, orderType: 'limit', limitPrice: 49000, stopLossPrice: 48000 });
    await settle(16_000);
    expect(sent('POST', '/fapi/v1/algoOrder')).toHaveLength(0);
    expect(sent('GET', '/fapi/v1/order')).toHaveLength(1);
  });

  it('reports loudly when a filled entry could not be protected', async () => {
    routes['POST /fapi/v1/order'] = order({ type: 'MARKET', status: 'FILLED', executedQty: '0.010' });
    routes['POST /fapi/v1/algoOrder'] = new HttpReply(400, { code: -2021, msg: 'Order would immediately trigger.' });
    await connect();
    const updates: OrderUpdate[] = [];
    connection.subscribeOrderUpdates(update => updates.push(update));
    await connection.placeOrder({ symbol: 'BTCUSDC', side: 'buy', quantity: 0.01, orderType: 'market', stopLossPrice: 49000 });
    expect(updates[0]).toMatchObject({ status: 'rejected', rejectReason: expect.stringContaining('immediately trigger') });
  });

  it('refuses a bracket on an order against the open position', async () => {
    server.positions = [position('0.010')];
    const { sent } = await connect();
    await expect(connection.placeOrder({
      symbol: 'BTCUSDC', side: 'sell', quantity: 0.01, orderType: 'market', stopLossPrice: 52000,
    })).rejects.toThrow(/against the open position/);
    expect(sent('POST', '/fapi/v1/order')).toHaveLength(0);
  });

  it('places the new stop before cancelling the old one', async () => {
    server.positions = [position('0.010')];
    server.algos = [algo()];
    const { requests } = await connect();
    requests.length = 0;
    await connection.setProtection!({ symbol: 'BTCUSDC', side: 'long', stopLossPrice: 48500 });
    expect(requests.filter(item => item.path === '/fapi/v1/algoOrder').map(item => item.method)).toEqual(['POST', 'DELETE']);
  });

  it('restores the old stop when its replacement is rejected', async () => {
    server.positions = [position('0.010')];
    server.algos = [algo()];
    const replies = [
      new HttpReply(400, { code: -4130, msg: 'exists' }), new HttpReply(400, { code: -2021, msg: 'would trigger' }), algo(),
    ];
    routes['POST /fapi/v1/algoOrder'] = () => replies.shift();
    const { sent } = await connect();
    await expect(connection.setProtection!({ symbol: 'BTCUSDC', side: 'long', stopLossPrice: 50500 })).rejects.toThrow(/would trigger/);
    expect(sent('POST', '/fapi/v1/algoOrder').map(({ params }) => params.triggerPrice)).toEqual(['50500.0', '50500.0', '48000']);
  });

  it('cancels only its own leftover stops after a position closes', async () => {
    server.positions = [position('0.010')];
    server.algos = [algo(), algo({ algoId: 10, clientAlgoId: 'placed-on-binance' })];
    const { sent } = await connect();
    server.positions = [];
    await settle(3200);
    expect(sent('DELETE', '/fapi/v1/algoOrder').map(({ params }) => params.algoId)).toEqual(['9']);
  });

  it('closes a position reduce-only, or by position side in hedge mode', async () => {
    routes['POST /fapi/v1/order'] = order({ type: 'MARKET', status: 'FILLED' });
    const { sent } = await connect();
    await connection.closePosition!({ symbol: 'BTCUSDC', side: 'long', quantity: 0.01 });
    server.hedge = true;
    await settle(500);
    await connection.closePosition!({ symbol: 'BTCUSDC', side: 'long', quantity: 0.01 });
    const [oneWay, hedge] = sent('POST', '/fapi/v1/order').map(({ params }) => params);
    expect(oneWay).toMatchObject({ side: 'SELL', type: 'MARKET', reduceOnly: 'true' });
    expect(hedge).toMatchObject({ side: 'SELL', positionSide: 'LONG' });
    expect(hedge).not.toHaveProperty('reduceOnly');
  });

  it('still exits every position when a cancellation fails during flatten', async () => {
    server.orders = [order()];
    server.positions = [position('-0.020')];
    routes['DELETE /fapi/v1/allOpenOrders'] = new HttpReply(400, { code: -1, msg: 'cancel failed' });
    routes['POST /fapi/v1/order'] = order({ type: 'MARKET', status: 'FILLED' });
    const { sent } = await connect();
    await expect(connection.flatten()).rejects.toThrow(/cancel failed/);
    expect(sent('DELETE', '/fapi/v1/algoOpenOrders')).toHaveLength(1);
    expect(sent('POST', '/fapi/v1/order')[0].params).toMatchObject({ side: 'BUY', quantity: '0.020', reduceOnly: 'true' });
  });

  it('marks the account as degraded and pauses polling when rate limited', async () => {
    const { requests } = await connect();
    await settle(500);
    const onStatus = vi.fn();
    connection.subscribeExecutionStatus!(onStatus);
    routes['GET /fapi/v3/account'] = new HttpReply(429, {}, { 'Retry-After': '60' });
    await settle(3100);
    expect(onStatus.mock.lastCall![0]).toMatchObject({ state: 'degraded' });
    const count = requests.length;
    await settle(30_000);
    expect(requests).toHaveLength(count);
  });

  it('warns that an unanswered order may have been executed', async () => {
    await connect();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('network'); }));
    await expect(connection.placeOrder({ symbol: 'BTCUSDC', side: 'buy', quantity: 0.01, orderType: 'market' }))
      .rejects.toThrow(/may still have been executed/);
  });

  it('uses the local proxy and demo streams for the demo environment', async () => {
    const { requests } = await connect('demo');
    await settle();
    expect(requests.every(item => item.url.includes('/exchange-proxy/binance-demo/'))).toBe(true);
    expect(userStream().url).toBe('wss://demo-fstream.binance.com/private/ws/listen');
  });

  it('streams quotes and clears them when the feed drops', async () => {
    await connect();
    const onQuote = vi.fn();
    const subscription = connection.subscribeQuote!('BTCUSDC', onQuote);
    await settle(0);
    const socket = FakeSocket.instances.find(item => item.url.endsWith('/public/ws/btcusdc@bookTicker'))!;
    socket.receive({ b: '50000', a: '50000.1' });
    await settle();
    expect(onQuote).toHaveBeenLastCalledWith({ bid: 50000, ask: 50000.1 });
    socket.onclose?.();
    await settle();
    expect(onQuote).toHaveBeenLastCalledWith(null);
    subscription.close();
  });

  it('amends limit orders in place', async () => {
    routes['PUT /fapi/v1/order'] = order();
    server.orders = [order()];
    const { sent } = await connect();
    const { orders } = await connection.getAccountState('any');
    await connection.modifyOrder!(orders[0], 48500.04);
    expect(sent('PUT', '/fapi/v1/order')[0].params).toMatchObject({ orderId: '1', side: 'BUY', quantity: '0.01', price: '48500.0' });
  });

  it('replaces a reducing stop before cancelling it, and an entry stop after', async () => {
    server.algos = [
      algo({ algoId: 20, closePosition: false, quantity: '0.010' }),
      algo({ algoId: 21, closePosition: false, quantity: '0.010', side: 'BUY', reduceOnly: false, triggerPrice: '52000' }),
    ];
    const { requests } = await connect();
    const { orders } = await connection.getAccountState('any');
    const moves = async (index: number, price: number) => {
      requests.length = 0;
      await connection.modifyOrder!(orders[index], price);
      return requests.filter(item => item.path === '/fapi/v1/algoOrder');
    };
    const reducing = await moves(0, 48500);
    expect(reducing.map(item => item.method)).toEqual(['POST', 'DELETE']);
    expect(reducing[0].params).toMatchObject({ type: 'STOP_MARKET', side: 'SELL', triggerPrice: '48500.0', reduceOnly: 'true' });
    // Two entry stops at once could open twice the position.
    const entry = await moves(1, 52500);
    expect(entry.map(item => item.method)).toEqual(['DELETE', 'POST']);
    expect(entry[1].params).not.toHaveProperty('reduceOnly');
  });

  it('renews an expired user stream with a new key', async () => {
    await connect();
    await settle(0);
    userStream().receive({ e: 'listenKeyExpired' });
    await settle(3100);
    expect(FakeSocket.instances.filter(socket => socket.url.includes('/private/'))).toHaveLength(2);
  });

  it('explains what to check when Binance rejects the key', async () => {
    routes['GET /fapi/v1/accountConfig'] = rejectedKey;
    routes['GET /papi/v1/um/accountConfig'] = rejectedKey;
    await expect(connect()).rejects.toThrow(/Enable Futures.*Portfolio Margin.*environment.*IP restriction/);
  });

  it('does not try Portfolio Margin with demo keys', async () => {
    routes['GET /fapi/v1/accountConfig'] = rejectedKey;
    await expect(connect('demo')).rejects.toThrow(/rejected this API key/);
  });

  it('reports an outage as such instead of blaming the key', async () => {
    routes['GET /fapi/v1/accountConfig'] = new HttpReply(503, { msg: 'Service unavailable' });
    await expect(connect()).rejects.toThrow('Binance: Service unavailable');
  });

  it('closes a position in a dated contract', async () => {
    const symbol = 'BTCUSDT_270326';
    routes['GET /fapi/v1/exchangeInfo'] = { symbols: [{ ...contract(symbol, 'USDT'), contractType: 'CURRENT_QUARTER' }] };
    routes['POST /fapi/v1/order'] = order({ symbol, type: 'MARKET', status: 'FILLED' });
    server.positions = [{ ...position('0.010'), symbol }];
    const { sent } = await connect();
    await connection.flatten();
    expect(sent('POST', '/fapi/v1/order')[0].params).toMatchObject({ symbol, side: 'SELL', quantity: '0.010', reduceOnly: 'true' });
  });

  describe('with a Portfolio Margin account', () => {
    beforeEach(() => {
      const publicRoutes = Object.entries(routes).filter(([route]) => /\/(time|exchangeInfo)$/.test(route));
      for (const route of Object.keys(routes)) delete routes[route];
      Object.assign(routes, Object.fromEntries(publicRoutes), {
        'GET /fapi/v1/accountConfig': rejectedKey,
        'GET /papi/v1/um/accountConfig': () => ({ dualSidePosition: server.hedge, multiAssetsMargin: false }),
        'GET /papi/v1/account': { actualEquity: '1000', accountInitialMargin: '260', totalAvailableBalance: '740' },
        'GET /papi/v1/balance': [
          { asset: 'USDT', totalWalletBalance: '900', umUnrealizedPNL: '-10', cmUnrealizedPNL: '0' },
          { asset: 'BTC', totalWalletBalance: '0.002', umUnrealizedPNL: '0', cmUnrealizedPNL: '' },
          { asset: 'BNB', totalWalletBalance: '0', umUnrealizedPNL: '0', cmUnrealizedPNL: '0' },
        ],
        'GET /papi/v1/um/positionRisk': () => server.positions,
        'GET /papi/v1/um/openOrders': () => server.orders,
        'GET /papi/v1/um/algo/openAlgoOrders': () => server.algos,
        'POST /papi/v1/listenKey': { listenKey: 'listen' },
        'POST /papi/v1/um/order': order({ type: 'MARKET', status: 'FILLED', executedQty: '0.010' }),
        'POST /papi/v1/um/algo/order': algo(),
        'DELETE /papi/v1/um/algo/order': { code: '200' },
        'DELETE /papi/v1/um/allOpenOrders': { code: 200 },
        'DELETE /papi/v1/um/algo/allOpenOrders': { code: 200 },
      });
    });

    it('detects the account and reports its shared collateral', async () => {
      const { sent } = await connect();
      expect(sent('GET', '/papi/v1/account')[0].url).toMatch(/^https:\/\/papi\.binance\.com\//);
      const state = await connection.getAccountState('any');
      expect(state).toMatchObject({ sharedCollateral: true, equity: 1000, buyingPower: 740, marginUsed: 260 });
      expect(state.account.displayName).toBe('Binance Portfolio Margin (live)');
      expect(state.balances).toEqual([
        { asset: 'USDT', balance: 900, equity: 890 },
        { asset: 'BTC', balance: 0.002, equity: 0.002 },
      ]);
    });

    it('trades, protects and flattens through the Portfolio Margin API only', async () => {
      const { requests, sent } = await connect();
      await connection.placeOrder({ symbol: 'BTCUSDC', side: 'buy', quantity: 0.01, orderType: 'market', stopLossPrice: 49000 });
      expect(sent('POST', '/papi/v1/um/algo/order')[0].params).toMatchObject({ type: 'STOP_MARKET', closePosition: 'true', triggerPrice: '49000.0' });
      server.positions = [position('0.010')];
      server.algos = [algo()];
      await connection.flatten();
      expect(sent('DELETE', '/papi/v1/um/algo/allOpenOrders')).toHaveLength(1);
      expect(sent('POST', '/papi/v1/um/order')[1].params).toMatchObject({ side: 'SELL', reduceOnly: 'true' });
      expect(requests.filter(item => item.method !== 'GET' && !item.path.startsWith('/papi/'))).toEqual([]);
    });

    it('recognizes whole-position stops that omit the flag', async () => {
      server.algos = [algo({ closePosition: undefined })];
      await connect();
      expect((await connection.getAccountState('any')).orders[0]).toMatchObject({ closesPosition: true, reduceOnly: true });
    });

    it('ignores COIN-M fills, which share the stream', async () => {
      await connect();
      await settle(0);
      const onFill = vi.fn();
      connection.subscribeFills(onFill);
      const event = { s: 'BTCUSDC', S: 'BUY', i: 1, x: 'TRADE', X: 'FILLED', l: '1', L: '49000', z: '1', T: 1_700_000_000_000 };
      userStream().receive({ e: 'ORDER_TRADE_UPDATE', fs: 'CM', o: event });
      expect(onFill).not.toHaveBeenCalled();
      userStream().receive({ e: 'ORDER_TRADE_UPDATE', fs: 'UM', o: event });
      expect(onFill).toHaveBeenCalledOnce();
    });
  });
});
