import { afterEach, expect, it, vi } from 'vitest';
import { useMarketDataStore } from '../../../src/store/useMarketDataStore';

const contract = (baseAsset: string, underlyingType = 'COIN') => ({
  symbol: `${baseAsset}USDT`, baseAsset, underlyingType, status: 'TRADING', contractType: 'PERPETUAL',
});

function stubBinance(assets: () => Response) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.includes('get-all-asset')) return assets();
    if (url.includes('exchangeInfo')) {
      return Response.json({ symbols: [contract('BTC'), contract('1000PEPE'), contract('NEW'), contract('AMD', 'EQUITY'), contract('XAU', 'COMMODITY')] });
    }
    return Response.json([[60_000, '1', '1', '1', '1', '1']]);
  }));
}

const names = () => useMarketDataStore.getState().symbols.map(item => item.displayName);

afterEach(() => {
  useMarketDataStore.getState().disconnectSource();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('names coins from Binance and other contracts from the local table', async () => {
  stubBinance(() => Response.json({ data: [
    { assetCode: 'BTC', assetName: 'Bitcoin' },
    { assetCode: 'PEPE', assetName: 'Pepe' },
    { assetCode: 'AMD', assetName: 'Armenian Dram' },
  ] }));
  await useMarketDataStore.getState().connectDefaultSource();
  await vi.waitFor(() => expect(names()).toEqual(['Bitcoin', 'Pepe', undefined, 'AMD', 'Gold']));
});

it('stays connected when the names cannot be loaded', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  stubBinance(() => new Response('', { status: 503 }));
  await useMarketDataStore.getState().connectDefaultSource();
  await vi.waitFor(() => expect(warn).toHaveBeenCalled());
  expect(useMarketDataStore.getState()).toMatchObject({ isConnected: true, symbol: 'BTCUSDT', error: null });
  expect(names()).toEqual([undefined, undefined, undefined, 'AMD', 'Gold']);
});
