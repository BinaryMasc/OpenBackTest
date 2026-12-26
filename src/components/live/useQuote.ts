import { useEffect, useState } from 'react';
import type { ExecutionQuote } from '../../services/execution';
import { useExecutionStore } from '../../store/useExecutionStore';

/** Best bid and offer of an instrument, or null while there is no current quote. */
export function useQuote(symbol: string): ExecutionQuote | null {
  const connection = useExecutionStore(state => state.connection);
  const [latest, setLatest] = useState<{ symbol: string; quote: ExecutionQuote | null } | null>(null);

  useEffect(() => {
    if (!symbol || !connection?.subscribeQuote) return;
    const subscription = connection.subscribeQuote(symbol, quote => setLatest({ symbol, quote }));
    return () => {
      subscription.close();
      setLatest(null);
    };
  }, [connection, symbol]);

  // A quote of the previous instrument must never price an order of this one.
  return latest?.symbol === symbol ? latest.quote : null;
}
