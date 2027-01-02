import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Chart } from 'klinecharts';
import { enableAxisTouch, enableTouchPan } from '../../../src/lib/chart/axisTouch';

// Node resolves the CommonJS build, which does not export DomPosition.
vi.mock('klinecharts', () => vi.importActual('klinecharts/dist/index.esm.js'));

let container: HTMLElement;
let canvas: HTMLElement;
let disable: () => void;
const mouse: string[] = [];
const libraryTouch = vi.fn();

const record = (event: MouseEvent) => mouse.push(`${event.type} ${event.clientX},${event.clientY}`);

/** Sends one touch. The price axis of the fake chart spans x 300 to 360. */
function touch(type: string, clientX: number, clientY: number, identifier = 0, fingers = 1) {
  const item = { identifier, clientX, clientY, target: canvas };
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, { changedTouches: [item], touches: Array.from({ length: fingers }, () => item) });
  canvas.dispatchEvent(event);
  return event;
}

beforeEach(() => {
  container = document.body.appendChild(document.createElement('div'));
  canvas = container.appendChild(document.createElement('div'));
  mouse.length = 0;
  libraryTouch.mockClear();
  canvas.addEventListener('touchstart', libraryTouch);
  (['mousedown', 'mousemove', 'mouseup'] as const).forEach(type => container.addEventListener(type, record));
  const axis = { getBoundingClientRect: () => ({ left: 300, right: 360 }) };
  disable = enableAxisTouch(container, { getDom: () => axis } as unknown as Chart);
});

afterEach(() => { disable(); container.remove(); });

it('replays a drag on the price axis as a mouse drag', () => {
  expect(touch('touchstart', 320, 100).defaultPrevented).toBe(true);
  expect(touch('touchmove', 320, 150).defaultPrevented).toBe(true);
  // The drag continues when the finger leaves the axis, and ignores other fingers.
  touch('touchstart', 320, 10, 1, 2);
  touch('touchmove', 320, 20, 1, 2);
  touch('touchmove', 200, 180);
  touch('touchend', 200, 180);
  touch('touchmove', 200, 190);
  expect(mouse).toEqual(['mousedown 320,100', 'mousemove 320,150', 'mousemove 200,180', 'mouseup 200,180']);
  expect(libraryTouch).not.toHaveBeenCalled();
});

it('releases the axis when the browser cancels the touch', () => {
  touch('touchstart', 320, 100);
  touch('touchcancel', 320, 110);
  expect(mouse).toEqual(['mousedown 320,100', 'mouseup 320,110']);
});

it('leaves touches on the candles and pinches to the library', () => {
  expect(touch('touchstart', 100, 100).defaultPrevented).toBe(false);
  touch('touchstart', 320, 100, 1, 2);
  expect(libraryTouch).toHaveBeenCalledTimes(2);
  disable();
  touch('touchstart', 320, 100);
  expect(mouse).toEqual([]);
});

function setupPan(isAutomatic = false) {
  const axis = {
    getRange: () => ({ from: 100, to: 200, range: 100, realFrom: 100, realTo: 200, realRange: 100 }),
    setRange: vi.fn(),
    getAutoCalcTickFlag: () => isAutomatic,
    convertToRealValue: (value: number) => value,
  };
  const priceAxis = { getBoundingClientRect: () => ({ left: 300, right: 360 }) };
  const pan = enableTouchPan(container, {
    getDom: () => priceAxis,
    getAllDrawPanes: () => [{ getBounding: () => ({ top: 0, height: 400 }), getAxisComponent: () => axis }],
    adjustPaneViewport: vi.fn(),
  } as unknown as Chart);
  const disableAxis = disable;
  disable = () => { pan(); disableAxis(); };
  return axis.setRange;
}

it('moves a scaled chart vertically with the finger', () => {
  const setRange = setupPan();
  touch('touchstart', 100, 100);
  touch('touchmove', 101, 102);
  expect(setRange).not.toHaveBeenCalled();
  touch('touchmove', 100, 140);
  expect(setRange).toHaveBeenLastCalledWith({ from: 110, to: 210, range: 100, realFrom: 110, realTo: 210, realRange: 100 });
  touch('touchmove', 100, 60);
  expect(setRange).toHaveBeenLastCalledWith(expect.objectContaining({ from: 90, to: 190 }));
  touch('touchend', 100, 60);
  touch('touchmove', 100, 20);
  expect(setRange).toHaveBeenCalledTimes(2);
});

it('does not move the chart with automatic scale, on the axis, or during another gesture', () => {
  const automatic = setupPan(true);
  touch('touchstart', 100, 100);
  touch('touchmove', 100, 140);
  expect(automatic).not.toHaveBeenCalled();
  touch('touchend', 100, 140);

  const setRange = setupPan();
  touch('touchstart', 320, 100);
  touch('touchmove', 320, 140);
  touch('touchend', 320, 140);

  // A second finger turns the drag into a pinch.
  touch('touchstart', 100, 100);
  touch('touchmove', 100, 140, 0, 2);
  touch('touchmove', 100, 160);
  touch('touchend', 100, 160);

  // The library claims the moves that drag a drawing.
  const claim = (event: Event) => event.preventDefault();
  document.addEventListener('touchmove', claim, { passive: false });
  touch('touchstart', 100, 100);
  touch('touchmove', 100, 140);
  document.removeEventListener('touchmove', claim);
  touch('touchmove', 100, 160);
  expect(setRange).not.toHaveBeenCalled();
});
