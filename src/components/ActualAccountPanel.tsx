import { AlertTriangle, Loader, RefreshCw, ShieldCheck } from 'lucide-react';
import { getExecutionProvider, listExecutionProviders } from '../services/executionRegistry';
import { useExecutionStore } from '../store/useExecutionStore';
import { ConfirmationDialog } from './live/ConfirmationDialog';
import { CredentialConnection } from './live/CredentialConnection';
import { getLivePanel } from './live/livePanelRegistry';
import { StandardTradingBody } from './live/StandardTradingBody';
import { FIELD, LABEL } from './live/styles';

/**
 * Frame of the live-trading panel: broker choice, account, errors and
 * confirmations. The selected provider supplies the rest (see livePanelRegistry).
 */
export function ActualAccountPanel() {
  const {
    providerId,
    connection,
    accounts,
    selectedAccountId,
    accountState,
    status,
    isLoading,
    error,
    selectProvider,
    refresh,
    selectAccount,
    askForConfirmations,
    setAskForConfirmations,
  } = useExecutionStore();

  const provider = getExecutionProvider(providerId);
  const { Connection, Body = StandardTradingBody } = getLivePanel(providerId);
  const isStandalone = provider?.kind === 'standalone';

  return (
    <div className="space-y-4 border-t border-dark-700/50 pt-4">
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-500">
            <ShieldCheck size={12} className="text-amber-400" />
            Live Account
          </div>
          <div className="mt-1 text-xs text-slate-400">Broker-sourced data and live execution</div>
        </div>
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={isLoading || !connection}
          className="rounded-md border border-dark-700 bg-dark-900 p-1.5 text-slate-400 transition-colors hover:text-white disabled:opacity-40"
          title="Refresh account data"
          aria-label="Refresh account data"
        >
          {isLoading ? <Loader size={14} className="animate-spin" /> : <RefreshCw size={14} />}
        </button>
      </div>

      <div>
        <label htmlFor="live-provider" className={LABEL}>Broker</label>
        <select
          id="live-provider"
          value={providerId}
          onChange={event => selectProvider(event.target.value)}
          // A signed-in session may still have work to do, so it must be closed explicitly.
          disabled={isLoading || (isStandalone && connection !== null)}
          className={FIELD}
        >
          {listExecutionProviders().map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </div>

      {Connection ? <Connection /> : isStandalone && <CredentialConnection key={providerId} provider={provider} />}

      <div className="rounded-lg border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-[10px] leading-4 text-amber-200/80">
        Live mode sends orders to the selected broker account. Review the symbol and quantity before submitting.
      </div>

      {accounts.length > 0 && (
        <div>
          <label htmlFor="actual-account" className={LABEL}>Trading Account</label>
          <select
            id="actual-account"
            value={selectedAccountId || ''}
            onChange={event => void selectAccount(event.target.value)}
            className={FIELD}
          >
            {accounts.map(account => <option key={account.id} value={account.id}>{account.displayName || account.id}</option>)}
          </select>
        </div>
      )}

      {error && (
        <div className="flex gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs leading-5 text-red-300" role="alert">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          <span className="min-w-0 break-words">{error}</span>
        </div>
      )}

      {status?.state === 'degraded' && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs leading-5 text-amber-200" role="status">
          Account data may be out of date. {status.message}
        </div>
      )}

      {accountState && <Body snapshot={accountState} />}

      <label className="flex items-center gap-2 text-xs text-slate-400">
        <input
          type="checkbox"
          checked={askForConfirmations}
          onChange={event => setAskForConfirmations(event.target.checked)}
          className="h-3.5 w-3.5 accent-primary-500"
        />
        Ask for confirmations
      </label>

      <ConfirmationDialog />
    </div>
  );
}
