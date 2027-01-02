import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { ColorInput } from '../../src/components/TradingChart/ColorInput';

const changed = vi.fn();

function setup() {
  changed.mockClear();
  function Field() {
    const [color, setColor] = useState('#112233');
    return <ColorInput label="Line" value={color} onChange={next => { changed(next); setColor(next); }} />;
  }
  render(<Field />);
  return { hex: screen.getByLabelText('Line hex'), picker: screen.getByLabelText('Line') };
}

const type = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });

it('applies a complete code while typing, with or without "#"', () => {
  const { hex, picker } = setup();
  expect(hex).toHaveValue('#112233');
  type(hex, '#FF88');
  expect(changed).not.toHaveBeenCalled();
  expect(hex).toHaveValue('#FF88');
  type(hex, 'FF8800');
  expect(changed).toHaveBeenLastCalledWith('#ff8800');
  expect(picker).toHaveValue('#ff8800');
  fireEvent.blur(hex);
  expect(hex).toHaveValue('#ff8800');
  expect(changed).toHaveBeenCalledTimes(1);
});

it('waits for Enter or blur to apply shorter forms', () => {
  const { hex } = setup();
  type(hex, '#abc');
  expect(changed).not.toHaveBeenCalled();
  fireEvent.keyDown(hex, { key: 'Enter' });
  expect(changed).toHaveBeenLastCalledWith('#aabbcc');
  type(hex, ' rgb(255, 0, 16) ');
  fireEvent.blur(hex);
  expect(hex).toHaveValue('#ff0010');
});

it('restores the last color when the code is not valid', () => {
  const { hex } = setup();
  type(hex, '#12');
  fireEvent.blur(hex);
  expect(hex).toHaveValue('#112233');
  expect(changed).not.toHaveBeenCalled();
});

it('shows the code of a color chosen in the picker', () => {
  const { hex, picker } = setup();
  type(picker, '#00ff00');
  expect(hex).toHaveValue('#00ff00');
});
