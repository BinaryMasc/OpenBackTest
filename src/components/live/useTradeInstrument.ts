import { useMemo } from 'react';
import { sameSymbol } from '../../lib/symbols';
import { useBacktestStore } from '../../store/useBacktestStore';
import { useExecutionStore } from '../../store/useExecutionStore';

/** The instrument new orders go to: the user's choice, or else the charted one. */
export function useTradeInstrument() {
  const chartSymbol = useBacktestStore(state => state.symbol);
  const tradeSymbol = useExecutionStore(state => state.tradeSymbol);
  const instruments = useExecutionStore(state => state.instruments);
  const requested = tradeSymbol ?? chartSymbol;

  return useMemo(() => {
    const instrument = instruments.find(item => item.symbol === requested)
      ?? instruments.find(item => sameSymbol(item.symbol, requested));
    return {
      chartSymbol,
      requested,
      followsChart: tradeSymbol === null,
      instrument,
      // Brokers without an instrument list validate the symbol themselves.
      symbol: instrument?.symbol ?? (instruments.length === 0 ? requested : ''),
    };
  }, [chartSymbol, instruments, requested, tradeSymbol]);
}
