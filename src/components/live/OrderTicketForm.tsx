import { useState } from 'react';
import { CircleOff } from 'lucide-react';
import { BASIC_EXECUTION_CAPABILITIES, type ExecutionAccountState, type OrderSide } from '../../services/execution';
import { buildOrder, describeOrder, type OrderTicket, type TicketKind } from '../../lib/trading/orderTicket';
import { useBacktestStore } from '../../store/useBacktestStore';
import { useChartStyleStore } from '../../store/useChartStyleStore';
import { useExecutionStore } from '../../store/useExecutionStore';
import { formatCurrency, formatNumber, formatPrice } from './formatters';
import { InstrumentPicker } from './InstrumentPicker';
import { FIELD, LABEL } from './styles';
import { useLiveAction } from './useLiveAction';
import { useQuote } from './useQuote';
import { useTradeInstrument } from './useTradeInstrument';

const KIND_LABELS: Record<TicketKind, string> = { market: 'Market', limit: 'Limit', bbo: 'BBO', stop: 'Stop' };

const EMPTY_TICKET: OrderTicket = {
  kind: 'market', quantity: '', price: '', bestPrice: 'join', postOnly: false, reduceOnly: false, takeProfit: '', stopLoss: '',
};

/** Order entry for the traded instrument. Offers only what the broker supports. */
export function OrderTicketForm({ snapshot }: { snapshot: ExecutionAccountState }) {
  const connection = useExecutionStore(state => state.connection);
  const isSubmitting = useExecutionStore(state => state.isSubmitting);
  const placeOrder = useExecutionStore(state => state.placeOrder);
  const flatten = useExecutionStore(state => state.flatten);
  const chartPrice = useBacktestStore(state => state.rawData[state.currentIndex]?.close);
  const upColor = useChartStyleStore(state => state.upColor);
  const downColor = useChartStyleStore(state => state.downColor);
  const { symbol, instrument, chartSymbol } = useTradeInstrument();
  const quote = useQuote(symbol);
  const runLiveAction = useLiveAction();

  const [ticket, setTicket] = useState(EMPTY_TICKET);
  const [ticketError, setTicketError] = useState<string | null>(null);
  const update = (changes: Partial<OrderTicket>) => {
    setTicket(current => ({ ...current, ...changes }));
    setTicketError(null);
  };

  // Prices and size belong to one instrument and must not carry over to another.
  const [ticketSymbol, setTicketSymbol] = useState(symbol);
  if (ticketSymbol !== symbol) {
    setTicketSymbol(symbol);
    update({ quantity: '', price: '', takeProfit: '', stopLoss: '' });
  }

  const capabilities = connection?.capabilities ?? BASIC_EXECUTION_CAPABILITIES;
  const kinds = (['market', 'limit', 'bbo', 'stop'] as const).filter(kind =>
    kind === 'bbo' ? capabilities.bestPrice : capabilities.orderTypes.includes(kind));
  const isLimit = ticket.kind === 'limit' || ticket.kind === 'bbo';
  const quantity = ticket.quantity || String(instrument?.minQuantity ?? 1);
  const balance = snapshot.balances?.find(item => item.asset === instrument?.marginAsset);
  const available = snapshot.sharedCollateral
    ? `${formatCurrency(snapshot.buyingPower)} available`
    : balance && `${formatNumber(balance.available, 2)} ${balance.asset} available`;
  const referencePrice = quote ? (quote.bid + quote.ask) / 2 : symbol === chartSymbol ? chartPrice : undefined;
  const notional = instrument?.marginAsset && referencePrice ? Number(quantity) * referencePrice : undefined;

  const send = (side: OrderSide) => {
    const { order, error } = buildOrder({ ...ticket, quantity }, side, symbol, instrument, quote);
    setTicketError(error ?? null);
    if (!order) return;
    void runLiveAction({
      description: `Submit live ${describeOrder(order)}?`,
      confirmLabel: 'Send live order',
      submit: async () => { await placeOrder(order); },
    });
  };

  const canTrade = Boolean(symbol) && !isSubmitting && (ticket.kind === 'market' || ticket.kind === 'bbo' || Number(ticket.price) > 0);
  const kindLabel = KIND_LABELS[ticket.kind];

  return (
    <div className="space-y-2">
      <InstrumentPicker />

      {connection?.subscribeQuote && symbol && (
        <div className="grid grid-cols-2 gap-2" aria-label="Best bid and offer">
          {([['Bid', quote?.bid, 'text-emerald-400'], ['Ask', quote?.ask, 'text-red-400']] as const).map(([label, price, color]) => (
            <button
              key={label}
              type="button"
              disabled={!price}
              onClick={() => update({ price: String(price), ...(ticket.kind !== 'stop' && { kind: 'limit' as const }) })}
              title={`Use the ${label.toLowerCase()} as the order price`}
              className="rounded-lg border border-dark-700 bg-dark-900 px-2 py-1.5 text-left hover:border-slate-500 disabled:opacity-50"
            >
              <span className="block text-[10px] uppercase text-slate-500">{label}</span>
              <span className={`font-mono text-xs font-bold ${color}`}>{formatPrice(price, instrument)}</span>
            </button>
          ))}
        </div>
      )}

      <div role="group" aria-label="Order type" className="flex gap-1 rounded-lg border border-dark-700 bg-dark-900 p-1">
        {kinds.map(kind => (
          <button
            key={kind}
            type="button"
            aria-pressed={ticket.kind === kind}
            onClick={() => update({ kind })}
            className={`flex-1 rounded-md py-1.5 text-xs font-medium ${ticket.kind === kind ? 'bg-dark-700 text-white' : 'text-slate-400 hover:text-white'}`}
          >
            {KIND_LABELS[kind]}
          </button>
        ))}
      </div>

      <div>
        <label htmlFor="actual-order-size" className={LABEL}>
          Order Size {instrument?.baseAsset ? `(${instrument.baseAsset})` : symbol ? `· ${symbol}` : ''}
        </label>
        <input
          id="actual-order-size"
          type="number"
          min={instrument?.minQuantity ?? 1}
          step={instrument?.quantityStep ?? 1}
          value={ticket.quantity}
          placeholder={quantity}
          onChange={event => update({ quantity: event.target.value })}
          disabled={isSubmitting}
          className={FIELD}
        />
        {(notional !== undefined || available) && (
          <div className="mt-1 flex justify-between text-[10px] text-slate-500">
            <span>{notional !== undefined && `≈ ${formatNumber(notional, 2)} ${instrument?.marginAsset}`}</span>
            <span>{available}</span>
          </div>
        )}
      </div>

      {(ticket.kind === 'limit' || ticket.kind === 'stop') && (
        <input
          type="number"
          min="0"
          step="any"
          aria-label={ticket.kind === 'stop' ? 'Trigger price' : 'Limit price'}
          value={ticket.price}
          onChange={event => update({ price: event.target.value })}
          placeholder={referencePrice ? `Current ${formatPrice(referencePrice, instrument)}` : ticket.kind === 'stop' ? 'Trigger price' : 'Limit price'}
          disabled={isSubmitting}
          className={FIELD}
        />
      )}

      {ticket.kind === 'bbo' && (
        <select aria-label="BBO price" value={ticket.bestPrice} onChange={event => update({ bestPrice: event.target.value as OrderTicket['bestPrice'] })} className={FIELD}>
          <option value="join">Join: buy at bid, sell at ask</option>
          <option value="cross">Take: buy at ask, sell at bid</option>
        </select>
      )}

      {capabilities.bracket && ticket.kind !== 'stop' && !ticket.reduceOnly && (
        <div className="grid grid-cols-2 gap-2">
          <input type="number" min="0" step="any" aria-label="Take profit" placeholder="Take profit" value={ticket.takeProfit}
            onChange={event => update({ takeProfit: event.target.value })} disabled={isSubmitting} className={FIELD} />
          <input type="number" min="0" step="any" aria-label="Stop loss" placeholder="Stop loss" value={ticket.stopLoss}
            onChange={event => update({ stopLoss: event.target.value })} disabled={isSubmitting} className={FIELD} />
        </div>
      )}

      {(capabilities.reduceOnly || capabilities.postOnly) && (
        <div className="flex gap-4 text-xs text-slate-400">
          {capabilities.reduceOnly && (
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={ticket.reduceOnly} onChange={event => update({ reduceOnly: event.target.checked })} className="accent-primary-500" />
              Reduce-only
            </label>
          )}
          {capabilities.postOnly && isLimit && !(ticket.kind === 'bbo' && ticket.bestPrice === 'cross') && (
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={ticket.postOnly} onChange={event => update({ postOnly: event.target.checked })} className="accent-primary-500" />
              Post-only
            </label>
          )}
        </div>
      )}

      {ticketError && <p className="text-xs text-red-300" role="alert">{ticketError}</p>}

      <div className="grid grid-cols-2 gap-2">
        {([['buy', 'Buy', upColor], ['sell', 'Sell', downColor]] as const).map(([side, label, color]) => (
          <button
            key={side}
            type="button"
            onClick={() => send(side)}
            disabled={!canTrade}
            style={{ backgroundColor: color }}
            className="rounded-lg py-2.5 text-xs font-bold text-white transition-all hover:brightness-110 disabled:opacity-50"
          >
            {label} {kindLabel}
          </button>
        ))}
        <button
          type="button"
          onClick={() => void runLiveAction({
            description: 'Flatten all live positions and cancel all working orders? This sends live broker orders.',
            confirmLabel: 'Flatten account',
            submit: () => flatten(),
          })}
          disabled={isSubmitting}
          className="col-span-2 flex items-center justify-center gap-2 rounded-lg bg-slate-700 py-2.5 text-xs font-bold text-white transition-all hover:bg-slate-600 disabled:opacity-50"
        >
          <CircleOff size={14} />
          Flatten Account
        </button>
      </div>
    </div>
  );
}
