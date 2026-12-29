import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  DEFAULT_DAY_SEPARATOR_SETTINGS,
  type DaySeparatorSettings,
} from '../lib/chart/indicators/daySeparators';

import { DEFAULT_CANDLE_COLORS } from '../lib/chart/candleColors';
import type { DrawingAppearance } from '../lib/chart/drawingAppearance';

type CandleColors = typeof DEFAULT_CANDLE_COLORS;

interface ChartStyleState extends CandleColors {
  daySeparator: DaySeparatorSettings;
  /** Last appearance chosen for each drawing tool, used for its next drawings. */
  drawingAppearances: Record<string, DrawingAppearance>;
  isEditorOpen: boolean;

  setColors: (colors: Partial<CandleColors>) => void;
  setDaySeparator: (settings: Partial<DaySeparatorSettings>) => void;
  setDrawingAppearance: (toolName: string, appearance: DrawingAppearance) => void;
  setEditorOpen: (open: boolean) => void;
  reset: () => void;
}

export const useChartStyleStore = create<ChartStyleState>()(
  persist(
    (set) => ({
      ...DEFAULT_CANDLE_COLORS,
      daySeparator: DEFAULT_DAY_SEPARATOR_SETTINGS,
      drawingAppearances: {},
      isEditorOpen: false,

      setColors: (colors) => set(colors),
      setDaySeparator: (settings) => set(state => ({ daySeparator: { ...state.daySeparator, ...settings } })),
      setDrawingAppearance: (toolName, appearance) => set(state => ({
        drawingAppearances: { ...state.drawingAppearances, [toolName]: appearance },
      })),
      setEditorOpen: (open) => set({ isEditorOpen: open }),
      reset: () => set({ ...DEFAULT_CANDLE_COLORS, daySeparator: DEFAULT_DAY_SEPARATOR_SETTINGS }),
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
        drawingAppearances: state.drawingAppearances,
      }),
      // Settings saved before a field existed keep that field's default.
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<ChartStyleState>;
        return {
          ...current,
          ...saved,
          daySeparator: { ...DEFAULT_DAY_SEPARATOR_SETTINGS, ...saved.daySeparator },
        };
      },
    }
  )
);
