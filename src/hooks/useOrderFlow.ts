import { useEffect, useMemo, useState, type RefObject } from 'react';
import type { Chart } from 'klinecharts';
import { CANDLE_PANE_ID } from '../lib/chart/constants';
import { getCustomIndicator, getIndicatorEngineName } from '../lib/chart/customIndicators';
import { supportsIndicator, type IndicatorContext } from '../lib/chart/indicatorDefinition';
import { subscribeOrderFlow, type OrderFlow } from '../services/orderFlowRegistry';
import { useMarketDataStore } from '../store/useMarketDataStore';
import type { IndicatorInstance } from '../types/indicatorTypes';

const REDRAW_MS = 300;

/** Connects visible order-flow indicators to the trade source for the chart's instrument. */
export function useOrderFlow(chartRef: RefObject<Chart | null>, instances: IndicatorInstance[], context?: IndicatorContext) {
  const engineNames = JSON.stringify(instances.filter(instance => {
    const definition = getCustomIndicator(instance.name);
    return instance.visible && definition?.compatibility?.orderFlow && supportsIndicator(definition, context);
  }).map(getIndicatorEngineName));
  const active = engineNames !== '[]';
  const { symbol, sourceId, assetType } = context ?? {};
  const instrument = useMemo(
    () => active && symbol ? { symbol, sourceId: sourceId ?? null, assetType } : undefined,
    [active, symbol, sourceId, assetType],
  );
  const connection = useMarketDataStore(state => state.connectionRef);
  const [result, setResult] = useState<{ instrument: typeof instrument; flow: OrderFlow }>();
  // Trades mutate the shared book. This signal batches redraws without rendering React.
  const [redraws] = useState(() => new Set<() => void>());

  useEffect(() => {
    if (!instrument) return;
    return subscribeOrderFlow(instrument, connection, {
      onStatus: flow => setResult({ instrument, flow }),
      onTrades: () => redraws.forEach(redraw => redraw()),
    });
  }, [connection, instrument, redraws]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const redraw = () => {
      timer ??= setTimeout(() => {
        timer = undefined;
        const chart = chartRef.current;
        for (const name of JSON.parse(engineNames) as string[]) {
          const indicator = chart?.getIndicatorByPaneId(CANDLE_PANE_ID, name) as { extendData?: object } | null | undefined;
          // KlineCharts redraws when the data object changes.
          if (indicator?.extendData) chart!.overrideIndicator({ name, extendData: { ...indicator.extendData } }, CANDLE_PANE_ID);
        }
      }, REDRAW_MS);
    };
    redraws.add(redraw);
    return () => {
      redraws.delete(redraw);
      clearTimeout(timer);
    };
  }, [chartRef, engineNames, redraws]);

  return instrument && result?.instrument === instrument ? result.flow : undefined;
}
