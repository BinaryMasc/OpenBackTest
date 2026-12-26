export const EXCHANGE_PROXY_PATH = '/exchange-proxy';

/**
 * Hosts that reject signed browser requests at the CORS preflight. The Vite
 * dev and preview servers forward `/exchange-proxy/<name>` to them.
 */
export const EXCHANGE_PROXY_TARGETS = {
  bitget: 'https://api.bitget.com',
} as const;

export type ExchangeProxyTarget = keyof typeof EXCHANGE_PROXY_TARGETS;
