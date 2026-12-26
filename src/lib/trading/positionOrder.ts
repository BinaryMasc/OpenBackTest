import type { ExecutionInstrument, ExecutionPosition } from '../../services/execution';

/**
 * Largest position first. Brokers return positions in a changing order, and the
 * value at entry only changes when the user trades, so the list stays still.
 */
export function sortPositionsBySize(
  positions: readonly ExecutionPosition[],
  instruments: readonly ExecutionInstrument[]
): ExecutionPosition[] {
  const contractSizes = new Map(instruments.map(item => [item.symbol, item.contractSize]));
  const entryValue = ({ symbol, quantity, averagePrice }: ExecutionPosition) =>
    Math.abs(quantity) * (averagePrice ?? 0) * (contractSizes.get(symbol) ?? 1);
  return [...positions].sort((a, b) =>
    entryValue(b) - entryValue(a) || a.symbol.localeCompare(b.symbol) || a.side.localeCompare(b.side));
}
