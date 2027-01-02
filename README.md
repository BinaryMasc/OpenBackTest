# <img src="./public/icon.png" width="48" align="center" /> TradeWorkspace

[Open in browser](https://binarymasc.github.io/TradeWorkspace/)

TradeWorkspace (formerly **OpenBackTest**) is an open-source browser tool for technical analysis and manual backtesting. Use it to study live charts, make trades or replay historical candles to test a trading strategy.

![BTCUSDT hourly chart with market structure labels, an anchored volume profile, three projected daily candles, volume, and MACD](./public/btcusdt-analysis-demo.png)

For development commands, architecture, and testing conventions, see the [contributor guide](AGENTS.md).


**Binance Live Data Feed**
![Binance Data](/public/binance_data-feed.png)

![Liquidation heatmap](/public/liquidation_levels_gex.png)

![Footprint](/public/footprint_and_liquidation_levels.png)

**Playback**
![Playback](/public/playback.png)

**Trade Panel**
![Trade Panel](/public/simulation.png)

**Simulation Statistics**
![Simulation Statistics](/public/simulation_metrics.png)

### Features

- Import historical data and visualize it on a chart.
- Simulate market data realtime.
- Backtest with your trading strategy.
- Analyze price action with lines, Fibonacci retracements, and indicators such as FVG and Anchored VWAP.
- Live broker data (Rithmic, Binance)
- Live order execution on Binance Futures, Bitget Futures and Rithmic, on any instrument, whatever the chart shows.

### Specialized indicators

Connect Binance market data, choose a pair, and open **Indicators**. Each one lists the feed and instruments it needs.

| Indicator | What it shows | Good to know |
| --- | --- | --- |
| **Bitcoin Gamma Exposure & Max Pain** | The three largest net gamma levels, max pain and an optional gamma flip for the nearest Deribit expiry. | BTCUSDT only. Hidden in replay. |
| **Stop Liquidity** | A liquidation heatmap, plus stop orders of large Hyperliquid wallets. | Hidden in replay. The heatmap is an estimate from open interest and assumed leverage. Stop data by [Blockmetric](https://blockmetric.io/docs/api/whales-stops), limited to 25 requests a day per IP address. |
| **Footprint** | Aggressive buys and sells at each price, with imbalances, delta and volume. | Hidden in replay. Zoom in to read the numbers. |
| **Big Trades** | A bubble for each large aggressive order. | Hidden in replay. Shows the 30 largest on screen unless you set a minimum. |
| **Cumulative Volume Delta** | Aggressive buys minus sells, as candles. | BTC and ETH perpetuals. Starts at zero on the first loaded bar. |
| **Open Interest** | Open contracts in coins and in USD. | BTC and ETH perpetuals. Binance keeps 30 days of history. |

Footprint and Big Trades load up to 200,000 recent trades or 12 hours on Binance. On Rithmic they record from the moment you add them.

Indicators below the candles accept up to four MAs or EMAs in their properties.

To add an indicator or a data source, see the [contributor guide](AGENTS.md#playback-and-charts).

### Data import format

```
datetime,open,high,low,close,volume,symbol
YYYY-MM-DD HH:mm:ss,open,high,low,close,volume,symbol
```

### Execute locally
```sh
npm install
npm run build
npm run dev
```

### Rithmic market data and live account

TradeWorkspace includes a Rithmic provider for the Phidias paper-trading profile
(Rithmic Paper Trading / Chicago Area). The Live Trade mode shows broker
account statistics and can route market orders, cancel orders, and flatten a
position through the local .NET RAPI+ gateway. See
[`gateway/README.md`](gateway/README.md) for setup and live-mode precautions.

Start the gateway, start TradeWorkspace, then choose **Connect with Rithmic
credentials** in the data controls. Credentials are entered in the browser and
forwarded only to the local gateway; they are not part of the repository.

### Live trading on Binance and Bitget

Choose **Live**, then pick the broker in the **Live Account** panel. The broker is independent of the chart's data source, so you can analyze Binance BTCUSDT and trade BTCUSDC, or trade on Bitget.

- **Traded instrument** follows the chart until you pick another. The link button follows the chart again.
- Order types are market, limit, BBO (best bid or offer) and stop, with optional TP/SL, post-only and reduce-only.
- The panel shows capital per margin asset, open positions and working orders. You can close all or half of a position, edit its TP/SL and flatten the account. Orders on the charted symbol also appear on the chart, where you can drag them.

Both connect to your real account only. To practice without risk, use **Simulation** mode.

Create keys with futures permission only, never with withdrawals, and restrict them to your IP address. Keys stay in the browser and are sent only to the exchange. **Remember** stores them encrypted on this device.

| Broker | Direct from the browser | Through `npm run dev` or `npm run preview` |
| --- | --- | --- |
| Binance | Yes | Yes |
| Bitget | No | Yes |

Bitget rejects signed requests from web pages, so the local Vite server forwards them. To use another forwarder, set `VITE_EXCHANGE_PROXY_URL` to a server you control that maps `/exchange-proxy/<name>` as in [proxyTargets.ts](src/services/exchanges/proxyTargets.ts).

Binance keys need **Enable Futures**, or **Enable Portfolio Margin Trading** if the account uses Portfolio Margin. The app detects which one applies. With Portfolio Margin, the panel covers USD-M futures only, not margin or COIN-M positions.

Limits to know before trading:

- Binance has no TP/SL attached to an order. For limit entries the app sends them when the order fills, so keep the tab open until then.
- TP/SL trigger on the last traded price and close at market.
- Leverage and margin mode are those set on the exchange.
- Bitget works with classic futures accounts, not with the Unified Trading Account.

To add a broker, implement `ExecutionConnection` from [execution.ts](src/services/execution.ts) and register it in [executionRegistry.ts](src/services/executionRegistry.ts). To give it its own panel, register it in [livePanelRegistry.ts](src/components/live/livePanelRegistry.ts).

### Testing
The project uses `vitest` and `@testing-library/react` for unit testing. All tests are located in the `tests/` directory.

```sh
npm run test       # Run test suite
npm run coverage   # Run tests with coverage report
```

### To-Do
- [x] Chart: CTRL+C and CTRL+V to copy and paste overlays.
- [ ] Custom Indicators (Engine): Ability to load dynamic scripts with indicators or strategies in execution-time.
- [ ] Expert Advisors (Engine): Algorithmic trading and backtest engine integration.
- [x] Data and trading: Live trading Binance.
- [x] Data and trading: trading Bitget (classic accounts).
- [ ] Data and trading: data feed Bitget.
