import { registerOverlay, type OverlayTemplate } from 'klinecharts';
import { anchoredVolumeProfileRange, anchoredVWAPRange } from './anchoredRange';
import { fibonacciLine, measurement, trade } from './measurements';
import { circle, parallelChannel, pencil, rect, text } from './shapes';
import { brokerLine, positionLine, slLine, tpLine, tradeArrow } from './tradeLevels';

export * from './anchoredRange';

const CUSTOM_OVERLAYS: readonly OverlayTemplate[] = [
  // Ranges that drive anchored indicators
  anchoredVWAPRange, anchoredVolumeProfileRange,
  // User drawings; the straight lines are built into KlineCharts
  rect, circle, parallelChannel, pencil, text, fibonacciLine, measurement, trade,
  // Positions, orders and fills
  positionLine, brokerLine, tpLine, slLine, tradeArrow,
];

export function registerCustomOverlays(): void {
  CUSTOM_OVERLAYS.forEach(overlay => registerOverlay(overlay));
}
