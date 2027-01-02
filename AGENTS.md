# TradeWorkspace contributor guide

These instructions apply throughout the repository. TradeWorkspace is a React, TypeScript, and Vite app for manual backtesting. CSV playback and simulated trading run in the browser. Binance supplies market data directly. Live orders go to Binance or Bitget futures from the browser, or to Rithmic, whose market data and execution use a local .NET 8 WebSocket gateway.

## Run and verify changes

Run these commands from the repository root. On a fresh checkout, use `npm ci` to install the versions in `package-lock.json`.

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the Vite app and open the printed URL under `/TradeWorkspace/`. |
| `npm test -- --run tests/utils/series.test.ts` | Run one test file once. Substitute the file covering your change. |
| `npm test -- --run` | Run the full Vitest suite once. Use `npm test` for local watch mode. |
| `npm run coverage` | Run the suite with V8 coverage and generate an HTML report in `coverage/`. |
| `npm run lint` | Check the project with ESLint. |
| `npm run build` | Type-check the frontend and generate the production bundle in `dist/`. |
| `dotnet build gateway/RithmicGateway.csproj` | Compile gateway changes using the .NET 8 SDK. |

Put unit and integration tests under the root `tests/` directory, mirroring the relevant area of `src/`. Add corresponding tests for new UI components and stores, then run coverage. Vitest uses jsdom and React Testing Library. Shared setup in `tests/setup.ts` handles DOM cleanup and supplies a ResizeObserver stub. Use `renderHook` for hook behavior and mock chart, browser, or provider calls at their boundaries with `vi.mock` or `vi.spyOn`.

## Playback and charts

- `src/App.tsx` mounts the playback timer once for all charts. `src/store/useBacktestStore.ts` owns the raw candles, playback cursor, speed, and chart configurations. Start in `src/components/controls/` for data-source and session controls, and in `src/components/PlaybackBar.tsx` for seeking and stepping.
- `Candle.time` is Unix time in seconds. KlineCharts timestamps are milliseconds. Keep that conversion in the chart data path. For replay, `src/utils/series.ts` caches aggregation by input array and timeframe. Treat cached bars as immutable and build the forming bar only through `currentIndex`. A partially played hour must never reveal a later minute's high, low, close, or volume.
- Connected Binance charts use native history for timeframes above one minute. The minute feed still supplies the backtest store's current price. Check both paths when changing chart history or timeframe selection. The relevant tests are `tests/utils/series.test.ts` and `tests/components/BinanceHistory.test.tsx`.
- `src/components/ChartGrid.tsx` lays out the charts. `src/components/TradingChart/index.tsx` selects each series, and `src/hooks/useChart.ts` manages the KlineCharts instance, incremental updates, and reloads. Keep chart lifecycle and overlay synchronization in the hooks.
- To add a custom indicator, implement it in `src/lib/chart/indicators/`, register it and its defaults in `src/lib/chart/customIndicators.ts`, and update the chart's indicator menu and properties editor as needed. Anchored VWAP (one click, open-ended) and anchored Volume Profile (two clicks) use a range overlay. `src/hooks/useAnchoredRanges.ts` handles dragging and selection, and an end of `OPEN_RANGE_END` follows the latest bar. Keep each range associated with its indicator instance when editing or restoring a chart.
- Declare what an indicator needs in its definition's `compatibility`. Use `levelFeed` for current price levels, which appear only at the live edge. Use `seriesFeed` for timestamped values, which also work during replay, and never draw a value dated after the playback cursor. Both feeds poll through `createSharedPoll` in `src/services/sharedPoll.ts`, so charts share requests. `liveLevels.ts` and `derivatives.ts` are the examples.
- Trade-based indicators use `createOrderFlowIndicator` from `src/lib/chart/indicators/orderFlowIndicator.ts`. To support another market, implement `OrderFlowSource` from `src/services/orderFlow.ts` and register it in `orderFlowRegistry.ts`.
- To add an indicator with its own pane, list it in `OSCILLATOR_INDICATORS` in `src/lib/chart/utils.ts` with the value its MAs and EMAs average. `paneOverlay.ts` then draws the pane's name, latest values, and averages. Use `describeValues` to customize the values.
- `src/lib/chart/indicators/rsi.ts` replaces the KlineCharts RSI with Wilder's. Keep the `RSI` name and the `rsi1` key, which saved charts and averages depend on.
- `Candle.takerBuyVolume` is optional. Keep it when aggregating or copying candles, because CVD is calculated from it.
- Overlay renderers live in `src/lib/chart/overlays/`: shapes, measurements, anchored ranges, and trade levels. To add a drawing tool, register its renderer in `overlays/index.ts`, describe it in `src/lib/chart/drawingTools.ts` (label, toolbar group, and the style sections or palette colors it supports), and give it an icon in `DrawingToolGroupButton.tsx`. The toolbar and the properties editor adapt to that definition. Tool names are saved with drawings, so do not rename them.
- `src/lib/chart/drawingAppearance.ts` converts between the user's `DrawingStyle` and KlineCharts styles, and must keep reading drawings saved by older versions. Renderers inherit colors, widths, and fonts from the overlay's `styles` instead of hardcoding them. The last appearance of each tool is kept in `useChartStyleStore`.
- `src/store/useChartStateStore.ts` persists layouts, views, indicators, and trade arrows. Do not save a view while the chart has no bars, or it reopens at the start of history. Preserve the legacy chart-only indicator lookup when changing symbol-scoped keys. `src/store/useChartStyleStore.ts` owns appearance settings, including day separators.
- `src/services/tradeSounds.ts` plays the sound for a fill or a placed order, using the `tradeSounds` settings in `useChartStyleStore`. The trade and execution stores call it after the action succeeds. Sounds are synthesized in `src/lib/sound.ts`.

