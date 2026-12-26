import type { BinanceClient } from './binanceClient';
import { mapBalances, mapPortfolioBalances, type BinanceAccount, type BinancePortfolioAccount, type BinancePortfolioBalance } from './binanceMapping';
import { toNumber, type ExchangeAccountSnapshot } from './exchangeExecution';
import { ExchangeError } from './http';

export interface BinanceAccountConfig { dualSidePosition: boolean; multiAssetsMargin: boolean }

type Capital = Omit<ExchangeAccountSnapshot, 'positions'>;

/**
 * What differs between Binance account types. Orders, positions and streams
 * share their format, so only the paths and the capital change.
 */
export interface BinanceAccountApi {
  readonly label: string;
  readonly paths: Readonly<Record<
    'order' | 'openOrders' | 'allOpenOrders' | 'algoOrder' | 'openAlgoOrders' | 'allOpenAlgoOrders'
    | 'positions' | 'accountConfig' | 'listenKey', string>>;
  fetchCapital: (client: BinanceClient, config: BinanceAccountConfig) => Promise<Capital>;
}

export const FUTURES_ACCOUNT: BinanceAccountApi = {
  label: 'Binance Futures',
  paths: {
    order: '/fapi/v1/order',
    openOrders: '/fapi/v1/openOrders',
    allOpenOrders: '/fapi/v1/allOpenOrders',
    algoOrder: '/fapi/v1/algoOrder',
    openAlgoOrders: '/fapi/v1/openAlgoOrders',
    allOpenAlgoOrders: '/fapi/v1/algoOpenOrders',
    positions: '/fapi/v3/positionRisk',
    accountConfig: '/fapi/v1/accountConfig',
    listenKey: '/fapi/v1/listenKey',
  },
  fetchCapital: async (client, { multiAssetsMargin }) => {
    const account = await client.signed<BinanceAccount>('GET', '/fapi/v3/account');
    return { balances: mapBalances(account, multiAssetsMargin), marginUsed: Number(account.totalInitialMargin) };
  },
};

export const PORTFOLIO_MARGIN_ACCOUNT: BinanceAccountApi = {
  label: 'Binance Portfolio Margin',
  paths: {
    order: '/papi/v1/um/order',
    openOrders: '/papi/v1/um/openOrders',
    allOpenOrders: '/papi/v1/um/allOpenOrders',
    algoOrder: '/papi/v1/um/algo/order',
    openAlgoOrders: '/papi/v1/um/algo/openAlgoOrders',
    allOpenAlgoOrders: '/papi/v1/um/algo/allOpenOrders',
    positions: '/papi/v1/um/positionRisk',
    accountConfig: '/papi/v1/um/accountConfig',
    listenKey: '/papi/v1/listenKey',
  },
  fetchCapital: async client => {
    const [account, balances] = await Promise.all([
      client.signed<BinancePortfolioAccount>('GET', '/papi/v1/account'),
      client.signed<BinancePortfolioBalance[]>('GET', '/papi/v1/balance'),
    ]);
    return {
      balances: mapPortfolioBalances(balances),
      marginUsed: toNumber(account.accountInitialMargin),
      sharedCollateral: { equity: toNumber(account.actualEquity), available: toNumber(account.totalAvailableBalance) },
    };
  },
};

/** Error code for a key that lacks permission, which Binance also returns for the wrong account type. */
export const KEY_REJECTED = '-2015';

/** Portfolio Margin keys are rejected by the futures API and need their own. */
export async function detectAccountApi(client: BinanceClient, canUsePortfolioMargin: boolean): Promise<BinanceAccountApi> {
  const isAccepted = async ({ paths }: BinanceAccountApi) => {
    try {
      await client.signed('GET', paths.accountConfig);
      return true;
    } catch (error) {
      if (error instanceof ExchangeError && error.code === KEY_REJECTED) return false;
      throw error;
    }
  };
  if (await isAccepted(FUTURES_ACCOUNT)) return FUTURES_ACCOUNT;
  if (canUsePortfolioMargin && await isAccepted(PORTFOLIO_MARGIN_ACCOUNT)) return PORTFOLIO_MARGIN_ACCOUNT;
  throw new ExchangeError(
    'Binance rejected this API key. Check that its permissions include "Enable Futures", or "Enable Portfolio Margin Trading" '
    + 'for a Portfolio Margin account, that the selected environment matches the key (demo and live keys differ), '
    + 'and that any IP restriction includes yours.',
    { code: KEY_REJECTED }
  );
}
