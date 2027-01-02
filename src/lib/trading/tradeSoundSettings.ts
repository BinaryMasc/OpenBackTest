import type { SoundName } from '../sound';

/** `fill` is an executed trade. `order` is an order or TP/SL placed or moved. */
export type TradeSoundEvent = 'fill' | 'order';

export interface TradeSoundSettings extends Record<TradeSoundEvent, SoundName | 'none'> {
  enabled: boolean;
  /** From 0 to 1. */
  volume: number;
}

export const DEFAULT_TRADE_SOUND_SETTINGS: TradeSoundSettings = {
  enabled: true,
  volume: 0.5,
  fill: 'chime',
  order: 'click',
};
