import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useDrawingTools } from '../../src/hooks/useDrawingTools';
import type { Chart } from 'klinecharts';

describe('useDrawingTools', () => {
  const onOverlayCreated = vi.fn();
  const onOverlaySelected = vi.fn();
  // Loosely typed test doubles for the KlineCharts instance and DOM node.
  /* eslint-disable @typescript-eslint/no-explicit-any */
  let mockChart: any;
  let chartRef: any;
  let containerRef: any;
  let containerElement: any;
  /* eslint-enable @typescript-eslint/no-explicit-any */

  beforeEach(() => {
    vi.clearAllMocks();

    mockChart = {
      createOverlay: vi.fn().mockReturnValue('overlay-123'),
      overrideOverlay: vi.fn(),
      removeOverlay: vi.fn(),
      getOverlayById: vi.fn().mockReturnValue({ id: 'overlay-123' }),
      getDataList: vi.fn().mockReturnValue([]),
      setScrollEnabled: vi.fn(),
      convertFromPixel: vi.fn().mockReturnValue([{ x: 10, y: 10, dataIndex: 1, value: 500 }]),
    };
    chartRef = { current: mockChart as unknown as Chart };

    // Fake DOM container for events
    containerElement = {
      getBoundingClientRect: () => ({ left: 0, top: 0 }),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    containerRef = { current: containerElement as unknown as HTMLDivElement };
  });

  it('should initialize with no active tool', () => {
    const { result } = renderHook(() => useDrawingTools({
      chartRef,
      containerRef,
      overlayColor: '#ffffff',
      overlayOpacity: 1,
      overlayFontSize: 12,
      onOverlayCreated,
      onOverlaySelected,
    }));

    expect(result.current.activeTool).toBeNull();
  });

  it('should set active tool and create overlay on click for non-pencil tools', () => {
    const { result } = renderHook(() => useDrawingTools({
      chartRef,
      containerRef,
      overlayColor: '#ffffff',
      overlayOpacity: 1,
      overlayFontSize: 12,
      onOverlayCreated,
      onOverlaySelected,
    }));

    act(() => {
      result.current.handleToolClick('segment');
    });

    expect(result.current.activeTool).toBe('segment');
    expect(mockChart.createOverlay).toHaveBeenCalledTimes(1);
    const callArg = mockChart.createOverlay.mock.calls[0][0];
    expect(callArg.name).toBe('segment');
  });

  it('should toggle active tool off if clicked again', () => {
    const { result } = renderHook(() => useDrawingTools({
      chartRef,
      containerRef,
      overlayColor: '#ffffff',
      overlayOpacity: 1,
      overlayFontSize: 12,
      onOverlayCreated,
      onOverlaySelected,
    }));

    act(() => {
      result.current.handleToolClick('rayLine');
    });
    expect(result.current.activeTool).toBe('rayLine');

    act(() => {
      result.current.handleToolClick('rayLine');
    });
    expect(result.current.activeTool).toBeNull();
  });

  it('creates the three-click trade-position overlay', () => {
    const { result } = renderHook(() => useDrawingTools({
      chartRef,
      containerRef,
      overlayColor: '#ffffff',
      overlayOpacity: 1,
      overlayFontSize: 12,
      onOverlayCreated,
      onOverlaySelected,
    }));

    act(() => {
      result.current.handleToolClick('trade');
    });

    expect(result.current.activeTool).toBe('trade');
    expect(mockChart.createOverlay).toHaveBeenCalledWith(expect.objectContaining({
      name: 'trade',
      groupId: 'drawing_group',
    }));
  });

  it('draws with the pencil without passing the stroke to the chart underneath', () => {
    // A real container with an inner element standing in for KlineCharts' own
    // event target, where a drag would otherwise move the overlay under the pen.
    const container = document.createElement('div');
    const chartSurface = document.createElement('div');
    container.appendChild(chartSurface);
    document.body.appendChild(container);
    const chartMouseDown = vi.fn();
    const chartMouseMove = vi.fn();
    chartSurface.addEventListener('mousedown', chartMouseDown);
    chartSurface.addEventListener('mousemove', chartMouseMove);
    containerRef = { current: container };
    mockChart.getOverlayById.mockReturnValue({ id: 'overlay-123', name: 'pencil' });

    const { result } = renderHook(() => useDrawingTools({
      chartRef,
      containerRef,
      overlayColor: '#ffffff',
      overlayOpacity: 1,
      overlayFontSize: 12,
      onOverlayCreated,
      onOverlaySelected,
    }));

    act(() => {
      result.current.handleToolClick('pencil');
    });
    expect(result.current.activeTool).toBe('pencil');
    // For pencil, it shouldn't call createOverlay immediately, only on mousedown
    expect(mockChart.createOverlay).not.toHaveBeenCalled();

    // A right click does not start a stroke and still reaches the chart.
    chartSurface.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 2 }));
    expect(mockChart.createOverlay).not.toHaveBeenCalled();
    expect(chartMouseDown).toHaveBeenCalledTimes(1);
    chartMouseDown.mockClear();

    act(() => {
      chartSurface.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 10, clientY: 10 }));
      chartSurface.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 20, clientY: 15 }));
      chartSurface.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 20, clientY: 15 }));
    });

    expect(chartMouseDown).not.toHaveBeenCalled();
    expect(chartMouseMove).not.toHaveBeenCalled();
    expect(mockChart.setScrollEnabled).toHaveBeenNthCalledWith(1, false);
    expect(mockChart.setScrollEnabled).toHaveBeenLastCalledWith(true);
    expect(mockChart.createOverlay).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'pencil', onPressedMoveEnd: expect.any(Function) }),
      'candle_pane',
    );
    expect(mockChart.overrideOverlay).toHaveBeenCalledWith({ id: 'overlay-123', points: expect.any(Array) });
    expect(mockChart.overrideOverlay.mock.calls[0][0].points).toHaveLength(2);
    expect(onOverlayCreated).toHaveBeenCalledWith(expect.objectContaining({ id: 'overlay-123' }));
    expect(result.current.activeTool).toBeNull();

    // Once the pencil is put away the chart receives the mouse again.
    chartSurface.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(chartMouseDown).toHaveBeenCalledTimes(1);
    container.remove();
  });

  it('keeps a long pencil stroke going while the chart re-renders with new callbacks', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    containerRef = { current: container };
    mockChart.getOverlayById.mockReturnValue({ id: 'overlay-123', name: 'pencil' });
    const props = (tick: number) => ({
      chartRef,
      containerRef,
      overlayColor: '#ffffff',
      overlayOpacity: 1,
      overlayFontSize: 12,
      // Live data re-renders the chart and recreates these on every tick.
      onOverlayCreated: (overlay: unknown) => onOverlayCreated(overlay, tick),
      onOverlayChanged: vi.fn(),
      onOverlaySelected: (overlay: unknown) => onOverlaySelected(overlay, tick),
    });
    const { result, rerender } = renderHook(({ tick }) => useDrawingTools(props(tick)), { initialProps: { tick: 0 } });

    act(() => result.current.handleToolClick('pencil'));
    act(() => {
      container.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 0, clientY: 0 }));
      container.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 5, clientY: 5 }));
    });
    for (let tick = 1; tick <= 5; tick++) {
      rerender({ tick });
      act(() => {
        container.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 5 + tick, clientY: 5 }));
      });
    }

    expect(result.current.activeTool).toBe('pencil');
    expect(mockChart.setScrollEnabled).not.toHaveBeenCalledWith(true);
    expect(mockChart.overrideOverlay.mock.calls.at(-1)[0].points).toHaveLength(7);

    act(() => {
      container.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    expect(mockChart.createOverlay).toHaveBeenCalledTimes(1);
    // The finished stroke goes to the callbacks of the latest render.
    expect(onOverlayCreated).toHaveBeenCalledWith(expect.objectContaining({ id: 'overlay-123' }), 5);
    expect(mockChart.setScrollEnabled).toHaveBeenLastCalledWith(true);
    expect(result.current.activeTool).toBeNull();
    container.remove();
  });

  it('reports moved drawings so they can be saved', () => {
    const onOverlayChanged = vi.fn();
    const { result } = renderHook(() => useDrawingTools({
      chartRef,
      containerRef,
      overlayColor: '#ffffff',
      overlayOpacity: 1,
      overlayFontSize: 12,
      onOverlayCreated,
      onOverlayChanged,
      onOverlaySelected,
    }));

    act(() => {
      result.current.handleToolClick('segment');
    });
    const moved = { id: 'overlay-123', name: 'segment' };
    mockChart.createOverlay.mock.calls[0][0].onPressedMoveEnd({ overlay: moved });
    result.current.createDrawingHandlers().onPressedMoveEnd?.({ overlay: moved } as never);

    expect(onOverlayChanged).toHaveBeenCalledTimes(2);
    expect(onOverlayChanged).toHaveBeenCalledWith(moved);
  });

  it('should trigger onOverlaySelected when overlay is double clicked or draw ends', () => {
    const { result } = renderHook(() => useDrawingTools({
      chartRef,
      containerRef,
      overlayColor: '#ffffff',
      overlayOpacity: 1,
      overlayFontSize: 12,
      onOverlayCreated,
      onOverlaySelected,
    }));

    act(() => {
      result.current.handleToolClick('segment');
    });

    const createOverlayArgs = mockChart.createOverlay.mock.calls[0][0];
    const mockEvent = { overlay: { id: 'overlay-123' } };

    // Simulate drawing end
    act(() => {
      createOverlayArgs.onDrawEnd(mockEvent);
    });
    expect(onOverlaySelected).toHaveBeenCalledWith(mockEvent.overlay);
    expect(onOverlayCreated).toHaveBeenCalledWith(mockEvent.overlay);

    // Simulate double click
    act(() => {
      createOverlayArgs.onDoubleClick(mockEvent);
    });
    expect(onOverlaySelected).toHaveBeenCalledWith(mockEvent.overlay);
  });

  it('drops the unfinished drawing when the tool is cancelled', () => {
    const { result } = renderHook(() => useDrawingTools({
      chartRef,
      containerRef,
      overlayColor: '#ffffff',
      overlayOpacity: 1,
      overlayFontSize: 12,
      onOverlayCreated,
      onOverlaySelected,
    }));

    act(() => result.current.handleToolClick('anchoredVWAPRange'));
    const { id, onRemoved } = mockChart.createOverlay.mock.calls[0][0];
    act(() => result.current.cancelDrawing());
    expect(mockChart.removeOverlay).toHaveBeenCalledWith({ id });
    expect(result.current.activeTool).toBeNull();

    act(() => result.current.handleToolClick('anchoredVWAPRange'));
    const second = mockChart.createOverlay.mock.calls[1][0];
    act(() => { onRemoved({ overlay: { id: 'another' } }); });
    expect(result.current.activeTool).toBe('anchoredVWAPRange');
    act(() => { second.onRemoved({ overlay: { id: second.id } }); });
    expect(result.current.activeTool).toBeNull();
  });

  it('snaps a drawn range to the data without opening the drawing editor', () => {
    const { result } = renderHook(() => useDrawingTools({
      chartRef,
      containerRef,
      overlayColor: '#ffffff',
      overlayOpacity: 1,
      overlayFontSize: 12,
      onOverlayCreated,
      onOverlaySelected,
    }));

    act(() => {
      result.current.handleToolClick('anchoredVolumeProfileRange');
    });

    const createOverlayArgs = mockChart.createOverlay.mock.calls[0][0];
    const drawnOverlay = {
      id: 'overlay-123',
      name: 'anchoredVolumeProfileRange',
      points: [
        { dataIndex: 1, timestamp: 2000 },
        { dataIndex: 8, timestamp: 9000 },
      ],
    };
    mockChart.getDataList.mockReturnValue([
      { timestamp: 1000 },
      { timestamp: 2000 },
      { timestamp: 3000 },
    ]);
    mockChart.getOverlayById.mockImplementation(() => drawnOverlay);
    mockChart.overrideOverlay.mockImplementation(({ points }: { points?: typeof drawnOverlay.points }) => {
      if (points) drawnOverlay.points = points;
    });

    act(() => {
      createOverlayArgs.onDrawEnd({ overlay: drawnOverlay });
    });

    expect(onOverlaySelected).not.toHaveBeenCalled();
    expect(onOverlayCreated).toHaveBeenCalledWith(expect.objectContaining({
      points: [
        expect.objectContaining({ dataIndex: 1, timestamp: 2000 }),
        expect.objectContaining({ dataIndex: 2, timestamp: 3000 }),
      ],
    }));
  });
});
