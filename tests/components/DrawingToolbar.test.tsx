import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DrawingToolbar } from '../../src/components/TradingChart/DrawingToolbar';

describe('DrawingToolbar', () => {
  const onToolClick = vi.fn();
  const toolbar = (activeTool: string | null = null) => (
    <DrawingToolbar
      activeTool={activeTool}
      onToolClick={onToolClick}
      onClear={vi.fn()}
      onUndo={vi.fn()}
      onRedo={vi.fn()}
      canUndo={false}
      canRedo={false}
      onAddIndicator={vi.fn()}
    />
  );
  const openGroup = (label: string) => fireEvent.click(screen.getByRole('button', { name: `${label} tools` }));
  const menuLabels = () => screen.getAllByRole('menuitemradio').map(item => item.textContent);

  beforeEach(() => vi.clearAllMocks());

  it('groups the tools into lines, shapes and measurements', () => {
    render(toolbar());
    openGroup('Lines');
    expect(menuLabels()).toEqual(['Straight line', 'Horizontal line', 'Vertical line', 'Channel']);
    fireEvent.pointerDown(document.body);
    openGroup('Shapes');
    expect(menuLabels()).toEqual(['Rectangle', 'Circle']);
    fireEvent.pointerDown(document.body);
    openGroup('Measurements');
    expect(menuLabels()).toEqual(['Measure (Ctrl+Shift)', 'Fibonacci retracement', 'Trade position']);
  });

  it('picks a tool from the menu and offers it on the main button afterwards', () => {
    render(toolbar());
    openGroup('Measurements');
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Trade position' }));
    expect(onToolClick).toHaveBeenLastCalledWith('trade');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Trade position' }));
    expect(onToolClick).toHaveBeenCalledTimes(2);
  });

  it('shows the active tool and does not turn it off from the menu', () => {
    render(toolbar('circle'));
    expect(screen.getByRole('button', { name: 'Circle' })).toHaveAttribute('aria-pressed', 'true');
    openGroup('Shapes');
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Circle' }));
    expect(onToolClick).not.toHaveBeenCalled();
  });

  it('moves through the menu with the arrow keys and closes it with Escape', () => {
    const onWindowKey = vi.fn();
    window.addEventListener('keydown', onWindowKey);
    render(toolbar());
    openGroup('Shapes');
    expect(screen.getByRole('menuitemradio', { name: 'Rectangle' })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(screen.getByRole('menuitemradio', { name: 'Circle' })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    // The chart cancels the active drawing on Escape, so it must not see this one.
    expect(onWindowKey).not.toHaveBeenCalled();
    window.removeEventListener('keydown', onWindowKey);
  });
});
