import { useId, useState } from 'react';
import { Link2, Link2Off } from 'lucide-react';
import { useExecutionStore } from '../../store/useExecutionStore';
import { FIELD, LABEL } from './styles';
import { useTradeInstrument } from './useTradeInstrument';

/** Chooses the traded instrument. It follows the chart until another is picked. */
export function InstrumentPicker() {
  const instruments = useExecutionStore(state => state.instruments);
  const setTradeSymbol = useExecutionStore(state => state.setTradeSymbol);
  const { chartSymbol, requested, followsChart, symbol } = useTradeInstrument();
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);

  if (instruments.length === 0) return null;

  const change = (text: string) => {
    const match = instruments.find(item => item.symbol === text.trim().toUpperCase());
    // Only a complete, tradable symbol changes where orders go.
    if (match) setTradeSymbol(match.symbol);
    setDraft(match ? null : text);
  };

  return (
    <div>
      <label htmlFor={id} className={LABEL}>Traded instrument</label>
      <div className="flex gap-2">
        <input
          id={id}
          list={`${id}-options`}
          value={draft ?? requested}
          onChange={event => change(event.target.value)}
          onFocus={event => event.target.select()}
          onBlur={() => setDraft(null)}
          spellCheck={false}
          className={`${FIELD} font-mono uppercase`}
        />
        <datalist id={`${id}-options`}>
          {instruments.map(item => <option key={item.symbol} value={item.symbol} />)}
        </datalist>
        <button
          type="button"
          onClick={() => setTradeSymbol(followsChart ? symbol || null : null)}
          aria-pressed={followsChart}
          aria-label="Follow the chart symbol"
          title={followsChart ? 'Orders follow the chart symbol' : 'Orders stay on this instrument. Click to follow the chart.'}
          className={`shrink-0 rounded-lg border px-2.5 ${followsChart ? 'border-primary-500/50 text-primary-500' : 'border-dark-700 text-slate-400 hover:text-white'}`}
        >
          {followsChart ? <Link2 size={16} /> : <Link2Off size={16} />}
        </button>
      </div>
      {!symbol ? (
        <p className="mt-1 text-[11px] leading-4 text-amber-300">
          {requested ? `${requested} cannot be traded with this broker. Pick an instrument.` : 'Pick an instrument to trade.'}
        </p>
      ) : !followsChart && chartSymbol && symbol !== chartSymbol && (
        <p className="mt-1 text-[11px] leading-4 text-amber-300">Chart: {chartSymbol} · Orders go to {symbol}</p>
      )}
    </div>
  );
}