## Simulated trades and saved sessions

- Change fill netting, position reversals, P&L, and exit-trigger math in `src/lib/trading/engine.ts`. Keep the engine independent of React and Zustand. `src/store/useTradeStore.ts` handles order validation and applies fills. Run the engine and store tests when changing this behavior. Update the snapshot for `tests/store/useTradeStore.golden.test.ts` only for an intentional change to the recorded trades or account results.
- `src/services/session.ts` defines the exported JSON fields. A session contains playback settings and the simulated account. Load the matching candle data before importing it. Preserve compatibility with existing session files when changing store fields.
- For third-party trade imports, use the session's `backtest` and `trade` objects and supply timestamps in seconds. `src/components/StatsModal.tsx` uses `finishedPositions` for win/loss metrics and `tradeHistory` for fees and the trade log. With trade history present, net profit is the final recorded balance minus `initialBalance`. With an empty history, it sums finished-position P&L.

## Market data and broker execution

- Implement provider adapters against `src/services/marketData.ts` and register them in `src/services/marketDataRegistry.ts`. Normalize symbols and candles at the adapter boundary. `src/store/useMarketDataStore.ts` owns connections, history requests, and subscriptions. On provider, symbol, or timeframe changes, close obsolete subscriptions and discard late responses so an old feed cannot overwrite the active chart. After a connection gap, request the missing candles before delivering new ones, as in `binance.ts`. Otherwise the store fills short gaps with flat candles.
- `src/services/execution.ts` defines the execution contract and `src/services/executionRegistry.ts` registers its providers. A `market-data` provider (Rithmic) trades through the chart's connection. A `standalone` provider (Binance, Bitget) signs in separately and must keep working when the chart changes source or symbol. Declare what a provider supports in `capabilities` and its optional methods, and let the panel adapt. Route broker account snapshots, orders, fills, and cancellations through `src/store/useExecutionStore.ts`. Keep the simulated account independent. Preserve the distinction between flattening one symbol and flattening an account, which cancels all working orders and exits every open position in that account.
- New orders use the traded instrument from `src/components/live/useTradeInstrument.ts`, which follows the chart until the user picks another. Never send an order to the charted symbol directly from the panel.
- `src/components/ActualAccountPanel.tsx` is only the frame of the live panel. To customize a provider, register a `Connection` or `Body` in `src/components/live/livePanelRegistry.ts` and reuse the parts in that folder. Put order validation in `src/lib/trading/orderTicket.ts`.
- Exchange adapters extend `src/services/exchanges/exchangeExecution.ts`. REST snapshots are the only source of account state, and stream events only request an earlier one. Parse responses with `parseExchangeJson`, because order ids exceed the safe integer range. Hosts that reject the CORS preflight go through the Vite proxy in `proxyTargets.ts`. Test adapters with the scripted exchange in `tests/services/exchanges/exchangeHarness.ts`.
- Binance account types differ only in `binanceAccountApi.ts` (paths and capital). `detectAccountApi` picks regular futures or Portfolio Margin from the key. Do not hardcode `/fapi` paths for private requests elsewhere.
- Binance does not attach TP/SL to orders, so `binanceExecution.ts` sends them when the entry fills and cancels the leftover leg when the position closes. Keep a position's stop in place while replacing it, and report any stop that could not be placed.
- For Rithmic protocol changes, check both `src/services/rithmic.ts` and `gateway/Program.cs`. Exercise the browser adapter and order flows with the mocked providers in `tests/services/` and `tests/store/useExecutionStore.test.ts`. Keep broker credentials out of source, fixtures, and session exports. The browser's remember-credentials option uses `src/services/credentialStorage.ts`, wrapped for Rithmic by `rithmicCredentialStorage.ts`.
- To run Rithmic locally, start `dotnet run --project gateway/RithmicGateway.csproj` alongside Vite. The browser defaults to `ws://127.0.0.1:8765`. For the paper profile, bundled runtime, and configuration overrides, see the [gateway setup guide](gateway/README.md).
