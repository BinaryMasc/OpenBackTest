import { useEffect } from 'react';
import { useExecutionStore } from '../store/useExecutionStore';

/** Warns before closing the page while an entry still needs it to send its TP/SL. */
export function usePendingBracketGuard() {
  const hasPending = useExecutionStore(state => state.accountState?.orders.some(order => order.bracketPending) ?? false);

  useEffect(() => {
    if (!hasPending) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasPending]);
}
