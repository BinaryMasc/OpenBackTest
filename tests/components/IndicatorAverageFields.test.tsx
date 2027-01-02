import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { IndicatorProperties } from '../../src/components/TradingChart/IndicatorProperties';
import type { IndicatorAverage } from '../../src/types/indicatorTypes';

function open(name: string, averages?: IndicatorAverage[], color = '#ffffff') {
  const onUpdate = vi.fn();
  render(<IndicatorProperties onUpdate={onUpdate} onRemove={vi.fn()} onClose={vi.fn()} instance={{
    id: 'x', name, calcParams: [], averages, color, opacity: 1, visible: true, paneId: 'x',
  }} />);
  return (averages: unknown) => expect(onUpdate).toHaveBeenLastCalledWith('x', { averages });
}

it('adds, edits, and removes averages of a pane indicator', () => {
  const first: IndicatorAverage = { type: 'EMA', period: 20, color: '#2196F3' };
  const expectUpdate = open('OI', [first]);
  fireEvent.click(screen.getByRole('button', { name: 'Add MA / EMA' }));
  expectUpdate([first, { type: 'EMA', period: 20, color: '#FF9800' }]);
  fireEvent.change(screen.getByLabelText('Average 1 type'), { target: { value: 'MA' } });
  expectUpdate([{ ...first, type: 'MA' }]);
  fireEvent.change(screen.getByLabelText('Average 1 period'), { target: { value: '50' } });
  expectUpdate([{ ...first, period: 50 }]);
  fireEvent.change(screen.getByLabelText('Average 1 period'), { target: { value: '0' } });
  expectUpdate([{ ...first, period: 50 }]);
  fireEvent.change(screen.getByLabelText('Average 1 color'), { target: { value: '#123456' } });
  expectUpdate([{ ...first, color: '#123456' }]);
  fireEvent.click(screen.getByRole('button', { name: 'Remove average 1' }));
  expectUpdate([]);
});

it('starts an average in a color other than the indicator', () => {
  const expectUpdate = open('RSI', undefined, '#2196F3');
  fireEvent.click(screen.getByRole('button', { name: 'Add MA / EMA' }));
  expectUpdate([{ type: 'EMA', period: 20, color: '#FF9800' }]);
});

it('does not offer averages for indicators on the candles', () => {
  open('EMA');
  expect(screen.queryByText('Moving averages')).toBeNull();
});
