import { expect, it } from 'vitest';
import { isActiveChart, releaseActiveChart, setActiveChart } from '../../../src/lib/chart/activeChart';

it('sends shortcuts to the last pressed chart, or to the first one', () => {
  expect([isActiveChart('a', true), isActiveChart('b', false)]).toEqual([true, false]);
  setActiveChart('b');
  expect([isActiveChart('a', true), isActiveChart('b', false)]).toEqual([false, true]);
  releaseActiveChart('a');
  expect(isActiveChart('b', false)).toBe(true);
  releaseActiveChart('b');
  expect(isActiveChart('a', true)).toBe(true);
});
