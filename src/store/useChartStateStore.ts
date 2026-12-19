import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ChartConfig, Timeframe } from '../types';
import type { IndicatorInstance } from '../types/indicatorTypes';
import { getSymbolKey } from '../lib/symbols';

export interface ChartViewState {
  barSpace: number;
  lastVisibleIndex: number;
}

export type StoredTradeMode = 'simulation' | 'live';

export interface StoredTradeArrow {
  id: string;
  side: 'buy' | 'sell';
  price: number;
  time: number;
}

export const EMPTY_STORED_TRADE_ARROWS: StoredTradeArrow[] = [];

/** A drawing point. `timestamp` is in milliseconds and may lie after the last bar. */
export interface StoredDrawingPoint {
  timestamp: number;
  value: number;
}

/** A user drawing, saved without its event handlers. */
export interface StoredDrawing {
  id: string;
  name: string;
  points: StoredDrawingPoint[];
  styles?: unknown;
  extendData?: unknown;
}

export const EMPTY_STORED_DRAWINGS: StoredDrawing[] = [];

export interface SymbolChartState {
  charts: ChartConfig[];
  views: Record<string, ChartViewState>;
  trades: Record<StoredTradeMode, StoredTradeArrow[]>;
}

interface ChartStateStore {
  bySymbol: Record<string, SymbolChartState>;
  indicators: Record<string, IndicatorInstance[]>;
  /** Drawings by provider-symbol key (see getProviderSymbolKey), then chart id. */
  drawings: Record<string, Record<string, StoredDrawing[]>>;
  getStateForSymbol: (symbol: string) => SymbolChartState | undefined;
  getIndicators: (chartId: string, symbol?: string) => IndicatorInstance[];
  getView: (symbol: string, chartId: string, timeframe: Timeframe) => ChartViewState | undefined;
  getTrades: (symbol: string, mode: StoredTradeMode) => StoredTradeArrow[];
  getDrawings: (providerSymbolKey: string, chartId: string) => StoredDrawing[];
  saveCharts: (symbol: string, charts: ChartConfig[]) => void;
  saveIndicators: (chartId: string, indicators: IndicatorInstance[], symbol?: string) => void;
  saveView: (symbol: string, chartId: string, timeframe: Timeframe, view: ChartViewState) => void;
  saveTrades: (symbol: string, mode: StoredTradeMode, trades: StoredTradeArrow[]) => void;
  clearTrades: (symbol: string, mode: StoredTradeMode) => void;
  saveDrawings: (providerSymbolKey: string, chartId: string, drawings: StoredDrawing[]) => void;
}

const memoryStorage = new Map<string, string>();

const chartStateStorage = {
  getItem: (name: string) => {
    if (typeof localStorage !== 'undefined') return localStorage.getItem(name);
    return memoryStorage.get(name) ?? null;
  },
  setItem: (name: string, value: string) => {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(name, value);
      return;
    }
    memoryStorage.set(name, value);
  },
  removeItem: (name: string) => {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(name);
      return;
    }
    memoryStorage.delete(name);
  }
};

function createEmptySymbolState(): SymbolChartState {
  return { charts: [], views: {}, trades: { simulation: [], live: [] } };
}

function cloneDrawing(drawing: StoredDrawing): StoredDrawing {
  return {
    ...drawing,
    points: drawing.points.map(point => ({ ...point })),
    styles: drawing.styles === undefined ? undefined : structuredClone(drawing.styles),
    extendData: drawing.extendData === undefined ? undefined : structuredClone(drawing.extendData),
  };
}

function viewKey(chartId: string, timeframe: Timeframe): string {
  return `${chartId}:${timeframe}`;
}

function indicatorKey(chartId: string, symbol?: string): string {
  return symbol?.trim() ? `${getSymbolKey(symbol)}:${chartId}` : chartId;
}

