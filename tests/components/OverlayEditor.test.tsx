import '../localStorageStub';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { Chart, Overlay } from 'klinecharts';
import { OverlayEditor } from '../../src/components/TradingChart/OverlayEditor';
import { useChartStyleStore } from '../../src/store/useChartStyleStore';

describe('OverlayEditor', () => {
  const onRemove = vi.fn();
  const onClose = vi.fn();
  const onChange = vi.fn();
  const overrideOverlay = vi.fn();
  const chartRef = { current: { overrideOverlay } as unknown as Chart };

  function renderEditor(overlay: Partial<Overlay>) {
    return render(
      <OverlayEditor
        overlay={{ id: 'overlay-123', name: 'rect', points: [], styles: {}, ...overlay } as Overlay}
        onRemove={onRemove} onClose={onClose} onChange={onChange} chartRef={chartRef}
      />,
    );
  }

  beforeEach(() => {
    vi.clearAllMocks();
    useChartStyleStore.setState({ drawingAppearances: {} });
  });

  it('shows the colors of the selected drawing', () => {
    renderEditor({ styles: { line: { color: 'rgba(255, 0, 0, 0.5)' }, polygon: { color: 'rgba(0, 255, 0, 0.2)' } } });
    expect(screen.getByText('Rectangle')).toBeInTheDocument();
    expect(screen.getByLabelText('Line color')).toHaveValue('#ff0000');
    expect(screen.getByLabelText('Background color')).toHaveValue('#00ff00');
    expect(screen.queryByLabelText('Font')).not.toBeInTheDocument();
  });

  it('changes border and background separately and remembers them for the tool', () => {
    renderEditor({});
    fireEvent.change(screen.getByLabelText('Line color'), { target: { value: '#ff0000' } });
    fireEvent.change(screen.getByLabelText('Background color'), { target: { value: '#00ff00' } });
    fireEvent.change(screen.getByLabelText('Line style'), { target: { value: 'dashed' } });

    expect(overrideOverlay).toHaveBeenLastCalledWith({
      id: 'overlay-123',
      styles: expect.objectContaining({
        polygon: expect.objectContaining({
          color: 'rgba(0, 255, 0, 0.2)', borderColor: 'rgba(255, 0, 0, 1)', borderStyle: 'dashed',
        }),
      }),
    });
    expect(onChange).toHaveBeenCalledTimes(3);
    expect(useChartStyleStore.getState().drawingAppearances.rect.style).toMatchObject({
      lineColor: '#ff0000', fillColor: '#00ff00', lineStyle: 'dashed',
    });

    fireEvent.click(screen.getByText('Reset style'));
    expect(screen.getByLabelText('Line color')).toHaveValue('#2196f3');
  });

  it('edits the content and font of a text drawing', () => {
    renderEditor({ name: 'text', extendData: 'Hello World' });
    fireEvent.change(screen.getByLabelText('Text content'), { target: { value: 'New Text' } });
    expect(overrideOverlay).toHaveBeenLastCalledWith({ id: 'overlay-123', extendData: 'New Text' });

    fireEvent.change(screen.getByLabelText('Font'), { target: { value: 'system-ui, sans-serif' } });
    const change = overrideOverlay.mock.lastCall?.[0];
    expect(change.styles.text.family).toBe('system-ui, sans-serif');
    expect(change).not.toHaveProperty('extendData');
  });

  it('gives each Fibonacci level its own color', () => {
    renderEditor({ name: 'fibonacciLine', extendData: undefined });
    fireEvent.change(screen.getByLabelText('61.8%'), { target: { value: '#ffff00' } });
    expect(overrideOverlay).toHaveBeenLastCalledWith(expect.objectContaining({ extendData: { 'level_0.618': '#ffff00' } }));
  });

  it('exposes only the zone colors of a trade position', () => {
    const { container } = renderEditor({ name: 'trade', extendData: { selected: true } });
    expect(container.querySelectorAll('input[type="color"]')).toHaveLength(2);
    fireEvent.change(screen.getByLabelText('Profit zone'), { target: { value: '#0000ff' } });
    expect(overrideOverlay).toHaveBeenLastCalledWith(expect.objectContaining({
      extendData: { selected: true, rewardColor: '#0000ff', riskColor: '#ef4444' },
    }));
  });

  it('removes the drawing and closes from the button or a press outside', () => {
    renderEditor({});
    fireEvent.click(screen.getByText('Remove Drawing'));
    expect(onRemove).toHaveBeenCalledTimes(1);
    fireEvent.pointerDown(screen.getByLabelText('Line color'));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.pointerDown(document.body);
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
