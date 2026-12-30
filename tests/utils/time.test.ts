import { afterEach, expect, it, vi } from 'vitest';
import { formatCandleTime, getUtcOffsetLabel } from '../../src/utils/time';

afterEach(() => vi.restoreAllMocks());

it('formats candle times in the browser timezone', () => {
  expect(formatCandleTime(new Date(2024, 1, 9, 16, 8).getTime() / 1000)).toBe('2024-02-09 16:08');
  expect(formatCandleTime(undefined)).toBe('');
});

it.each([[0, 'UTC'], [-600, 'UTC+10'], [300, 'UTC-5'], [-330, 'UTC+5:30'], [210, 'UTC-3:30']])(
  'labels a timezone offset of %i minutes as %s', (offset, label) => {
    vi.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(offset);
    expect(getUtcOffsetLabel(0)).toBe(label);
  });
