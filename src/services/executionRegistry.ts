import type { ExecutionConnection } from './execution';
import { BINANCE_EXECUTION_ID, BinanceExecution } from './exchanges/binanceExecution';
import { BITGET_EXECUTION_ID, BitgetExecution } from './exchanges/bitgetExecution';
import { RITHMIC_SOURCE_ID, RITHMIC_SOURCE_NAME } from './rithmic';

export interface ExecutionConnectOptions {
  environment: string;
  credentials: Record<string, string>;
}

export interface ExecutionCredentialField {
  id: string;
  label: string;
  secret?: boolean;
}

/** Trades through the authenticated connection that also feeds the chart. */
export interface SharedExecutionProvider {
  readonly id: string;
  readonly name: string;
  readonly kind: 'market-data';
}

/** Signs in on its own, so the chart can use any data source. */
export interface StandaloneExecutionProvider {
  readonly id: string;
  readonly name: string;
  readonly kind: 'standalone';
  /** The first one is preselected. */
  readonly environments: ReadonlyArray<{ id: string; label: string }>;
  readonly credentialFields: readonly ExecutionCredentialField[];
  /** Requirements and limits the user should know before connecting. */
  readonly notes: readonly string[];
  connect: (options: ExecutionConnectOptions) => Promise<ExecutionConnection>;
}

export type ExecutionProvider = SharedExecutionProvider | StandaloneExecutionProvider;

const ENVIRONMENTS = [{ id: 'demo', label: 'Demo' }, { id: 'live', label: 'Live (real funds)' }];
const KEY_ADVICE = 'Create a key with futures trading only. Never enable withdrawals, and restrict it to your IP address.';

const EXECUTION_PROVIDERS = new Map<string, ExecutionProvider>();

/** Register a provider without changing the store or the panel. */
export function registerExecutionProvider(provider: ExecutionProvider): void {
  EXECUTION_PROVIDERS.set(provider.id, provider);
}

export const getExecutionProvider = (id: string) => EXECUTION_PROVIDERS.get(id);

export const listExecutionProviders = () => [...EXECUTION_PROVIDERS.values()];

export const DEFAULT_EXECUTION_PROVIDER_ID = RITHMIC_SOURCE_ID;

registerExecutionProvider({ id: RITHMIC_SOURCE_ID, name: RITHMIC_SOURCE_NAME, kind: 'market-data' });

registerExecutionProvider({
  id: BINANCE_EXECUTION_ID,
  name: 'Binance Futures',
  kind: 'standalone',
  environments: ENVIRONMENTS,
  credentialFields: [
    { id: 'apiKey', label: 'API key' },
    { id: 'apiSecret', label: 'API secret', secret: true },
  ],
  notes: [
    KEY_ADVICE,
    'Portfolio Margin accounts are detected automatically. Their keys need "Enable Portfolio Margin Trading".',
    'TP/SL on a limit order is sent when the order fills. Keep this tab open until then.',
    'Demo needs the local server (npm run dev or npm run preview).',
  ],
  connect: BinanceExecution.connect,
});

registerExecutionProvider({
  id: BITGET_EXECUTION_ID,
  name: 'Bitget Futures',
  kind: 'standalone',
  environments: ENVIRONMENTS,
  credentialFields: [
    { id: 'apiKey', label: 'API key' },
    { id: 'apiSecret', label: 'API secret', secret: true },
    { id: 'passphrase', label: 'Passphrase', secret: true },
  ],
  notes: [
    KEY_ADVICE,
    'Bitget needs the local server (npm run dev or npm run preview).',
    'Works with classic futures accounts, not with the Unified Trading Account.',
  ],
  connect: BitgetExecution.connect,
});
