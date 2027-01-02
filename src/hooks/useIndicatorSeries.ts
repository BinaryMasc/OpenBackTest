import { useEffect, useMemo, useState } from 'react';
import { getCustomIndicator } from '../lib/chart/customIndicators';
import { supportsIndicator, type IndicatorContext } from '../lib/chart/indicatorDefinition';
import { subscribeIndicatorSeries, type SeriesSnapshot } from '../services/indicatorSeries';
import type { Timeframe } from '../types';
import type { IndicatorInstance } from '../types/indicatorTypes';

/** Loads the time series behind visible indicators for the bars on the chart. */
export function useIndicatorSeries(
  instances: IndicatorInstance[], context: IndicatorContext | undefined, timeframe: Timeframe, from?: number,
) {
  // Style edits, duplicate instances and incoming candles keep the same subscription.
  const names = instances.filter(instance => {
    const definition = getCustomIndicator(instance.name);
    return instance.visible && definition?.compatibility?.seriesFeed && supportsIndicator(definition, context);
  }).map(instance => instance.name);
  const namesKey = JSON.stringify([...new Set(names)].sort());
  const symbol = context?.symbol ?? '';
  const request = useMemo(() => ({ names: JSON.parse(namesKey) as string[], symbol, timeframe, from }), [namesKey, symbol, timeframe, from]);
  const [result, setResult] = useState<{ request: typeof request; data: Record<string, SeriesSnapshot> }>();

  useEffect(() => {
    const { names, symbol, timeframe, from } = request;
    if (from === undefined) return;
    const releases = names.map(name => subscribeIndicatorSeries(
      getCustomIndicator(name)!.compatibility!.seriesFeed!, { symbol, timeframe, from },
      snapshot => setResult(previous => ({
        request,
        data: { ...(previous?.request === request && previous.data), [name]: snapshot },
      })),
    ));
    return () => releases.forEach(release => release());
  }, [request]);

  return result?.request === request ? result.data : undefined;
}
