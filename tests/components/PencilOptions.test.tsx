import '../localStorageStub';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { PencilOptions } from '../../src/components/TradingChart/PencilOptions';
import { useChartStyleStore } from '../../src/store/useChartStyleStore';

it('sets the color and width of the next pencil strokes', () => {
  useChartStyleStore.setState({ drawingAppearances: {} });
  render(<PencilOptions />);
  expect(screen.getByLabelText('Pencil width')).toHaveValue('2');
  fireEvent.change(screen.getByLabelText('Pencil color'), { target: { value: '#ff0000' } });
  fireEvent.change(screen.getByLabelText('Pencil width'), { target: { value: '5' } });
  expect(useChartStyleStore.getState().drawingAppearances.pencil.style).toMatchObject({ lineColor: '#ff0000', lineSize: 5 });
});
