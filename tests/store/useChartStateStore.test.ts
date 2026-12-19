import { beforeEach, describe, expect, it } from 'vitest';
import { useChartStateStore } from '../../src/store/useChartStateStore';
import { useBacktestStore } from '../../src/store/useBacktestStore';
import { getProviderSymbolKey } from '../../src/lib/symbols';

describe('useChartStateStore', () => {
  beforeEach(() => {
    useChartStateStore.setState({ bySymbol: {}, indicators: {}, drawings: {} });
    useBacktestStore.setState({
      symbol: '',
      charts: [{ id: 'chart-1', timeframe: '1m' }]
    });
  });

  it('keeps layout, viewport, and indicator state per symbol and chart', () => {
    const indicator = {
      id: 'ema-1',
      name: 'EMA',
      calcParams: [20],
      color: '#ffffff',
      opacity: 1,
      visible: true,
      paneId: 'candle_pane'
    };

    useChartStateStore.getState().saveCharts('ESU6.CME', [
      { id: 'chart-1', timeframe: '5m' },
      { id: 'chart-2', timeframe: '1h' }
    ]);
    useChartStateStore.getState().saveIndicators('chart-1', [indicator], 'ESU6.CME');
    useChartStateStore.getState().saveView('ESU6.CME', 'chart-1', '5m', {
      barSpace: 8,
      lastVisibleIndex: 42
    });

    expect(useChartStateStore.getState().getStateForSymbol('ESU6.CME')).toMatchObject({
      charts: [
        { id: 'chart-1', timeframe: '5m' },
        { id: 'chart-2', timeframe: '1h' }
      ]
    });
    expect(useChartStateStore.getState().getIndicators('chart-1', 'ESU6.CME')).toEqual([indicator]);
    expect(useChartStateStore.getState().getIndicators('chart-1', 'NQU6.CME')).toEqual([]);
    expect(useChartStateStore.getState().getView('ESU6.CME', 'chart-1', '5m')).toEqual({
      barSpace: 8,
      lastVisibleIndex: 42
    });
    expect(useChartStateStore.getState().getStateForSymbol('NQ')).toBeUndefined();
  });

  it('keeps indicators on multiple chart screens independent', () => {
    const firstScreen = {
      id: 'ema-1', name: 'EMA', calcParams: [20], color: '#ffffff', opacity: 1,
      visible: true, paneId: 'candle_pane'
    };
    const secondScreen = {
      id: 'rsi-1', name: 'RSI', calcParams: [14], color: '#00ff00', opacity: 1,
      visible: true, paneId: 'pane_RSI'
    };

    useChartStateStore.getState().saveIndicators('chart-1', [firstScreen], 'ESU6.CME');
    useChartStateStore.getState().saveIndicators('chart-2', [secondScreen], 'ESU6.CME');

    expect(useChartStateStore.getState().getIndicators('chart-1', 'ESU6.CME')).toEqual([firstScreen]);
    expect(useChartStateStore.getState().getIndicators('chart-2', 'ESU6.CME')).toEqual([secondScreen]);
  });

  it('restores a saved layout when data for that symbol is loaded', () => {
    useChartStateStore.getState().saveCharts('BTCUSDT', [
      { id: 'chart-1', timeframe: '15m' },
      { id: 'chart-2', timeframe: '1h' }
    ]);

    useBacktestStore.getState().loadData([], 'BTCUSDT');

    expect(useBacktestStore.getState().charts).toEqual([
      { id: 'chart-1', timeframe: '15m' },
      { id: 'chart-2', timeframe: '1h' }
    ]);
  });

  it('keeps persisted simulation and live arrows in separate namespaces', () => {
    useChartStateStore.getState().saveTrades('BTCUSDT', 'simulation', [{
      id: 'sim-1', side: 'buy', price: 100, time: 1000
    }]);
    useChartStateStore.getState().saveTrades('BTCUSDT', 'live', [{
      id: 'live-1', side: 'sell', price: 110, time: 1060
    }]);

    expect(useChartStateStore.getState().getTrades('BTCUSDT', 'simulation')).toEqual([
      { id: 'sim-1', side: 'buy', price: 100, time: 1000 }
    ]);
    expect(useChartStateStore.getState().getTrades('BTCUSDT', 'live')).toEqual([
      { id: 'live-1', side: 'sell', price: 110, time: 1060 }
    ]);
  });

  it('keeps drawings per provider, symbol and chart, and drops empty entries', () => {
    const line = {
      id: 'line-1',
      name: 'segment',
      points: [{ timestamp: 60_000, value: 10 }, { timestamp: 120_000, value: 11 }],
      styles: { line: { color: 'red' } },
    };
    const store = useChartStateStore.getState();
    store.saveDrawings(getProviderSymbolKey('binance', 'btcusdt'), 'chart-1', [line]);
    store.saveDrawings(getProviderSymbolKey('binance', 'BTCUSDT'), 'chart-2', [{ ...line, id: 'line-2' }]);

    line.points[0].value = 99;
    line.styles.line.color = 'blue';
    expect(useChartStateStore.getState().getDrawings('BINANCE.BTCUSDT', 'chart-1')).toEqual([{
      ...line,
      points: [{ timestamp: 60_000, value: 10 }, { timestamp: 120_000, value: 11 }],
      styles: { line: { color: 'red' } },
    }]);
    expect(useChartStateStore.getState().getDrawings('CSV.BTCUSDT', 'chart-1')).toEqual([]);
    expect(useChartStateStore.getState().getDrawings('RITHMIC.BTCUSDT', 'chart-1')).toEqual([]);

    store.saveDrawings('BINANCE.BTCUSDT', 'chart-1', []);
    expect(useChartStateStore.getState().drawings).toEqual({
      'BINANCE.BTCUSDT': { 'chart-2': [expect.objectContaining({ id: 'line-2' })] },
    });
    store.saveDrawings('BINANCE.BTCUSDT', 'chart-2', []);
    expect(useChartStateStore.getState().drawings).toEqual({});
  });

  it('names provider-symbol keys like BINANCE.BTCUSDT and uses CSV without a provider', () => {
    expect(getProviderSymbolKey('binance', ' btcusdt ')).toBe('BINANCE.BTCUSDT');
    expect(getProviderSymbolKey('rithmic', 'ESU6.CME')).toBe('RITHMIC.ESU6.CME');
    expect(getProviderSymbolKey(null, 'btcusdt')).toBe('CSV.BTCUSDT');
  });
});
