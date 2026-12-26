# <img src="./public/icon.png" width="48" align="center" /> OpenBackTest

[Open in browser](https://binarymasc.github.io/OpenBackTest/)

OpenBackTest is an open-source browser tool for technical analysis and manual backtesting. Use it to study live charts or replay historical candles to test a trading strategy.

![BTCUSDT hourly chart with market structure labels, volume profiles, three projected daily candles, and MACD](./public/btcusdt-analysis-demo.png)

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

Connect Binance market data, choose a pair, and open **Indicators** at the latest candle. Each specialized indicator lists its feed and instrument requirements.

- **Bitcoin Gamma Exposure & Max Pain** uses public Deribit BTC inverse options for the nearest expiry. On BTCUSDT it shows the three largest net gamma exposures per 1% move and the max-pain strike. Enable **Show gamma flip** in its properties to mark the nearest modeled net-gamma sign change within 20% of spot. The chart converts levels to USDT using Deribit BTC/USD and BTC/USDT index prices.
- **Stop Liquidity** draws an estimated liquidation heatmap behind the candles on live Binance USDT charts. It reads about 20 days of open interest from Binance, Bybit and Gate, treats increases as new positions, and places their liquidation prices using an assumed mix of 10x, 25x, 50x and 100x leverage. A band ends when price trades through it and fades when open interest falls. Exchanges do not publish these levels, so treat the amounts as estimates. Colors scale to the largest visible band. For matching Hyperliquid coins, bars on the right edge show stop orders reported for the largest tracked wallets. **Minimum notional (USD millions)** filters those bars and defaults to $10M per side in each price bucket. Set it to 0 to show them all. The heatmap and the bars can be turned off separately. Zoom in to read the current estimated amount of each band at the live edge, and zoom in fully to read every cell. **Always show amounts** keeps the current amounts visible at any zoom. Blockmetric allows 25 keyless requests a day per IP address, so the browser caches each coin's stops for an hour and waits until 00:00 UTC once that limit is reached. Stop data by Blockmetric. [Stop map documentation](https://blockmetric.io/docs/api/whales-stops).

- **Footprint** splits each candle into price rows showing volume from aggressive sellers and buyers, with diagonal imbalances, the highest-volume row, delta, and total volume. Zoom in to read the numbers. Rows size themselves to the zoom level unless **Ticks per row** is set.
- **Big Trades** draws a bubble for each large aggressive order. Auto shows the 30 largest on screen. A manual minimum is in USD for crypto and in contracts for futures.

Footprint and Big Trades read individual trades for the chart's instrument, separately from its candles. Binance symbols load recent history, up to 200,000 aggregate trades or 12 hours, then stream live. That covers about an hour on a busy BTCUSDT session and longer on quieter pairs. Rithmic symbols record from the moment the indicator is added and need a gateway build that supports `tradeSubscribe`. Recorded trades stay in memory until the page closes or no indicator has used them for 30 seconds.

To support another market, implement `OrderFlowSource` from [orderFlow.ts](src/services/orderFlow.ts) and add it to [orderFlowRegistry.ts](src/services/orderFlowRegistry.ts). To build another trade-based indicator, call `createOrderFlowIndicator` from [orderFlowIndicator.ts](src/lib/chart/indicators/orderFlowIndicator.ts) with its parameters and a draw function. It works with every registered source.

To add a specialized indicator, register a custom definition with a `compatibility` message and any applicable `sourceIds`, `symbols`, or `assetTypes`. For an API-backed level indicator, supply `compatibility.levelFeed` with a refresh interval and a cancellable loader returning prices and labels. The chart shares requests across visible instances and keeps live snapshots out of replay. See the [indicator definitions](src/lib/chart/indicators/liveLevels.ts).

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

OpenBackTest includes a Rithmic provider for the Phidias paper-trading profile
(Rithmic Paper Trading / Chicago Area). The Live Trade mode shows broker
account statistics and can route market orders, cancel orders, and flatten a
position through the local .NET RAPI+ gateway. See
[`gateway/README.md`](gateway/README.md) for setup and live-mode precautions.

Start the gateway, start OpenBackTest, then choose **Connect with Rithmic
credentials** in the data controls. Credentials are entered in the browser and
forwarded only to the local gateway; they are not part of the repository.

### Live trading on Binance and Bitget

Choose **Live**, then pick the broker in the **Live Account** panel. The broker is independent of the chart's data source, so you can analyze Binance BTCUSDT and trade BTCUSDC, or trade on Bitget.

- **Traded instrument** follows the chart until you pick another. The link button follows the chart again.
- Order types are market, limit, BBO (best bid or offer) and stop, with optional TP/SL, post-only and reduce-only.
- The panel shows capital per margin asset, open positions and working orders. You can close all or half of a position, edit its TP/SL and flatten the account. Orders on the charted symbol also appear on the chart, where you can drag them.

Binance connects to your real account only. To practice without risk, use **Simulation** mode. Bitget also offers **Demo**, which needs demo API keys from the exchange.

Create keys with futures permission only, never with withdrawals, and restrict them to your IP address. Keys stay in the browser and are sent only to the exchange. **Remember** stores them encrypted on this device.

| Broker | Direct from the browser | Through `npm run dev` or `npm run preview` |
| --- | --- | --- |
| Binance | Yes | Yes |
| Bitget live and demo | No | Yes |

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
- [ ] Chart: CTRL+C and CTRL+V to copy and paste overlays.
- [ ] Custom Indicators (Engine): Ability to load dynamic scripts with indicators or strategies in execution-time.
- [ ] Expert Advisors (Engine): Algorithmic trading and backtest engine integration.
- [x] Data and trading: Live trading Binance.
- [x] Data and trading: trading Bitget (classic accounts).
- [ ] Data and trading: data feed Bitget.
