import { ExchangeError, getProxyUrl, requestExchange } from './http';
import type { RequestSigner } from './signing';

export interface BitgetCredentials { apiKey: string; passphrase: string }

const EXCHANGE = 'Bitget';
const SUCCESS = '00000';
/** Shared by both environments. Bitget answers 404 to demo requests for it. */
const TIME_PATH = '/api/v2/public/time';

/** Authenticated access to the Bitget v2 futures REST API through the local proxy. */
export class BitgetClient {
  readonly isDemo: boolean;
  private readonly credentials: BitgetCredentials;
  private readonly signer: RequestSigner;
  private clockOffsetMs = 0;

  constructor(credentials: BitgetCredentials, signer: RequestSigner, isDemo: boolean) {
    this.credentials = credentials;
    this.signer = signer;
    this.isDemo = isDemo;
  }

  async syncClock(): Promise<void> {
    const sentAt = Date.now();
    const { serverTime } = await this.get<{ serverTime: string }>(TIME_PATH);
    this.clockOffsetMs = Math.round(Number(serverTime) - (sentAt + Date.now()) / 2);
  }

  get<T>(path: string, params: Record<string, string> = {}): Promise<T> {
    const query = new URLSearchParams(params).toString();
    return this.send<T>('GET', query ? `${path}?${query}` : path);
  }

  post<T>(path: string, body: Record<string, unknown>): Promise<T> {
    return this.send<T>('POST', path, JSON.stringify(body));
  }

  /** Message that authenticates the private WebSocket. */
  async createLogin(): Promise<string> {
    const timestamp = String(Math.floor(this.now() / 1000));
    return JSON.stringify({
      op: 'login',
      args: [{ ...this.credentials, timestamp, sign: await this.signer.base64(`${timestamp}GET/user/verify`) }],
    });
  }

  private now(): number {
    return Date.now() + this.clockOffsetMs;
  }

  private async send<T>(method: string, path: string, body = ''): Promise<T> {
    const timestamp = String(this.now());
    const { status, data: response } = await requestExchange<{ code?: string; msg?: string; data: T }>(
      EXCHANGE,
      `${getProxyUrl('bitget')}${path}`,
      {
        method,
        body: body || undefined,
        headers: {
          'ACCESS-KEY': this.credentials.apiKey,
          'ACCESS-SIGN': await this.signer.base64(`${timestamp}${method}${path}${body}`),
          'ACCESS-TIMESTAMP': timestamp,
          'ACCESS-PASSPHRASE': this.credentials.passphrase,
          'Content-Type': 'application/json',
          ...(this.isDemo && path !== TIME_PATH && { paptrading: '1' }),
        },
      }
    );
    if (response?.code !== SUCCESS) {
      throw new ExchangeError(`${EXCHANGE}: ${response?.msg ?? `HTTP ${status}`}`, { code: String(response?.code ?? status) });
    }
    return response.data;
  }
}
