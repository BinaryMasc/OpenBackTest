export function hexToRgba(hex: string, alpha: number): string {
  let r = 0;
  let g = 0;
  let b = 0;
  if (hex.length === 4) {
    r = parseInt(hex[1] + hex[1], 16);
    g = parseInt(hex[2] + hex[2], 16);
    b = parseInt(hex[3] + hex[3], 16);
  } else if (hex.length === 7) {
    r = parseInt(hex.slice(1, 3), 16);
    g = parseInt(hex.slice(3, 5), 16);
    b = parseInt(hex.slice(5, 7), 16);
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export interface ParsedColor {
  /** Six-digit hex color, as used by color inputs. */
  color: string;
  opacity: number;
}

/** Reads a hex, rgb() or rgba() color. Returns null for anything else, such as a gradient. */
export function parseColor(value: unknown): ParsedColor | null {
  if (typeof value !== 'string') return null;
  if (/^#[\da-f]{6}$/i.test(value)) return { color: value, opacity: 1 };
  if (/^#[\da-f]{3}$/i.test(value)) {
    return { color: `#${[...value.slice(1)].map(digit => digit + digit).join('')}`, opacity: 1 };
  }
  const match = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(value);
  if (!match) return null;
  const channels = match.slice(1, 4).map(channel => Math.min(255, Number(channel)).toString(16).padStart(2, '0'));
  return { color: `#${channels.join('')}`, opacity: match[4] === undefined ? 1 : Math.min(1, Number(match[4])) };
}

/** Indicators drawn in their own pane below the candles, with the value their moving averages use. */
const OSCILLATOR_INDICATORS = new Map([
  ['VOL', 'volume'], ['RSI', 'rsi1'], ['MACD', 'dif'], ['ATR', 'value'], ['CVD', 'close'], ['OI', 'value'],
]);

export function isOscillatorIndicator(name: string): boolean {
  return OSCILLATOR_INDICATORS.has(name);
}

export function averagedValueKey(name: string): string | undefined {
  return OSCILLATOR_INDICATORS.get(name);
}
