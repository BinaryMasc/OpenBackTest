import { EXCHANGE_PROXY_PATH, type ExchangeProxyTarget } from './proxyTargets';

const REQUEST_TIMEOUT_MS = 10_000;
const DEFAULT_BACKOFF_MS = 30_000;

export class ExchangeError extends Error {
  readonly code?: string;
  /** Set when the exchange asked for a pause between requests. */
  readonly retryAfterMs?: number;

  constructor(message: string, options: { code?: string; retryAfterMs?: number } = {}) {
    super(message);
    this.name = 'ExchangeError';
    this.code = options.code;
    this.retryAfterMs = options.retryAfterMs;
  }
}

/** Base URL that reaches an exchange through the local proxy. */
export function getProxyUrl(target: ExchangeProxyTarget): string {
  const origin = (import.meta.env.VITE_EXCHANGE_PROXY_URL as string | undefined)?.replace(/\/$/, '')
    ?? globalThis.location?.origin ?? '';
  return `${origin}${EXCHANGE_PROXY_PATH}/${target}`;
}

/**
 * Parses exchange JSON and keeps long integers as text. Order ids use up to 19
 * digits, and JSON.parse would round them to a different order.
 */
export function parseExchangeJson<T>(text: string): T {
  return JSON.parse(text.replace(/([:[,]\s*)(-?\d{16,})(?=\s*[,}\]])/g, '$1"$2"')) as T;
}

/** Sends one request and returns its JSON body, whatever the HTTP status. */
export async function requestExchange<T>(
  exchange: string,
  url: string,
  init: { method: string; headers?: Record<string, string>; body?: string }
): Promise<{ ok: boolean; status: number; data: T }> {
  let response: Response;
  let text: string;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    text = await response.text();
  } catch {
    throw new ExchangeError(init.method === 'GET'
      ? `Could not reach ${exchange}.`
      : `${exchange} did not answer. The request may still have been executed, so check positions and orders before retrying.`);
  }

  if (response.status === 429 || response.status === 418) {
    const seconds = Number(response.headers.get('Retry-After'));
    throw new ExchangeError(`${exchange} is limiting requests. Wait before trying again.`, {
      code: String(response.status),
      retryAfterMs: seconds > 0 ? seconds * 1000 : DEFAULT_BACKOFF_MS,
    });
  }

  try {
    return { ok: response.ok, status: response.status, data: parseExchangeJson<T>(text) };
  } catch {
    throw new ExchangeError(url.includes(EXCHANGE_PROXY_PATH)
      ? `${exchange} needs the local proxy, which did not answer. Run TradeWorkspace with "npm run dev" or "npm run preview".`
      : `${exchange} returned an unexpected response (HTTP ${response.status}).`);
  }
}
