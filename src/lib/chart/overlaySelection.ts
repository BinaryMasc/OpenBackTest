import type { Chart, Overlay } from 'klinecharts';
import { CANDLE_PANE_ID } from './constants';

/** The part of KlineCharts' internal overlay store that tracks the clicked overlay. */
interface OverlayStore {
  setClickInstanceInfo?: (info: {
    paneId: string;
    instance: Overlay | null;
    figureType: number;
    figureKey: string;
    figureIndex: number;
    attrsIndex: number;
  }, event: object) => void;
}

type ChartWithStore = Chart & { getChartStore?: () => { getOverlayStore?: () => OverlayStore } };

const FIGURE_NONE = 0;
const FIGURE_OTHER = 2;

/**
 * Selects an overlay as if it had been clicked: it shows its handles, and its
 * `onSelected` and the previous selection's `onDeselected` run. KlineCharts has
 * no public method for this, so it does nothing if the internals change.
 */
export function selectOverlay(chart: Chart, overlay: Overlay): void {
  const store = (chart as ChartWithStore).getChartStore?.().getOverlayStore?.();
  if (!store?.setClickInstanceInfo) return;
  const info = { paneId: CANDLE_PANE_ID, figureKey: '', figureIndex: -1, attrsIndex: -1 };
  // KlineCharts compares ids, so a recreated overlay needs its old instance cleared first.
  store.setClickInstanceInfo({ ...info, instance: null, figureType: FIGURE_NONE }, {});
  store.setClickInstanceInfo({ ...info, instance: overlay, figureType: FIGURE_OTHER }, {});
}
