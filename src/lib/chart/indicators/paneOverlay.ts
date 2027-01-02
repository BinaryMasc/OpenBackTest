import type { Indicator, IndicatorFigure, IndicatorTemplate } from 'klinecharts';
import type { IndicatorAverage, IndicatorInstance } from '../../../types/indicatorTypes';
import { CHART_FONT_FAMILY } from '../fonts';
import { averagedValueKey } from '../utils';

export const PANE_OVERLAY_NAME = 'PANE_OVERLAY';

type Row = Record<string, unknown>;

export interface PaneText {
  text: string;
  color?: string;
}

export interface PaneOverlayData {
  /** The indicator that owns the pane, as held by the chart. */
  source: Indicator<Row>;
  instance: Pick<IndicatorInstance, 'name' | 'calcParams' | 'averages'>;
  visible: boolean;
  /** Replaces the values listed after the name. */
  describe?: (row: Row) => PaneText[];
}

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 });

export function formatPaneValue(value: number): string {
  const size = Math.abs(value);
  if (size >= 10_000) return compact.format(value);
  // Low-priced instruments have values far below one cent.
  return value.toLocaleString('en', size < 1 ? { maximumSignificantDigits: 3 } : { maximumFractionDigits: 2 });
}

/** Averages a series. Gaps restart the calculation. */
export function movingAverage(values: (number | undefined)[], { type, period }: Pick<IndicatorAverage, 'type' | 'period'>) {
  let count = 0;
  let sum = 0;
  let previous = 0;
  return values.map((value, index) => {
    if (value === undefined) {
      count = sum = 0;
      return undefined;
    }
    count++;
    if (type === 'EMA' && count > period) {
      previous += (value - previous) * 2 / (period + 1);
      return previous;
    }
    sum += value;
    if (count > period) sum -= values[index - period]!;
    if (count < period) return undefined;
    // An EMA starts from the simple average of its first period.
    previous = sum / period;
    return previous;
  });
}

export function averageFigures(averages: IndicatorAverage[] = []): IndicatorFigure<Row>[] {
  return averages.map((_, index) => ({ key: `average${index}`, type: 'line' }));
}

function calcAverages(...[bars, indicator]: Parameters<IndicatorTemplate<Row>['calc']>): Row[] {
  const { source, instance, visible } = (indicator.extendData ?? {}) as Partial<PaneOverlayData>;
  const key = instance && averagedValueKey(instance.name);
  if (!source || !key || !visible || !instance.averages?.length) return [];
  // Calculated again because the chart does not order the indicators of a pane.
  const rows = source.calc(bars, source) as Row[];
  const values = rows.map(row => Number.isFinite(row[key]) ? row[key] as number : undefined);
  const lines = instance.averages.map(average => movingAverage(values, average));
  return rows.map((_, index) => Object.fromEntries(lines.map((line, i) => [`average${i}`, line[index]])));
}

function describeRow(source: Indicator<Row>, row: Row): string {
  const values = source.figures.filter(({ key, title }) => title && Number.isFinite(row[key]));
  return values.map(({ key, title }) => `${values.length > 1 ? title : ''}${formatPaneValue(row[key] as number)}`).join('  ');
}

/** Names the pane and lists its latest values. */
const drawTitle: NonNullable<IndicatorTemplate<Row>['draw']> = ({ ctx, indicator }) => {
  const data = indicator.extendData as PaneOverlayData | undefined;
  if (!data) return false;
  const { source, instance, visible, describe } = data;
  const params = instance.calcParams.length ? ` ${instance.calcParams.join(', ')}` : '';
  const parts: PaneText[] = [{ text: `${instance.name}${params}`, color: '#e2e8f0' }];
  const row = visible ? source.result.at(-1) : undefined;
  if (row) parts.push(...(describe ? describe(row) : [{ text: describeRow(source, row) }]));
  instance.averages?.forEach(({ type, period, color }, index) => {
    const value = indicator.result.at(-1)?.[`average${index}`];
    if (visible) parts.push({ text: `${type} ${period}${typeof value === 'number' ? `: ${formatPaneValue(value)}` : ''}`, color });
  });
  ctx.font = `11px ${CHART_FONT_FAMILY}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  let x = 8;
  for (const { text, color = '#94a3b8' } of parts) {
    if (!text) continue;
    const width = ctx.measureText(text).width;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.75)';
    ctx.fillRect(x - 4, 4, width + 8, 16);
    ctx.fillStyle = color;
    ctx.fillText(text, x, 12);
    x += width + 10;
  }
  // The chart still draws the averages.
  return false;
};

/** Stacked on every indicator pane to name it and draw moving averages of its main line. */
export const PANE_OVERLAY_INDICATOR: IndicatorTemplate<Row> = {
  name: PANE_OVERLAY_NAME, zLevel: 1, figures: [], calc: calcAverages, draw: drawTitle,
};
