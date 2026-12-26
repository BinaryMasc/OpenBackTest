import { ExchangeError, requestExchange } from './http';
import type { RequestSigner } from './signing';

type Params = Record<string, string | number | boolean | undefined>;

const EXCHANGE = 'Binance';
const RECEIVE_WINDOW_MS = 5000;
const TIMESTAMP_REJECTED = '-1021';
/** Portfolio Margin accounts are served by their own host. */
const PORTFOLIO_MARGIN_URL = 'https://papi.binance.com';

/** Authenticated access to the Binance USD-M Futures and Portfolio Margin REST APIs. */
export class BinanceClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly signer: RequestSigner;
  /** Signed requests fail when the computer clock drifts, so server time is used. */
  private clockOffsetMs = 0;

  constructor(baseUrl: string, apiKey: string, signer: RequestSigner) {
    this.baseUrl = baseUrl;
    this.apiKey = apiKey;
    this.signer = signer;
  }

  async syncClock(): Promise<void> {
    const sentAt = Date.now();
    const { serverTime } = await this.send<{ serverTime: number }>('GET', '/fapi/v1/time', new URLSearchParams(), false);
    this.clockOffsetMs = Math.round(serverTime - (sentAt + Date.now()) / 2);
  }

  /** Requests that identify the key without a signature, or need no key at all. */
  unsigned<T>(method: string, path: string, params: Params = {}): Promise<T> {
    return this.send<T>(method, path, this.toQuery(params), path.endsWith('/listenKey'));
  }

  async signed<T>(method: string, path: string, params: Params = {}): Promise<T> {
    try {
      return await this.sendSigned<T>(method, path, params);
    } catch (error) {
      // The exchange rejected the request before acting on it, so a retry is safe.
      if (!(error instanceof ExchangeError) || error.code !== TIMESTAMP_REJECTED) throw error;
      await this.syncClock();
      return this.sendSigned<T>(method, path, params);
    }
  }

  private async sendSigned<T>(method: string, path: string, params: Params): Promise<T> {
    const query = this.toQuery({ ...params, recvWindow: RECEIVE_WINDOW_MS, timestamp: Date.now() + this.clockOffsetMs });
    query.set('signature', await this.signer.hex(query.toString()));
    return this.send<T>(method, path, query, true);
  }

  private toQuery(params: Params): URLSearchParams {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined) query.set(key, String(value));
    }
    return query;
  }

  private async send<T>(method: string, path: string, query: URLSearchParams, withKey: boolean): Promise<T> {
    const { ok, status, data } = await requestExchange<T & { code?: number | string; msg?: string }>(
      EXCHANGE,
      `${path.startsWith('/papi/') ? PORTFOLIO_MARGIN_URL : this.baseUrl}${path}${query.size ? `?${query}` : ''}`,
      { method, headers: withKey ? { 'X-MBX-APIKEY': this.apiKey } : undefined }
    );
    if (!ok) {
      throw new ExchangeError(`${EXCHANGE}: ${data?.msg ?? `HTTP ${status}`}`, { code: String(data?.code ?? status) });
    }
    return data;
  }
}
