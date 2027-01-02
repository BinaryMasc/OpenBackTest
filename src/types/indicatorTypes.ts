/** A moving average of an indicator's main line, drawn in the indicator's pane. */
export interface IndicatorAverage {
  type: 'MA' | 'EMA';
  period: number;
  color: string;
}

/** Represents a single indicator instance on the chart */
export interface IndicatorInstance {
  /** Unique identifier, e.g. "ema_1714600000000" */
  id: string;
  /** klinecharts indicator name: 'EMA', 'SMA', etc. */
  name: string;
  /** Calculation parameters, e.g. [14] or [12, 26, 9] */
  calcParams: number[];
  /** HEX color for the indicator lines */
  color: string;
  /** Serializable settings declared by this indicator's definition. */
  settings?: Record<string, string | number | boolean>;
  averages?: IndicatorAverage[];
  /** Opacity from 0.1 to 1.0 */
  opacity: number;
  /** Whether this indicator is currently visible */
  visible: boolean;
  /** Chart pane where the indicator is rendered */
  paneId: string;
  /** Stable overlay used to select the range for anchored indicators */
  rangeOverlayId?: string;
  /** Time range selected by the anchored indicator overlay, in chart timestamps */
  anchorStartTimestamp?: number;
  anchorEndTimestamp?: number;
}

export type IndicatorChanges = Partial<Pick<IndicatorInstance, 'calcParams' | 'color' | 'opacity' | 'settings' | 'averages'>>;
