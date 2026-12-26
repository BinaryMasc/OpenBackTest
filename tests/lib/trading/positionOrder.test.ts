import { describe, expect, it } from 'vitest';
import { sortPositionsBySize } from '../../../src/lib/trading/positionOrder';
import type { ExecutionPosition } from '../../../src/services/execution';

const position = (symbol: string, quantity: number, averagePrice: number, changes: Partial<ExecutionPosition> = {}): ExecutionPosition =>
  ({ symbol, side: 'long', quantity, averagePrice, ...changes });
const symbols = (positions: ExecutionPosition[]) => positions.map(item => item.symbol);

describe('sortPositionsBySize', () => {
  const small = position('AAA', 100, 1);
  const medium = position('BBB', 0.02, 50000);
  const large = position('CCC', 3, 700, { side: 'short' });

  it('puts the largest entry value first, whatever order the broker sends', () => {
    expect(symbols(sortPositionsBySize([small, medium, large], []))).toEqual(['CCC', 'BBB', 'AAA']);
    expect(symbols(sortPositionsBySize([large, small, medium], []))).toEqual(['CCC', 'BBB', 'AAA']);
  });

  it('does not move positions when only the market price changes', () => {
    const rallied = { ...medium, markPrice: 500000 };
    expect(symbols(sortPositionsBySize([rallied, large], []))).toEqual(['CCC', 'BBB']);
  });

  it('counts the contract size of futures', () => {
    const futures = position('ES', 1, 5000);
    expect(symbols(sortPositionsBySize([large, position('ZZZ', 1, 6000), futures], [{ symbol: 'ES', contractSize: 50 }])))
      .toEqual(['ES', 'ZZZ', 'CCC']);
  });

  it('breaks ties by symbol and side', () => {
    const hedge = [position('BBB', 1, 10, { side: 'short' }), position('BBB', 1, 10), position('AAA', 1, 10)];
    expect(sortPositionsBySize(hedge, []).map(item => `${item.symbol} ${item.side}`)).toEqual(['AAA long', 'BBB long', 'BBB short']);
  });
});
