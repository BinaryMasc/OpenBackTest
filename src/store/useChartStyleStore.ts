import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  DEFAULT_DAY_SEPARATOR_SETTINGS,
  type DaySeparatorSettings,
} from '../lib/chart/indicators/daySeparators';

import { DEFAULT_CANDLE_COLORS } from '../lib/chart/candleColors';
import type { DrawingAppearance } from '../lib/chart/drawingAppearance';
import { DEFAULT_TRADE_SOUND_SETTINGS, type TradeSoundSettings } from '../lib/trading/tradeSoundSettings';

type CandleColors = typeof DEFAULT_CANDLE_COLORS;

interface ChartStyleState extends CandleColors {
  daySeparator: DaySeparatorSettings;
  tradeSounds: TradeSoundSettings;
  /** Last appearance chosen for each drawing tool, used for its next drawings. */
  drawingAppearances: Record<string, DrawingAppearance>;
  isEditorOpen: boolean;

  setColors: (colors: Partial<CandleColors>) => void;
  setDaySeparator: (settings: Partial<DaySeparatorSettings>) => void;
  setTradeSounds: (settings: Partial<TradeSoundSettings>) => void;
  setDrawingAppearance: (toolName: string, appearance: DrawingAppearance) => void;
  setEditorOpen: (open: boolean) => void;
  reset: () => void;
}

export const useChartStyleStore = create<ChartStyleState>()(
  persist(
    (set) => ({
      ...DEFAULT_CANDLE_COLORS,
      daySeparator: DEFAULT_DAY_SEPARATOR_SETTINGS,
      tradeSounds: DEFAULT_TRADE_SOUND_SETTINGS,
      drawingAppearances: {},
      isEditorOpen: false,

      setColors: (colors) => set(colors),
      setDaySeparator: (settings) => set(state => ({ daySeparator: { ...state.daySeparator, ...settings } })),
      setTradeSounds: (settings) => set(state => ({ tradeSounds: { ...state.tradeSounds, ...settings } })),
      setDrawingAppearance: (toolName, appearance) => set(state => ({
        drawingAppearances: { ...state.drawingAppearances, [toolName]: appearance },
      })),
      setEditorOpen: (open) => set({ isEditorOpen: open }),
      reset: () => set({
        ...DEFAULT_CANDLE_COLORS,
        daySeparator: DEFAULT_DAY_SEPARATOR_SETTINGS,
        tradeSounds: DEFAULT_TRADE_SOUND_SETTINGS,
      }),
    }),
    {
      name: 'chart-style-storage',
      partialize: (state) => ({
        upColor: state.upColor,
        downColor: state.downColor,
        upBorderColor: state.upBorderColor,
        downBorderColor: state.downBorderColor,
        upWickColor: state.upWickColor,
        downWickColor: state.downWickColor,
        backgroundColor: state.backgroundColor,
        daySeparator: state.daySeparator,
        tradeSounds: state.tradeSounds,
        drawingAppearances: state.drawingAppearances,
      }),
      // Settings saved before a field existed keep that field's default.
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<ChartStyleState>;
        return {
          ...current,
          ...saved,
          daySeparator: { ...DEFAULT_DAY_SEPARATOR_SETTINGS, ...saved.daySeparator },
          tradeSounds: { ...DEFAULT_TRADE_SOUND_SETTINGS, ...saved.tradeSounds },
        };
      },
    }
  )
);
