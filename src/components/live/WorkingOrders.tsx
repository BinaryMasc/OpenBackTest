import type { ExecutionInstrument, OrderUpdate } from '../../services/execution';
import { useExecutionStore } from '../../store/useExecutionStore';
import { formatNumber, formatPrice } from './formatters';
import { CARD, DANGER_BUTTON, EMPTY, SECTION_TITLE, SMALL_BUTTON } from './styles';
import { useLiveAction } from './useLiveAction';

const isWorking = (order: OrderUpdate) => order.status === 'working' || order.status === 'partially-filled';

export function WorkingOrders({ orders, instruments }: { orders: OrderUpdate[]; instruments: ExecutionInstrument[] }) {
  const isSubmitting = useExecutionStore(state => state.isSubmitting);
  const cancelOrder = useExecutionStore(state => state.cancelOrder);
  const cancelAll = useExecutionStore(state => state.cancelAll);
  const runLiveAction = useLiveAction();
  const working = orders.filter(isWorking);

  return (
    <div>
      <div className={`${SECTION_TITLE} justify-between`}>
        <span>Working Orders</span>
        {working.length > 0 && (
          <button
            type="button"
            onClick={() => void runLiveAction({
              description: `Cancel all ${working.length} working orders in this account, including stop losses?`,
              confirmLabel: 'Cancel all orders',
              submit: () => cancelAll(),
            })}
            disabled={isSubmitting}
            className={DANGER_BUTTON}
          >
            Cancel all
          </button>
        )}
      </div>
      {working.length === 0 ? (
        <div className={EMPTY}>No working orders.</div>
      ) : (
        <div className="space-y-2">
          {working.map(order => {
            const instrument = instruments.find(item => item.symbol === order.symbol);
            return (
              <div key={order.orderId} className={`${CARD} flex items-center justify-between gap-2`}>
                <div className="min-w-0">
                  <div className="font-medium text-slate-200">
                    {order.side.toUpperCase()} {order.closesPosition ? 'full position' : formatNumber(order.quantity, 8)} {order.symbol}
                  </div>
                  <div className="mt-1 text-[10px] text-slate-500">
                    {order.orderType.replace('-', ' ')} @ {formatPrice(order.stopPrice ?? order.limitPrice, instrument)}
                    {order.filledQuantity > 0 && ` · ${formatNumber(order.filledQuantity, 8)} filled`}
                    {order.reduceOnly && ' · reduce-only'}
                  </div>
                  {(order.takeProfitPrice || order.stopLossPrice) && (
                    <div className={`mt-1 text-[10px] ${order.bracketPending ? 'text-amber-300' : 'text-slate-500'}`}>
                      TP {formatPrice(order.takeProfitPrice, instrument)} · SL {formatPrice(order.stopLossPrice, instrument)}
                      {order.bracketPending && ' · sent on fill, keep this tab open'}
                    </div>
                  )}
                </div>
                <button type="button" onClick={() => void cancelOrder(order.orderId)} disabled={isSubmitting} className={SMALL_BUTTON}>
                  Cancel
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
