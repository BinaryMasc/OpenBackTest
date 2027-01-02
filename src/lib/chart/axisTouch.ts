import { DomPosition, type Chart } from 'klinecharts';
import { CANDLE_PANE_ID } from './constants';

function isOnPriceAxis(chart: Chart, { clientX }: Touch): boolean {
  const axis = chart.getDom(CANDLE_PANE_ID, DomPosition.YAxis)?.getBoundingClientRect();
  return axis !== undefined && clientX >= axis.left && clientX <= axis.right;
}

/**
 * Lets a finger scale the price axis. KlineCharts only does it for the mouse and
 * ignores touches there, so they are replayed as mouse events. A double tap then
 * restores the automatic scale, like a double click. Returns a clean-up function.
 */
export function enableAxisTouch(container: HTMLElement, chart: Chart): () => void {
  let activeTouch: number | null = null;

  const replay = (type: 'mousedown' | 'mousemove' | 'mouseup', { clientX, clientY, target }: Touch) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY });
    // Otherwise the library takes a mouse event soon after a touch for a duplicate of it.
    Object.defineProperty(event, 'sourceCapabilities', { value: { firesTouchEvents: false } });
    target.dispatchEvent(event);
  };

  /** Hides the touch from the library and keeps the browser from scrolling or emulating a mouse. */
  const consume = (event: TouchEvent) => {
    event.stopPropagation();
    if (event.cancelable) event.preventDefault();
  };

  const findActive = (event: TouchEvent) =>
    Array.from(event.changedTouches).find(touch => touch.identifier === activeTouch);

  const start = (event: TouchEvent) => {
    if (activeTouch !== null) {
      consume(event);
      return;
    }
    const touch = event.changedTouches[0];
    if (event.touches.length !== 1 || !isOnPriceAxis(chart, touch)) return;
    consume(event);
    activeTouch = touch.identifier;
    replay('mousedown', touch);
  };

  const move = (event: TouchEvent) => {
    if (activeTouch === null) return;
    consume(event);
    const touch = findActive(event);
    if (touch) replay('mousemove', touch);
  };

  const end = (event: TouchEvent) => {
    if (activeTouch === null) return;
    consume(event);
    const touch = findActive(event);
    if (!touch) return;
    activeTouch = null;
    replay('mouseup', touch);
  };

  // Capturing runs before the library's own listeners.
  const options = { capture: true, passive: false };
  container.addEventListener('touchstart', start, options);
  container.addEventListener('touchmove', move, options);
  container.addEventListener('touchend', end, options);
  container.addEventListener('touchcancel', end, options);
  return () => {
    container.removeEventListener('touchstart', start, options);
    container.removeEventListener('touchmove', move, options);
    container.removeEventListener('touchend', end, options);
    container.removeEventListener('touchcancel', end, options);
  };
}

interface AxisRange { from: number; to: number; range: number; realFrom: number; realTo: number; realRange: number }

interface PriceAxis {
  getRange: () => AxisRange;
  setRange: (range: AxisRange) => void;
  /** False once the user has scaled the axis. */
  getAutoCalcTickFlag: () => boolean;
  convertToRealValue: (value: number) => number;
}

/** KlineCharts 9 members missing from its types. There is no public way to move the price range. */
interface ChartInternals {
  getAllDrawPanes: () => Array<{ getBounding: () => { top: number; height: number }; getAxisComponent: () => PriceAxis }>;
  adjustPaneViewport: (measureHeight: boolean, measureWidth: boolean, update: boolean, adjustYAxis: boolean) => void;
}

/** Distance at which the library starts a drag. Before it, a touch may still be a tap. */
const DRAG_THRESHOLD = 5;

/**
 * Lets a finger move the chart up and down once its price axis has been scaled.
 * KlineCharts only does it for the mouse. The library still handles the rest of
 * the gesture, such as horizontal scrolling. Returns a clean-up function.
 */
export function enableTouchPan(container: HTMLElement, chart: Chart): () => void {
  const internals = chart as unknown as ChartInternals;
  let pan: { id: number; x: number; y: number; height: number; axis: PriceAxis; range: AxisRange; isDragging: boolean } | null = null;

  const start = (event: TouchEvent) => {
    pan = null;
    const touch = event.changedTouches[0];
    if (event.touches.length !== 1 || isOnPriceAxis(chart, touch)) return;
    const y = touch.clientY - container.getBoundingClientRect().top;
    const pane = internals.getAllDrawPanes().find(item => {
      const { top, height } = item.getBounding();
      return y >= top && y <= top + height;
    });
    const axis = pane?.getAxisComponent();
    if (!pane || !axis || axis.getAutoCalcTickFlag()) return;
    pan = {
      id: touch.identifier, x: touch.clientX, y: touch.clientY,
      height: pane.getBounding().height, axis, range: { ...axis.getRange() }, isDragging: false,
    };
  };

  const move = (event: TouchEvent) => {
    if (!pan) return;
    const touch = Array.from(event.changedTouches).find(item => item.identifier === pan?.id);
    // The library prevents the default when the finger drags a drawing or the crosshair, or pinches.
    if (event.defaultPrevented || event.touches.length !== 1) pan = null;
    if (!pan || !touch) return;

    const distance = touch.clientY - pan.y;
    pan.isDragging ||= Math.abs(distance) + Math.abs(touch.clientX - pan.x) >= DRAG_THRESHOLD;
    if (!pan.isDragging) return;
    if (event.cancelable) event.preventDefault();

    const { axis, range, height } = pan;
    const offset = range.range * distance / height;
    const from = range.from + offset;
    const to = range.to + offset;
    const realFrom = axis.convertToRealValue(from);
    const realTo = axis.convertToRealValue(to);
    axis.setRange({ from, to, range: to - from, realFrom, realTo, realRange: realTo - realFrom });
    internals.adjustPaneViewport(false, true, true, true);
  };

  const end = () => { pan = null; };

  container.addEventListener('touchstart', start, { capture: true, passive: true });
  // The library listens on the document, so the window hears each move after it.
  window.addEventListener('touchmove', move, { passive: false });
  window.addEventListener('touchend', end);
  window.addEventListener('touchcancel', end);
  return () => {
    container.removeEventListener('touchstart', start, { capture: true });
    window.removeEventListener('touchmove', move);
    window.removeEventListener('touchend', end);
    window.removeEventListener('touchcancel', end);
  };
}