export const useChartStateStore = create<ChartStateStore>()(
  persist(
    (set, get) => ({
      bySymbol: {},
      indicators: {},
      drawings: {},

      getStateForSymbol: (symbol: string) => get().bySymbol[getSymbolKey(symbol)],

      getIndicators: (chartId: string, symbol?: string) => {
        const scoped = get().indicators[indicatorKey(chartId, symbol)];
        // Read the old chart-only key so existing saved sessions migrate to a
        // symbol-scoped key the next time the indicator state is saved.
        return scoped ?? get().indicators[chartId] ?? [];
      },

      getView: (symbol: string, chartId: string, timeframe: Timeframe) =>
        get().bySymbol[getSymbolKey(symbol)]?.views?.[viewKey(chartId, timeframe)],

      getTrades: (symbol: string, mode: StoredTradeMode) =>
        get().bySymbol[getSymbolKey(symbol)]?.trades?.[mode] ?? EMPTY_STORED_TRADE_ARROWS,

      getDrawings: (providerSymbolKey: string, chartId: string) =>
        get().drawings[providerSymbolKey]?.[chartId] ?? EMPTY_STORED_DRAWINGS,

      saveCharts: (symbol: string, charts: ChartConfig[]) => {
        if (!symbol.trim()) return;
        const key = getSymbolKey(symbol);
        set(state => ({
          bySymbol: {
            ...state.bySymbol,
            [key]: {
              ...(state.bySymbol[key] ?? createEmptySymbolState()),
              charts: charts.map(chart => ({ ...chart }))
            }
          }
        }));
      },

      saveIndicators: (chartId: string, indicators: IndicatorInstance[], symbol?: string) => {
        const key = indicatorKey(chartId, symbol);
        set(state => ({
          indicators: {
            ...state.indicators,
            [key]: indicators.map(indicator => ({
              ...indicator,
              calcParams: [...indicator.calcParams]
            }))
          }
        }));
      },

      saveView: (symbol: string, chartId: string, timeframe: Timeframe, view: ChartViewState) => {
        if (!symbol.trim()) return;
        const key = getSymbolKey(symbol);
        set(state => {
          const current = state.bySymbol[key] ?? createEmptySymbolState();
          return {
            bySymbol: {
              ...state.bySymbol,
              [key]: {
                ...current,
                views: {
                  ...current.views,
                  [viewKey(chartId, timeframe)]: { ...view }
                }
              }
            }
          };
        });
      },

      saveTrades: (symbol: string, mode: StoredTradeMode, trades: StoredTradeArrow[]) => {
        if (!symbol.trim()) return;
        const key = getSymbolKey(symbol);
        set(state => {
          const current = state.bySymbol[key] ?? createEmptySymbolState();
          return {
            bySymbol: {
              ...state.bySymbol,
              [key]: {
                ...current,
                trades: {
                  ...(current.trades ?? { simulation: [], live: [] }),
                  [mode]: trades.map(trade => ({ ...trade }))
                }
              }
            }
          };
        });
      },

      saveDrawings: (providerSymbolKey: string, chartId: string, drawings: StoredDrawing[]) => {
        set(state => {
          const charts = { ...state.drawings[providerSymbolKey] };
          if (drawings.length > 0) charts[chartId] = drawings.map(cloneDrawing);
          else delete charts[chartId];
          const all = { ...state.drawings };
          if (Object.keys(charts).length > 0) all[providerSymbolKey] = charts;
          else delete all[providerSymbolKey];
          return { drawings: all };
        });
      },

      clearTrades: (symbol: string, mode: StoredTradeMode) => {
        if (!symbol.trim()) return;
        const key = getSymbolKey(symbol);
        set(state => {
          const current = state.bySymbol[key];
          if (!current) return state;
          return {
            bySymbol: {
              ...state.bySymbol,
              [key]: {
                ...current,
                trades: {
                  ...(current.trades ?? { simulation: [], live: [] }),
                  [mode]: []
                }
              }
            }
          };
        });
      }
    }),
    {
      name: 'chart-state-storage',
      storage: {
        getItem: (name: string) => {
          const value = chartStateStorage.getItem(name);
          return value ? JSON.parse(value) : null;
        },
        setItem: (name: string, value: unknown) => {
          chartStateStorage.setItem(name, JSON.stringify(value));
        },
        removeItem: (name: string) => chartStateStorage.removeItem(name)
      },
      // Stores saved before drawings were persisted keep the empty default.
      partialize: state => ({ bySymbol: state.bySymbol, indicators: state.indicators, drawings: state.drawings })
    }
  )
);

export { getSymbolKey };
