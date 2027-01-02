import type { IndicatorTemplate } from 'klinecharts';

type RsiValue = Record<string, number>;

const figuresFor = (periods: unknown[]) => periods.map((_, index) => ({
  key: `rsi${index + 1}`, title: `RSI${index + 1}: `, type: 'line',
}));

/** Relative Strength Index with Wilder's smoothing. The first value needs `period` price changes. */
export function calcRsi(closes: number[], period: number): (number | undefined)[] {
  let gain = 0;
  let loss = 0;
  return closes.map((close, index) => {
    if (index === 0) return undefined;
    const change = close - closes[index - 1];
    const up = Math.max(change, 0);
    const down = Math.max(-change, 0);
    if (index <= period) {
      // The first averages are simple ones.
      gain += up / period;
      loss += down / period;
      if (index < period) return undefined;
    } else {
      gain = (gain * (period - 1) + up) / period;
      loss = (loss * (period - 1) + down) / period;
    }
    // A price that never moved is neutral.
    return gain + loss === 0 ? 50 : 100 * gain / (gain + loss);
  });
}

/** Replaces the KlineCharts RSI, which uses simple averages and shows 0 when every bar in the period rises. */
export const RSI_INDICATOR: IndicatorTemplate<RsiValue> = {
  name: 'RSI',
  shortName: 'RSI',
  calcParams: [14],
  precision: 2,
  figures: figuresFor([14]),
  regenerateFigures: figuresFor,
  calc: (bars, { calcParams }) => {
    const closes = bars.map(bar => bar.close);
    const lines = calcParams.map(period => calcRsi(closes, Math.max(1, Math.floor(Number(period)) || 14)));
    return bars.map((_, index) => {
      const row: RsiValue = {};
      lines.forEach((line, i) => {
        const value = line[index];
        if (value !== undefined) row[`rsi${i + 1}`] = value;
      });
      return row;
    });
  },
};
