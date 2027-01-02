import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const start = vi.fn();
const ramp = vi.fn();
const resume = vi.fn(async () => undefined);

class FakeAudioContext {
  state = 'suspended';
  currentTime = 1;
  destination = {};
  resume = resume;
  createOscillator = () => ({ type: '', frequency: { value: 0 }, connect: (node: unknown) => node, start, stop: vi.fn() });
  createGain = () => ({ gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: ramp }, connect: vi.fn() });
}

beforeEach(() => { vi.resetModules(); vi.clearAllMocks(); });
afterEach(() => vi.unstubAllGlobals());

it('plays every note and wakes suspended audio', async () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const { playSound } = await import('../../src/lib/sound');
  playSound('chime', 1);
  expect(start).toHaveBeenCalledTimes(2);
  expect(resume).toHaveBeenCalled();
  expect(ramp.mock.calls[0][0]).toBeCloseTo(0.35);
  playSound('chime', 0);
  expect(start).toHaveBeenCalledTimes(2);
});

it('stays silent instead of failing when audio is unavailable', async () => {
  const { playSound } = await import('../../src/lib/sound');
  expect(() => playSound('bell', 1)).not.toThrow();
  vi.stubGlobal('AudioContext', class { constructor() { throw new Error('No audio device'); } });
  expect(() => playSound('bell', 1)).not.toThrow();
});
