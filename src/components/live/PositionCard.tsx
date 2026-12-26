import { useState } from 'react';
import type { ExecutionInstrument, ExecutionPosition, OrderUpdate } from '../../services/execution';
import { getBracketError, parsePrice } from '../../lib/trading/orderTicket';
import { floorToStep } from '../../lib/trading/precision';
import { useExecutionStore } from '../../store/useExecutionStore';
import { formatCurrency, formatNumber, formatPrice, pnlClass } from './formatters';
import { CARD, DANGER_BUTTON, FIELD, SMALL_BUTTON } from './styles';
import { useLiveAction } from './useLiveAction';

interface PositionCardProps {
  position: ExecutionPosition;
  orders: OrderUpdate[];
  instrument?: ExecutionInstrument;
}

/** One open position with its exits. Actions appear only when the broker supports them. */
export function PositionCard({ position, orders, instrument }: PositionCardProps) {
  const connection = useExecutionStore(state => state.connection);
  const isSubmitting = useExecutionStore(state => state.isSubmitting);
  const closePosition = useExecutionStore(state => state.closePosition);
  const setProtection = useExecutionStore(state => state.setProtection);
  const runLiveAction = useLiveAction();
  const [draft, setDraft] = useState<{ takeProfit: string; stopLoss: string } | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);

  const { symbol, side, quantity } = position;
  const isOpen = side !== 'flat' && quantity > 0;
  const exitSide = side === 'long' ? 'sell' : 'buy';
  const findLeg = (type: OrderUpdate['orderType']) => orders.find(order =>
    order.symbol === symbol && order.side === exitSide && order.orderType === type && order.closesPosition)?.stopPrice;
  const takeProfit = findLeg('take-profit');
  const stopLoss = findLeg('stop');
  const half = floorToStep(quantity / 2, instrument?.quantityStep ?? 1);

  const close = (size: number) => {
    if (side === 'flat') return;
    void runLiveAction({
      description: `Close ${formatNumber(size, 8)} of ${formatNumber(quantity, 8)} ${symbol} (${side}) at market?`,
      confirmLabel: 'Close position',
      submit: async () => { await closePosition({ symbol, side, quantity: size }); },
    });
  };

  const saveProtection = () => {
    if (!draft || side === 'flat') return;
    const next = { takeProfit: parsePrice(draft.takeProfit, instrument), stopLoss: parsePrice(draft.stopLoss, instrument) };
    const error = Number.isNaN(next.takeProfit) || Number.isNaN(next.stopLoss)
      ? 'Enter valid prices.'
      : getBracketError(side, position.markPrice, next.takeProfit, next.stopLoss);
    setDraftError(error);
    if (error) return;
    // Unchanged legs are left out so they are not sent again.
    const request = {
      symbol,
      side,
      ...(next.takeProfit !== takeProfit && { takeProfitPrice: next.takeProfit ?? null }),
      ...(next.stopLoss !== stopLoss && { stopLossPrice: next.stopLoss ?? null }),
    };
    void runLiveAction({
      description: `Set ${symbol} (${side}) take profit to ${next.takeProfit ?? 'none'} and stop loss to ${next.stopLoss ?? 'none'}?`,
      confirmLabel: 'Update TP/SL',
      submit: async () => { if (await setProtection(request)) setDraft(null); },
    });
  };

  return (
    <div className={CARD}>
      <div className="flex items-center justify-between font-bold">
        <span className="text-slate-200">{symbol}{position.leverage && <span className="ml-1.5 text-[10px] text-slate-500">{position.leverage}x</span>}</span>
        <span className={side === 'long' ? 'text-emerald-400' : side === 'short' ? 'text-red-400' : 'text-slate-400'}>
          {side.toUpperCase()} {formatNumber(quantity, 8)}
        </span>
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-slate-500">
        <span>Avg {formatPrice(position.averagePrice, instrument)}</span>
        <span className={pnlClass(position.unrealizedPnL)}>Open P&L {formatCurrency(position.unrealizedPnL)}</span>
      </div>
      {(position.markPrice || position.liquidationPrice) && (
        <div className="mt-1 flex justify-between text-[10px] text-slate-500">
          <span>Mark {formatPrice(position.markPrice, instrument)}</span>
          <span>Liq. {formatPrice(position.liquidationPrice, instrument)}</span>
        </div>
      )}
      {connection?.setProtection && isOpen && (
        <div className="mt-1 flex justify-between text-[10px]">
          <span className={takeProfit ? 'text-emerald-400' : 'text-slate-500'}>TP {formatPrice(takeProfit, instrument)}</span>
          <span className={stopLoss ? 'text-red-400' : 'text-amber-300'}>SL {stopLoss ? formatPrice(stopLoss, instrument) : 'not set'}</span>
        </div>
      )}

      {isOpen && (connection?.closePosition || connection?.setProtection) && (
        <div className="mt-2 flex gap-1.5">
          {connection.setProtection && (
            <button
              type="button"
              onClick={() => {
                setDraftError(null);
                setDraft(draft ? null : { takeProfit: takeProfit?.toString() ?? '', stopLoss: stopLoss?.toString() ?? '' });
              }}
              aria-expanded={draft !== null}
              className={SMALL_BUTTON}
            >
              TP/SL
            </button>
          )}
          {connection.closePosition && (
            <>
              <button type="button" onClick={() => close(half)} disabled={isSubmitting || half <= 0} className={`${SMALL_BUTTON} ml-auto`}>Close 50%</button>
              <button type="button" onClick={() => close(quantity)} disabled={isSubmitting} className={DANGER_BUTTON}>Close</button>
            </>
          )}
        </div>
      )}

      {draft && isOpen && (
        <div className="mt-2 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <input type="number" min="0" step="any" aria-label={`${symbol} take profit`} placeholder="Take profit" value={draft.takeProfit}
              onChange={event => setDraft({ ...draft, takeProfit: event.target.value })} className={FIELD} />
            <input type="number" min="0" step="any" aria-label={`${symbol} stop loss`} placeholder="Stop loss" value={draft.stopLoss}
              onChange={event => setDraft({ ...draft, stopLoss: event.target.value })} className={FIELD} />
          </div>
          {draftError && <p className="text-[11px] text-red-300" role="alert">{draftError}</p>}
          <button type="button" onClick={saveProtection} disabled={isSubmitting} className={`${SMALL_BUTTON} w-full`}>Save TP/SL</button>
        </div>
      )}
    </div>
  );
}
