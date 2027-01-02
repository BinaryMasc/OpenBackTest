import '../localStorageStub';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { CandleStyleEditor } from '../../src/components/TradingChart/CandleStyleEditor';
import { playSound } from '../../src/lib/sound';
import { DEFAULT_TRADE_SOUND_SETTINGS } from '../../src/lib/trading/tradeSoundSettings';
import { useChartStyleStore } from '../../src/store/useChartStyleStore';

vi.mock('../../src/lib/sound', async importOriginal => ({
  ...await importOriginal<typeof import('../../src/lib/sound')>(),
  playSound: vi.fn(),
}));

beforeEach(() => {
  vi.mocked(playSound).mockClear();
  useChartStyleStore.getState().reset();
});

it('configures, previews and resets the trade sounds', () => {
  render(<CandleStyleEditor onClose={() => undefined} />);
  const sounds = () => useChartStyleStore.getState().tradeSounds;

  fireEvent.change(screen.getByLabelText('Order placed'), { target: { value: 'bell' } });
  expect(sounds().order).toBe('bell');
  expect(playSound).toHaveBeenLastCalledWith('bell', 0.5);

  fireEvent.change(screen.getByLabelText('Trade executed'), { target: { value: 'none' } });
  expect(playSound).toHaveBeenCalledTimes(1);

  fireEvent.change(screen.getByLabelText('Volume'), { target: { value: '0.8' } });
  fireEvent.pointerUp(screen.getByLabelText('Volume'));
  expect(playSound).toHaveBeenLastCalledWith('bell', 0.8);

  fireEvent.click(screen.getByLabelText('Play a sound when trading'));
  expect(sounds().enabled).toBe(false);
  expect(screen.queryByLabelText('Order placed')).toBeNull();

  fireEvent.click(screen.getByText('Reset to Defaults'));
  expect(sounds()).toEqual(DEFAULT_TRADE_SOUND_SETTINGS);
});
