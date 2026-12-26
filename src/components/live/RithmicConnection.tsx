import { useEffect } from 'react';
import { useExecutionStore } from '../../store/useExecutionStore';
import { useMarketDataStore } from '../../store/useMarketDataStore';

/** Follows the market-data connection, which owns the broker session. */
export function RithmicConnection() {
  const marketConnection = useMarketDataStore(state => state.connectionRef);
  const isMarketConnected = useMarketDataStore(state => state.isConnected);
  const brokerConnection = useExecutionStore(state => state.connection);
  const connect = useExecutionStore(state => state.connect);

  useEffect(() => {
    void connect();
    return () => useExecutionStore.getState().disconnect();
  }, [marketConnection, isMarketConnected, connect]);

  if (brokerConnection) return null;
  return (
    <div className="rounded-lg border border-dark-700 bg-dark-900/50 p-3 text-xs leading-5 text-slate-400">
      Connect Rithmic from the Data Source section to load trading accounts.
    </div>
  );
}
