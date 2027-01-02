const ASSETS_URL = 'https://www.binance.com/bapi/asset/v2/public/asset/asset/get-all-asset';

/** The part of a Binance futures contract that decides its name. */
export interface NamedContract {
  symbol: string;
  baseAsset?: string;
  /** `COIN` for crypto. Stocks, commodities and currencies have other types. */
  underlyingType?: string;
}

/**
 * Binance publishes names for coins only. Its list must not be used for other
 * contracts, because tickers repeat: there AMD is the Armenian dram.
 */
const TRADFI_NAMES: Record<string, string> = {
  XAU: 'Gold', XAG: 'Silver', XPT: 'Platinum', XPD: 'Palladium', COPPER: 'Copper',
  CL: 'WTI Crude Oil', BZ: 'Brent Crude Oil', NATGAS: 'Natural Gas',
  EURUSD: 'Euro / US Dollar', GBPUSD: 'British Pound / US Dollar',
  USDJPY: 'US Dollar / Japanese Yen', USDBRL: 'US Dollar / Brazilian Real',
  BTCDOM: 'Bitcoin Dominance Index',
  SPY: 'S&P 500 ETF', IVV: 'S&P 500 ETF', QQQ: 'Nasdaq-100 ETF', IWM: 'Russell 2000 ETF', IBIT: 'iShares Bitcoin ETF',
  AAPL: 'Apple', ABBV: 'AbbVie', ADBE: 'Adobe', AMAT: 'Applied Materials', AMC: 'AMC Entertainment', AMD: 'AMD',
  AMGN: 'Amgen', AMZN: 'Amazon', ANET: 'Arista Networks', APP: 'AppLovin', ARM: 'Arm Holdings', ASML: 'ASML',
  AVGO: 'Broadcom', BABA: 'Alibaba', BAC: 'Bank of America', BRKB: 'Berkshire Hathaway', BX: 'Blackstone',
  CAT: 'Caterpillar', COIN: 'Coinbase', COST: 'Costco', CRCL: 'Circle', CRM: 'Salesforce', CRWD: 'CrowdStrike',
  CRWV: 'CoreWeave', CSCO: 'Cisco', CVNA: 'Carvana', DDOG: 'Datadog', DELL: 'Dell', DIS: 'Disney', DKNG: 'DraftKings',
  EBAY: 'eBay', GLW: 'Corning', GME: 'GameStop', GOOGL: 'Alphabet (Google)', GS: 'Goldman Sachs', HD: 'Home Depot',
  HOOD: 'Robinhood', IBM: 'IBM', INTC: 'Intel', JNJ: 'Johnson & Johnson', JPM: 'JPMorgan Chase', KO: 'Coca-Cola',
  LLY: 'Eli Lilly', MCD: "McDonald's", MELI: 'MercadoLibre', META: 'Meta', MRK: 'Merck', MRNA: 'Moderna',
  MRVL: 'Marvell', MSFT: 'Microsoft', MSTR: 'Strategy', MU: 'Micron', NET: 'Cloudflare', NFLX: 'Netflix', NIO: 'NIO',
  NKE: 'Nike', NOK: 'Nokia', NOW: 'ServiceNow', NVDA: 'NVIDIA', NVO: 'Novo Nordisk', ORCL: 'Oracle',
  OXY: 'Occidental Petroleum', PANW: 'Palo Alto Networks', PDD: 'PDD Holdings', PFE: 'Pfizer', PLTR: 'Palantir',
  PYPL: 'PayPal', QCOM: 'Qualcomm', RBLX: 'Roblox', RDDT: 'Reddit', RIVN: 'Rivian', RKLB: 'Rocket Lab',
  SHOP: 'Shopify', SMCI: 'Super Micro Computer', SNOW: 'Snowflake', SOFI: 'SoFi', SONY: 'Sony', TSLA: 'Tesla',
  TSM: 'TSMC', TTWO: 'Take-Two Interactive', TXN: 'Texas Instruments', UBER: 'Uber', UNH: 'UnitedHealth', V: 'Visa',
  WMT: 'Walmart', XOM: 'ExxonMobil', ZM: 'Zoom',
  HK0700: 'Tencent', HK1810: 'Xiaomi', HK0992: 'Lenovo', TENCENT: 'Tencent', XIAOMI: 'Xiaomi', MEITUAN: 'Meituan',
  KUAISHOU: 'Kuaishou', SAMSUNG: 'Samsung Electronics', SKHYNIX: 'SK Hynix', HYUNDAI: 'Hyundai Motor',
  LGELECTRONICS: 'LG Electronics', NAVER: 'Naver', TSMC: 'TSMC', FOXCONN: 'Foxconn', MEDIATEK: 'MediaTek', OPENAI: 'OpenAI',
};

/** Contracts on cheap coins trade bundles, such as 1000PEPE. */
const BUNDLE_PREFIX = /^(?:1000000|1000|1M)(?=.)/;

export function getContractName(contract: NamedContract, coinNames?: ReadonlyMap<string, string>): string | undefined {
  const asset = contract.baseAsset;
  if (!asset) return undefined;
  if (contract.underlyingType !== 'COIN') return Object.hasOwn(TRADFI_NAMES, asset) ? TRADFI_NAMES[asset] : undefined;
  return coinNames?.get(asset.replace(BUNDLE_PREFIX, '')) ?? coinNames?.get(asset);
}

/** Loads the full names of the coins listed on Binance, by asset code. */
export async function fetchCoinNames(): Promise<Map<string, string>> {
  const response = await fetch(ASSETS_URL);
  if (!response.ok) throw new Error(`Binance could not load asset names (HTTP ${response.status})`);
  const { data } = await response.json() as { data?: Array<{ assetCode: string; assetName?: string }> };
  if (!Array.isArray(data)) throw new Error('Binance returned invalid asset names');
  return new Map(data.flatMap(({ assetCode, assetName }) => {
    const name = assetName?.trim();
    return name ? [[assetCode, name] as const] : [];
  }));
}
