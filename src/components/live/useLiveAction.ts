import { useCallback } from 'react';
import { useExecutionStore } from '../../store/useExecutionStore';
import type { ExecutionConfirmation } from '../../services/execution';

/** Runs a broker action, asking first unless the user turned confirmations off. */
export function useLiveAction() {
  const askForConfirmations = useExecutionStore(state => state.askForConfirmations);
  const requestConfirmation = useExecutionStore(state => state.requestConfirmation);
  return useCallback(async (action: ExecutionConfirmation) => {
    if (askForConfirmations) requestConfirmation(action);
    else await action.submit();
  }, [askForConfirmations, requestConfirmation]);
}
