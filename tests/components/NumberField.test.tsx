import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NumberField } from '../../src/components/NumberField';

const onChange = vi.fn();

function Field() {
  const [value, setValue] = useState(1);
  return <NumberField aria-label="Size" min={0.01} value={value} onChange={next => { onChange(next); setValue(next); }} />;
}

function type(...texts: string[]) {
  const input = screen.getByLabelText<HTMLInputElement>('Size');
  return texts.map(value => {
    fireEvent.change(input, { target: { value } });
    return input.value;
  });
}

describe('NumberField', () => {
  beforeEach(() => {
    onChange.mockClear();
    render(<Field />);
  });

  it('keeps an unfinished decimal and reports only valid numbers', () => {
    expect(type('', '0', '0.0', '0.02')).toEqual(['', '0', '0.0', '0.02']);
    expect(onChange.mock.calls).toEqual([[0.02]]);
  });

  it('raises a number below the minimum when leaving the field', () => {
    type('0.0');
    fireEvent.blur(screen.getByLabelText('Size'));
    expect(screen.getByLabelText('Size')).toHaveValue(0.01);
    expect(onChange.mock.calls).toEqual([[0.01]]);
  });

  it('restores the last value when left empty', () => {
    type('5', '');
    fireEvent.blur(screen.getByLabelText('Size'));
    expect(screen.getByLabelText('Size')).toHaveValue(5);
  });
});
