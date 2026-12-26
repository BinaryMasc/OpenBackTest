import { describe, expect, it } from 'vitest';
import { buildOrder, describeOrder, getBracketError, parsePrice, type OrderTicket } from '../../../src/lib/trading/orderTicket';
import { decimalsOf, floorToStep, roundToStep, toDecimalString } from '../../../src/lib/trading/precision';

const instrument = {
  symbol: 'BTCUSDC', baseAsset: 'BTC', marginAsset: 'USDC', tickSize: 0.1, quantityStep: 0.001, minQuantity: 0.001, minNotional: 50,
};
const quote = { bid: 50000, ask: 50000.1 };
const ticket = (changes: Partial<OrderTicket> = {}): OrderTicket => ({
  kind: 'market', quantity: '0.01', price: '', bestPrice: 'join', postOnly: false, reduceOnly: false, takeProfit: '', stopLoss: '', ...changes,
});

describe('precision', () => {
  it('rounds prices, floors quantities and never writes exponents', () => {
    expect(decimalsOf(1e-7)).toBe(7);
    expect(roundToStep(49434.1273, 0.1)).toBe(49434.1);
    expect(roundToStep(10.13, 0.25)).toBe(10.25);
    expect(floorToStep(0.3, 0.1)).toBe(0.3);
    expect(floorToStep(0.0019, 0.001)).toBe(0.001);
    expect(toDecimalString(0.0000012, 1e-7)).toBe('0.0000012');
    expect(toDecimalString(0.0000012)).toBe('0.0000012');
  });
});

describe('buildOrder', () => {
  it('builds a rounded market order with its bracket', () => {
    expect(buildOrder(ticket({ quantity: '0.0129', takeProfit: '51000.04', stopLoss: '49000' }), 'buy', 'BTCUSDC', instrument, quote).order)
      .toEqual({ symbol: 'BTCUSDC', side: 'buy', quantity: 0.012, orderType: 'market', takeProfitPrice: 51000, stopLossPrice: 49000 });
  });

  it('builds BBO orders without a price and drops post-only when taking', () => {
    expect(buildOrder(ticket({ kind: 'bbo', postOnly: true }), 'sell', 'BTCUSDC', instrument, quote).order)
      .toMatchObject({ orderType: 'limit', bestPrice: 'join', postOnly: true });
    expect(buildOrder(ticket({ kind: 'bbo', bestPrice: 'cross', postOnly: true }), 'sell', 'BTCUSDC', instrument, quote).order)
      .not.toHaveProperty('postOnly');
  });

  it('ignores bracket text on reduce-only orders', () => {
    const { order } = buildOrder(ticket({ reduceOnly: true, stopLoss: '49000' }), 'sell', 'BTCUSDC', instrument, quote);
    expect(order).toMatchObject({ reduceOnly: true });
    expect(order).not.toHaveProperty('stopLossPrice');
  });

  it.each([
    [{ quantity: '0' }, 'buy', /valid order size/],
    [{ quantity: '0.0001' }, 'buy', /valid order size/],
    [{ quantity: '0.0009', kind: 'limit', price: '50000' }, 'buy', /valid order size/],
    [{ quantity: '0.001', kind: 'limit', price: '40000' }, 'buy', /minimum order value is 50 USDC/],
    [{ kind: 'limit', price: '' }, 'buy', /valid limit price/],
    [{ kind: 'stop', price: '49000' }, 'buy', /above the market/],
    [{ kind: 'stop', price: '51000' }, 'sell', /below the market/],
    [{ stopLoss: '51000' }, 'buy', /Stop loss must be below/],
    [{ takeProfit: '51000' }, 'sell', /Take profit must be below/],
    [{ takeProfit: 'abc' }, 'buy', /valid TP\/SL/],
  ] as const)('rejects %j on %s', (changes, side, message) => {
    expect(buildOrder(ticket(changes), side, 'BTCUSDC', instrument, quote).error).toMatch(message);
  });

  it('still compares TP and SL when the entry price is unknown', () => {
    expect(getBracketError('long', undefined, 90, 100)).toMatch(/above/);
    expect(getBracketError('long', undefined, 110, 100)).toBeNull();
  });

  it('describes everything the user is about to send', () => {
    expect(describeOrder({
      symbol: 'BTCUSDC', side: 'buy', quantity: 0.01, orderType: 'limit', limitPrice: 49000, postOnly: true, stopLossPrice: 48000,
    })).toBe('BUY LIMIT 0.01 BTCUSDC @ 49000 · post-only · SL 48000');
  });

  it('distinguishes empty from invalid prices', () => {
    expect(parsePrice('')).toBeUndefined();
    expect(parsePrice('-1')).toBeNaN();
  });
});
