import { playSound } from '../lib/sound';
import type { TradeSoundEvent } from '../lib/trading/tradeSoundSettings';
import { useChartStyleStore } from '../store/useChartStyleStore';

/** One order can fill in many parts at once. They share a sound. */
const REPEAT_INTERVAL_MS = 300;

const lastPlayed: Record<TradeSoundEvent, number> = { fill: -Infinity, order: -Infinity };

/** Plays the sound the user chose for a trading event. */
export function playTradeSound(event: TradeSoundEvent): void {
  const { enabled, volume, [event]: sound } = useChartStyleStore.getState().tradeSounds;
  if (!enabled || sound === 'none') return;
  const now = performance.now();
  if (now - lastPlayed[event] < REPEAT_INTERVAL_MS) return;
  lastPlayed[event] = now;
  playSound(sound, volume);
}
