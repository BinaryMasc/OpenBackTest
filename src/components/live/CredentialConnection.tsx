import { useEffect, useState, type FormEvent } from 'react';
import { Loader, PlugZap } from 'lucide-react';
import { clearCredentials, loadCredentials, saveCredentials } from '../../services/credentialStorage';
import type { StandaloneExecutionProvider } from '../../services/executionRegistry';
import { useExecutionStore } from '../../store/useExecutionStore';
import { CARD, DANGER_BUTTON, FIELD, LABEL } from './styles';

const getRecordId = (providerId: string, environment: string) => `execution:${providerId}:${environment}`;

/** Sign-in form built from the provider's own fields, environments and notes. */
export function CredentialConnection({ provider }: { provider: StandaloneExecutionProvider }) {
  const connection = useExecutionStore(state => state.connection);
  const isLoading = useExecutionStore(state => state.isLoading);
  const hasPendingBracket = useExecutionStore(state => state.accountState?.orders.some(order => order.bracketPending) ?? false);
  const connectProvider = useExecutionStore(state => state.connectProvider);
  const disconnect = useExecutionStore(state => state.disconnect);
  const requestConfirmation = useExecutionStore(state => state.requestConfirmation);

  const [environment, setEnvironment] = useState(provider.environments[0].id);
  const [credentials, setCredentials] = useState<Record<string, string>>({});
  const [remember, setRemember] = useState(false);
  const recordId = getRecordId(provider.id, environment);

  useEffect(() => {
    let isCurrent = true;
    void loadCredentials(recordId).then(stored => {
      if (!isCurrent) return;
      setCredentials(stored as Record<string, string> | null ?? {});
      setRemember(stored !== null);
    });
    return () => { isCurrent = false; };
  }, [recordId]);

  const connect = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = Object.fromEntries(provider.credentialFields.map(({ id }) => [id, (credentials[id] ?? '').trim()]));
    if (!await connectProvider({ environment, credentials: trimmed })) return;
    if (remember) await saveCredentials(recordId, trimmed);
    else await clearCredentials(recordId);
  };

  if (connection) {
    return (
      <div className={`${CARD} flex items-center justify-between gap-2`}>
        <span className="text-emerald-400">Connected to {provider.name}</span>
        <button
          type="button"
          className={DANGER_BUTTON}
          onClick={() => {
            if (!hasPendingBracket) {
              disconnect();
              return;
            }
            requestConfirmation({
              description: 'A limit order is waiting to fill before its TP/SL can be sent. If you disconnect, it can fill without protection.',
              confirmLabel: 'Disconnect anyway',
              submit: async () => disconnect(),
            });
          }}
        >
          Disconnect
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={event => void connect(event)} className="space-y-3">
      <div>
        <label htmlFor="live-environment" className={LABEL}>Environment</label>
        {provider.environments.length > 1 ? (
          <select id="live-environment" value={environment} onChange={event => setEnvironment(event.target.value)} disabled={isLoading} className={FIELD}>
            {provider.environments.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        ) : (
          <output id="live-environment" className="block text-xs text-slate-300">{provider.environments[0].label}</output>
        )}
      </div>
      {provider.credentialFields.map(field => (
        <div key={field.id}>
          <label htmlFor={`live-${field.id}`} className={LABEL}>{field.label}</label>
          <input
            id={`live-${field.id}`}
            type={field.secret ? 'password' : 'text'}
            value={credentials[field.id] ?? ''}
            onChange={event => setCredentials(current => ({ ...current, [field.id]: event.target.value }))}
            autoComplete="off"
            spellCheck={false}
            required
            disabled={isLoading}
            className={FIELD}
          />
        </div>
      ))}
      <label className="flex items-center gap-2 text-xs text-slate-400">
        <input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)} className="accent-primary-500" />
        Remember encrypted in this browser
      </label>
      <ul className="list-disc space-y-1 pl-4 text-[11px] leading-4 text-slate-500">
        {provider.notes.map(note => <li key={note}>{note}</li>)}
      </ul>
      <button
        type="submit"
        disabled={isLoading}
        className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-600/50 bg-dark-700 py-2.5 text-xs font-bold text-white hover:brightness-110 disabled:opacity-50"
      >
        {isLoading ? <Loader size={14} className="animate-spin" /> : <PlugZap size={14} />}
        {isLoading ? 'Connecting…' : `Connect ${provider.name}`}
      </button>
    </form>
  );
}
