import { useExecutionStore } from '../../store/useExecutionStore';
import { useChartStyleStore } from '../../store/useChartStyleStore';

/** Confirms orders from the panel and from the chart. */
export function ConfirmationDialog() {
  const pending = useExecutionStore(state => state.pendingConfirmation);
  const clearConfirmation = useExecutionStore(state => state.clearConfirmation);
  const upColor = useChartStyleStore(state => state.upColor);
  if (!pending) return null;

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-transparent p-4"
      role="presentation"
      onMouseDown={event => {
        if (event.target === event.currentTarget) clearConfirmation();
      }}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-dark-700 bg-dark-800 p-5 shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="live-trade-confirmation-title"
      >
        <div className="mb-2 text-sm font-bold text-white" id="live-trade-confirmation-title">Confirm live trade</div>
        <p className="text-sm leading-6 text-slate-300">{pending.description}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={clearConfirmation}
            className="rounded-lg border border-dark-600 px-4 py-2 text-xs font-bold text-slate-300 transition-colors hover:bg-dark-700"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              clearConfirmation();
              void pending.submit();
            }}
            className="rounded-lg px-4 py-2 text-xs font-bold text-white transition-all hover:brightness-110"
            style={{ backgroundColor: upColor }}
          >
            {pending.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
