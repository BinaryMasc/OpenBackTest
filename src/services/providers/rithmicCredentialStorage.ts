import { DEFAULT_RITHMIC_GATEWAY_ADDRESS, type RithmicCredentials } from './rithmic';
import { clearCredentials, loadCredentials, saveCredentials } from '../credentialStorage';

const RECORD_ID = 'current';

export async function loadStoredRithmicCredentials(): Promise<RithmicCredentials | null> {
  const stored = await loadCredentials(RECORD_ID) as Partial<RithmicCredentials> | null;
  if (typeof stored?.username !== 'string' || typeof stored.password !== 'string') return null;
  return {
    username: stored.username,
    password: stored.password,
    gatewayUrl: stored.gatewayUrl || DEFAULT_RITHMIC_GATEWAY_ADDRESS
  };
}

export const saveRithmicCredentials = (credentials: RithmicCredentials) => saveCredentials(RECORD_ID, credentials);

export const clearStoredRithmicCredentials = () => clearCredentials(RECORD_ID);
