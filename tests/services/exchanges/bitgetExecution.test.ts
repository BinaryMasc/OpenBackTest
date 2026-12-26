import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExecutionConnection } from '../../../src/services/execution';
import { BitgetExecution } from '../../../src/services/exchanges/bitgetExecution';
import { FakeSocket, HttpReply, installExchange, type RecordedRequest } from './exchangeHarness';

const SECRET = 'secret';
const ok = (data: unknown) => ({ code: '00000', msg: 'success', data });
const contract = (symbol: string, coin: string) => ({
  symbol, baseCoin: 'BTC', symbolStatus: 'normal', symbolType: 'perpetual', supportMarginCoins: [coin],
  pricePlace: '1', priceEndStep: '5', sizeMultiplier: '0.0001', minTradeNum: '0.0001', minTradeUSDT: '5',
});
const plan = (changes = {}) => ({
  orderId: '77', clientOid: 'p', symbol: 'BTCUSDT', size: '', side: 'sell', posSide: 'net', orderType: 'market', price: '',
  planType: 'pos_loss', triggerPrice: '48000', ...changes,
});
const usdtOnly = (data: unknown) => ({ params }: RecordedRequest) => ok(params.productType === 'USDT-FUTURES' ? data : null);

describe('BitgetExecution', () => {
  let connection: ExecutionConnection;
  let routes: Record<string, unknown>;
  let posMode: string;
  let plans: unknown[];

  const connect = async (environment = 'live') => {
    const exchange = installExchange(routes, '/exchange-proxy/bitget');
    connection = await BitgetExecution.connect({ environment, credentials: { apiKey: 'key', apiSecret: SECRET, passphrase: 'pass' } });
    return exchange;
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    posMode = 'one_way_mode';
    plans = [];
    routes = {
      'GET /api/v2/public/time': () => ok({ serverTime: String(Date.now()) }),
      'GET /api/v2/mix/market/contracts': ({ params }: RecordedRequest) =>
        ok([params.productType === 'USDT-FUTURES' ? contract('BTCUSDT', 'USDT') : contract('BTCPERP', 'USDC')]),
      'GET /api/v2/mix/account/accounts': usdtOnly([{ marginCoin: 'USDT', accountEquity: '110', unrealizedPL: '10', crossedMaxAvailable: '80' }]),
      'GET /api/v2/mix/position/all-position': usdtOnly([{
        symbol: 'BTCUSDT', holdSide: 'long', total: '0.02', marginSize: '30', leverage: '10', openPriceAvg: '50000',
        markPrice: '50500', liquidationPrice: '-5', unrealizedPL: '10',
      }]),
      'GET /api/v2/mix/order/orders-pending': ok({ entrustedList: null }),
      'GET /api/v2/mix/order/orders-plan-pending': ({ params }: RecordedRequest) =>
        ok({ entrustedList: params.planType === 'profit_loss' && params.productType === 'USDT-FUTURES' ? plans : null }),
      'GET /api/v2/mix/account/account': () => ok({ posMode, marginMode: 'isolated' }),
      'GET /api/v2/mix/market/ticker': ok([{ bidPr: '50000', askPr: '50000.5' }]),
      'POST /api/v2/mix/order/place-order': ok({ orderId: '1', clientOid: 'c' }),
      'POST /api/v2/mix/order/place-plan-order': ok({ orderId: '2', clientOid: 'c' }),
      'POST /api/v2/mix/order/place-tpsl-order': ok({ orderId: '3', clientOid: 'c' }),
      'POST /api/v2/mix/order/modify-tpsl-order': ok({ orderId: '77', clientOid: 'p' }),
      'POST /api/v2/mix/order/cancel-plan-order': ok({ successList: [{}], failureList: [] }),
    };
  });

  afterEach(() => {
    connection?.close();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('signs the exchange path, not the proxy path', async () => {
    const { sent } = await connect();
    await connection.placeOrder({ symbol: 'BTCUSDT', side: 'buy', quantity: 0.01, orderType: 'market' });
    for (const request of [sent('GET', '/api/v2/mix/account/accounts')[0], sent('POST', '/api/v2/mix/order/place-order')[0]]) {
      const { pathname, search } = new URL(request.url);
      const path = `${pathname.replace('/exchange-proxy/bitget', '')}${search}`;
      expect(request.headers['ACCESS-SIGN']).toBe(createHmac('sha256', SECRET)
        .update(`${request.headers['ACCESS-TIMESTAMP']}${request.method}${path}${request.rawBody}`).digest('base64'));
      expect(request.headers).not.toHaveProperty('paptrading');
    }
  });

  it('marks demo requests, except the shared clock that rejects them', async () => {
    const { requests } = await connect('demo');
    expect(requests.filter(item => item.headers.paptrading !== '1').map(item => item.path)).toEqual(['/api/v2/public/time']);
  });

  it('maps capital, positions and instruments from both products', async () => {
    await connect();
    const state = await connection.getAccountState('any');
    expect(state.balances).toEqual([{ asset: 'USDT', equity: 110, balance: 100, available: 80 }]);
    expect(state.positions[0]).toMatchObject({ side: 'long', quantity: 0.02, leverage: 10, liquidationPrice: undefined });
    expect(await connection.listInstruments!()).toEqual([
      expect.objectContaining({ symbol: 'BTCUSDT', tickSize: 0.5, marginAsset: 'USDT' }),
      expect.objectContaining({ symbol: 'BTCPERP', marginAsset: 'USDC' }),
    ]);
  });

  it('attaches TP/SL natively and keeps the margin mode of the account', async () => {
    const { sent } = await connect();
    await connection.placeOrder({
      symbol: 'BTCUSDT', side: 'buy', quantity: 0.01, orderType: 'limit', limitPrice: 49000.2, takeProfitPrice: 52000, stopLossPrice: 48000,
    });
    expect(sent('POST', '/api/v2/mix/order/place-order')[0].body).toMatchObject({
      side: 'buy', price: '49000.0', force: 'gtc', size: '0.0100', marginMode: 'isolated', marginCoin: 'USDT',
      presetStopSurplusPrice: '52000.0', presetStopLossPrice: '48000.0',
    });
  });

  it.each([['buy', 'join', '50000'], ['buy', 'cross', '50000.5'], ['sell', 'join', '50000.5'], ['sell', 'cross', '50000']] as const)(
    'prices a %s BBO order (%s) at %s', async (side, bestPrice, price) => {
      const { sent } = await connect();
      await connection.placeOrder({ symbol: 'BTCUSDT', side, quantity: 0.01, orderType: 'limit', bestPrice });
      expect(sent('POST', '/api/v2/mix/order/place-order')[0].body.price).toBe(price);
    });

  it('closes positions in one-way and hedge mode', async () => {
    const { sent } = await connect();
    await connection.closePosition!({ symbol: 'BTCUSDT', side: 'long', quantity: 0.02 });
    posMode = 'hedge_mode';
    await connection.closePosition!({ symbol: 'BTCUSDT', side: 'long', quantity: 0.02 });
    const [oneWay, hedge] = sent('POST', '/api/v2/mix/order/place-order').map(({ body }) => body);
    expect(oneWay).toMatchObject({ side: 'sell', reduceOnly: 'YES' });
    // Bitget closes a long with side "buy" in hedge mode.
    expect(hedge).toMatchObject({ side: 'buy', tradeSide: 'close' });
    expect(hedge).not.toHaveProperty('reduceOnly');
  });

  it('creates missing legs, moves existing ones and removes cleared ones', async () => {
    plans = [plan(), plan({ orderId: '78', planType: 'pos_profit', triggerPrice: '52000' })];
    const { sent } = await connect();
    await connection.setProtection!({ symbol: 'BTCUSDT', side: 'long', stopLossPrice: 48500, takeProfitPrice: null });
    expect(sent('POST', '/api/v2/mix/order/modify-tpsl-order')[0].body).toMatchObject({ orderId: '77', triggerPrice: '48500.0', size: '' });
    expect(sent('POST', '/api/v2/mix/order/cancel-plan-order')[0].body).toMatchObject({ planType: 'pos_profit', orderIdList: [{ orderId: '78' }] });

    plans = [];
    await connection.setProtection!({ symbol: 'BTCUSDT', side: 'long', stopLossPrice: 48500 });
    expect(sent('POST', '/api/v2/mix/order/place-tpsl-order')[0].body).toMatchObject({ planType: 'pos_loss', holdSide: 'buy' });
  });

  it('reports orders that a successful batch could not cancel', async () => {
    plans = [plan()];
    routes['POST /api/v2/mix/order/cancel-plan-order'] = ok({ successList: [], failureList: [{ orderId: '77', errorMsg: 'gone' }] });
    await connect();
    await expect(connection.cancelOrder('plan:pos_loss:77')).rejects.toThrow(/gone/);
  });

  it('shows hedge-mode exits with the side of the resulting trade', async () => {
    plans = [plan({ side: 'buy', posSide: 'long' })];
    await connect();
    const { orders } = await connection.getAccountState('any');
    expect(orders[0]).toMatchObject({ side: 'sell', orderType: 'stop', closesPosition: true, reduceOnly: true, stopPrice: 48000 });
  });

  it('logs in to the private stream and reports each fill once', async () => {
    await connect();
    const onFill = vi.fn();
    connection.subscribeFills(onFill);
    await vi.advanceTimersByTimeAsync(0);
    const socket = FakeSocket.instances.find(item => item.url === 'wss://ws.bitget.com/v2/ws/private')!;
    socket.onopen?.();
    await vi.waitFor(() => expect(socket.sent).toHaveLength(1));
    const [{ timestamp, sign }] = JSON.parse(socket.sent[0]).args;
    expect(sign).toBe(createHmac('sha256', SECRET).update(`${timestamp}GET/user/verify`).digest('base64'));

    socket.receive({ event: 'login', code: 0 });
    expect(JSON.parse(socket.sent[1]).args).toContainEqual({ instType: 'USDT-FUTURES', channel: 'fill', instId: 'default' });
    const fill = (tradeId: string, cTime: number) => ({
      arg: { channel: 'fill' }, action: 'snapshot',
      data: [{ orderId: '1', tradeId, symbol: 'BTCUSDT', side: 'buy', price: '50000', baseVolume: '0.01', cTime: String(cTime), feeDetail: [{ totalFee: '-0.3' }] }],
    });
    socket.receive(fill('old', Date.now() - 60_000));
    socket.receive(fill('new', Date.now() + 1000));
    socket.receive(fill('new', Date.now() + 1000));
    expect(onFill).toHaveBeenCalledTimes(1);
    expect(onFill.mock.calls[0][0]).toMatchObject({ price: 50000, fee: 0.3 });
  });

  it('explains invalid keys and a missing proxy', async () => {
    routes['GET /api/v2/mix/account/accounts'] = new HttpReply(400, { code: '40037', msg: 'Apikey does not exist' });
    await expect(connect()).rejects.toThrow('Bitget: Apikey does not exist');
    routes['GET /api/v2/public/time'] = '<!doctype html>';
    await expect(connect()).rejects.toThrow(/npm run dev/);
  });

  it('sends entry stops as triggers and reducing stops as TP/SL plans', async () => {
    const { sent } = await connect();
    const stop = { symbol: 'BTCUSDT', quantity: 0.01, orderType: 'stop' as const };
    const entry = await connection.placeOrder({ ...stop, side: 'buy', stopPrice: 51000 });
    const exit = await connection.placeOrder({ ...stop, side: 'sell', stopPrice: 49000, reduceOnly: true });
    expect(sent('POST', '/api/v2/mix/order/place-plan-order')[0].body).toMatchObject({
      planType: 'normal_plan', side: 'buy', orderType: 'market', triggerPrice: '51000.0', marginMode: 'isolated',
    });
    expect(sent('POST', '/api/v2/mix/order/place-tpsl-order')[0].body).toMatchObject({ planType: 'loss_plan', holdSide: 'buy', size: '0.0100' });
    expect([entry.orderId, exit.orderId]).toEqual(['plan:normal_plan:2', 'plan:loss_plan:3']);
  });

  it('moves a limit order with its open size and keeps its TP/SL', async () => {
    routes['POST /api/v2/mix/order/modify-order'] = ok({ orderId: '5' });
    routes['GET /api/v2/mix/order/orders-pending'] = ({ params }: RecordedRequest) => params.productType === 'USDT-FUTURES'
      ? ok({ entrustedList: [{
        orderId: '5', clientOid: 'c', symbol: 'BTCUSDT', size: '0.03', baseVolume: '0.01', side: 'buy', posSide: 'net', tradeSide: 'buy_single',
        orderType: 'limit', price: '49000', priceAvg: '49000', status: 'partially_filled', force: 'gtc', reduceOnly: 'NO', presetStopLossPrice: '48000',
      }] })
      : ok({ entrustedList: null });
    const { sent } = await connect();
    const { orders } = await connection.getAccountState('any');
    await connection.modifyOrder!(orders[0], 48800);
    expect(sent('POST', '/api/v2/mix/order/modify-order')[0].body).toMatchObject({
      orderId: '5', newSize: '0.02', newPrice: '48800.0', newPresetStopLossPrice: '48000',
    });
  });

  it('flattens by cancelling every order and then closing every position', async () => {
    plans = [plan(), plan({ orderId: '80', planType: 'loss_plan', size: '0.01' })];
    const { requests } = await connect();
    requests.length = 0;
    await connection.flatten();
    expect(requests.filter(item => item.method === 'POST').map(({ path, body }) => [path.split('/').at(-1), body.planType ?? body.side])).toEqual([
      ['cancel-plan-order', 'pos_loss'], ['cancel-plan-order', 'loss_plan'], ['place-order', 'sell'],
    ]);
  });
});
