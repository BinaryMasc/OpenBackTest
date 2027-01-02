import { useState, useCallback, useRef, useEffect } from 'react';

import type { Chart, Indicator } from 'klinecharts';
import { LineType } from 'klinecharts';
import type { IndicatorChanges, IndicatorInstance } from '../types/indicatorTypes';
import {
  CANDLE_PANE_ID,
  DEFAULT_INDICATOR_PARAMS,
  INDICATOR_DEFAULT_COLORS,
  INDICATOR_RANGE_GROUP_ID,
} from '../lib/chart/constants';
import {
  getAnchoredRangeLabel,
  getRangeOverlayForAnchoredIndicator,
  isAnchoredIndicator,
  patchOverlayExtendData,
  type AnchoredRangeData,
} from '../lib/chart/overlays';
import { OPEN_RANGE_END } from '../lib/chart/indicators/anchoredVWAP';
import { getRangePoints, useAnchoredRanges } from './useAnchoredRanges';
import { getCustomIndicator, getIndicatorEngineName } from '../lib/chart/customIndicators';
import type { IndicatorLevel } from '../services/indicatorLevels';
import { useIndicatorFeeds } from './useIndicatorFeeds';
import { useIndicatorSeries } from './useIndicatorSeries';
import { useOrderFlow } from './useOrderFlow';
import { resolveIndicatorSettings, supportsIndicator, type IndicatorContext } from '../lib/chart/indicatorDefinition';
import { averageFigures, PANE_OVERLAY_NAME, type PaneOverlayData } from '../lib/chart/indicators/paneOverlay';
import { hexToRgba, isOscillatorIndicator } from '../lib/chart/utils';
import { useProjectionMargin } from './useProjectionMargin';
import { TIMEFRAME_SECONDS, type Timeframe } from '../types';
import { getSymbolKey } from '../lib/symbols';
import { useChartStateStore } from '../store/useChartStateStore';

/**
 * Overlay indicators where each calcParam = one independent line.
 * Multiple instances are merged into a single klinecharts indicator
 * with combined calcParams and per-line styles.
 */
const MERGEABLE_OVERLAYS = new Set(['MA', 'EMA', 'SMA']);
let indicatorIdSequence = 0;

export interface AnchoredIndicatorRange {
  startTimestamp: number;
  endTimestamp: number;
  overlayId: string;
}

interface UseIndicatorsOptions {
  timeframe: Timeframe;
  chartId: string;
  chartReady: boolean;
  symbol: string;
  dataReady?: boolean;
  /** Timestamp of the first bar, in milliseconds. */
  firstBarTime?: number;
  context?: IndicatorContext;
  /** Runs after the user drags an anchored range to another [start, end]. */
  onRangeMoved?: (overlayId: string, before: [number, number], after: [number, number]) => void;
}

function selectedLevels(instance: IndicatorInstance, levels?: IndicatorLevel[]) {
  const matchesLevel = getCustomIndicator(instance.name)?.matchesLevel;
  return levels?.filter(level => (!level.visibleWhen || instance.settings?.[level.visibleWhen] === true)
    && (!matchesLevel || matchesLevel(level, instance.calcParams)));
}

function indicatorAppearance(instance: IndicatorInstance, timeframe: Timeframe) {
  const { color, opacity, settings } = instance;
  return {
    styles: { lines: [lineStyle(color, opacity)] },
    ...(settings && { extendData: { color, opacity, settings, ...(getCustomIndicator(instance.name)?.rightMargin && { timeframe }) } }),
  };
}

function lineStyle(color: string, opacity: number) {
  return { size: 2, style: LineType.Solid, smooth: false, dashedValue: [2, 2], color: hexToRgba(color, opacity) };
}

export function getRangeOverlayId(instance: Pick<IndicatorInstance, 'id' | 'rangeOverlayId'>): string {
  return instance.rangeOverlayId ?? `${instance.id}_range`;
}

/** Oscillators live in their own pane; every other indicator overlays the candles. */
function getIndicatorPane(instance: IndicatorInstance): string {
  return isOscillatorIndicator(instance.name) ? instance.paneId : CANDLE_PANE_ID;
}

/** Names an indicator's pane and draws its moving averages. Runs after every change to the indicator. */
function syncPaneOverlay(chart: Chart, instance: IndicatorInstance, visible: boolean, symbol: string): void {
  const pane = getIndicatorPane(instance);
  const source = chart.getIndicatorByPaneId?.(pane, getIndicatorEngineName(instance)) as Indicator<Record<string, unknown>> | null | undefined;
  if (!source) return;
  const describe = getCustomIndicator(instance.name)?.describeValues;
  const overlay = {
    name: PANE_OVERLAY_NAME,
    figures: averageFigures(instance.averages),
    styles: { lines: (instance.averages ?? []).map(({ color }) => lineStyle(color, instance.opacity)) },
    extendData: {
      source, instance, visible, describe: describe && (row => describe(row, symbol, instance)),
    } satisfies PaneOverlayData,
  };
  if (chart.getIndicatorByPaneId(pane, PANE_OVERLAY_NAME)) chart.overrideIndicator(overlay, pane);
  else chart.createIndicator(overlay, true, { id: pane });
}

function removeIndicatorInstances(chart: Chart, instances: IndicatorInstance[]): void {
  const removed = new Set<string>();
  instances.forEach(instance => {
    if (isAnchoredIndicator(instance.name)) {
      chart.removeOverlay({ id: getRangeOverlayId(instance) });
    }
    const engineName = getIndicatorEngineName(instance);
    const key = `${instance.paneId}:${engineName}`;
    if (removed.has(key)) return;
    removed.add(key);
    if (isOscillatorIndicator(instance.name)) chart.removeIndicator(instance.paneId, PANE_OVERLAY_NAME);
    chart.removeIndicator(instance.paneId, engineName);
  });
}

function getAnchorTimestamps(instance: IndicatorInstance): [number, number] | null {
  const { anchorStartTimestamp: start, anchorEndTimestamp: end } = instance;
  if (Number.isFinite(start) && Number.isFinite(end)) {
    return [Math.min(start!, end!), Math.max(start!, end!)];
  }
  // Older sessions stored the range in the first two calcParams.
  if (isAnchoredIndicator(instance.name) && instance.calcParams.length >= 2) {
    const first = Number(instance.calcParams[0]);
    const second = Number(instance.calcParams[1]);
    if (Number.isFinite(first) && Number.isFinite(second)) return [Math.min(first, second), Math.max(first, second)];
  }
  return null;
}

/** Whether an anchored range follows the latest bar, or null for indicators without a stored range. */
export function isRangeExtended(instance: IndicatorInstance): boolean | null {
  const range = isAnchoredIndicator(instance.name) ? getAnchorTimestamps(instance) : null;
  return range && range[1] === OPEN_RANGE_END;
}

/** AVP keeps its three visual parameters after the range. */
function rangeCalcParams(instance: IndicatorInstance, start: number, end: number): number[] {
  return [start, end, ...(instance.name === 'AVP' ? instance.calcParams.slice(-3) : [])];
}

function initialCalcParams(name: string, range?: AnchoredIndicatorRange): number[] {
  if (range) {
    return [range.startTimestamp, range.endTimestamp, ...(DEFAULT_INDICATOR_PARAMS[name] ?? [])];
  }
  // Each mergeable instance contributes a single period.
  if (MERGEABLE_OVERLAYS.has(name)) return [DEFAULT_INDICATOR_PARAMS[name]?.[0] ?? 14];
  return [...(DEFAULT_INDICATOR_PARAMS[name] || [])];
}

export function useIndicators(
  chartRef: React.RefObject<Chart | null>,
  {
    chartId = 'chart-1',
    timeframe = '1m',
    chartReady = true,
    symbol = '',
    dataReady = true,
    firstBarTime,
    context,
    onRangeMoved,
  }: Partial<UseIndicatorsOptions> = {}
) {
  const [instances, setInstances] = useState<IndicatorInstance[]>([]);
  const [editingInstanceId, setEditingInstanceId] = useState<string | null>(null);
  const colorIndexRef = useRef(0);
  // Always the latest list, so chart callbacks never act on a stale render.
  const instancesRef = useRef<IndicatorInstance[]>([]);
  // Removed anchored indicators by range overlay, so undo brings back their settings.
  const removedRangesRef = useRef(new Map<string, IndicatorInstance>());
  const [hydratedKey, setHydratedKey] = useState<string | null>(null);

  const persistenceKey = `${getSymbolKey(symbol)}:${chartId}`;

  const commit = useCallback((next: IndicatorInstance[]) => {
    instancesRef.current = next;
    setInstances(next);
  }, []);

  const nextColor = useCallback(() => {
    const color = INDICATOR_DEFAULT_COLORS[colorIndexRef.current % INDICATOR_DEFAULT_COLORS.length];
    colorIndexRef.current += 1;
    return color;
  }, []);

  /**
   * Sync all mergeable overlay instances of a given type to a single
   * klinecharts indicator with combined calcParams + per-line styles.
   */
  const syncMergedOverlay = useCallback((chart: Chart, name: string, allInstances: IndicatorInstance[]) => {
    const visible = allInstances.filter(i => i.name === name && i.paneId === CANDLE_PANE_ID && i.visible);
    chart.removeIndicator(CANDLE_PANE_ID, name);
    if (visible.length === 0) return;

    chart.createIndicator({ name, calcParams: visible.flatMap(inst => inst.calcParams) }, true, { id: CANDLE_PANE_ID });
    chart.overrideIndicator(
      { name, styles: { lines: visible.flatMap(inst => inst.calcParams.map(() => lineStyle(inst.color, inst.opacity))) } },
      CANDLE_PANE_ID,
    );
  }, []);

  const findRangeInstance = useCallback((overlayId: string) => instancesRef.current.find(item =>
    isAnchoredIndicator(item.name) && getRangeOverlayId(item) === overlayId,
  ), []);

  /** Shows a range on the chart without saving it. */
  const previewAnchoredRange = useCallback((overlayId: string, start: number, end: number) => {
    const chart = chartRef.current;
    const instance = findRangeInstance(overlayId);
    if (!chart || !instance) return;
    chart.overrideIndicator(
      { name: getIndicatorEngineName(instance), calcParams: rangeCalcParams(instance, start, end) }, CANDLE_PANE_ID,
    );
    const overlay = chart.getOverlayById?.(overlayId);
    if (!overlay || chart.getDataList().length === 0) return;
    chart.overrideOverlay({
      id: overlayId,
      points: getRangePoints(chart, [start, end]),
      extendData: { ...(overlay.extendData as AnchoredRangeData), openEnd: end === OPEN_RANGE_END },
    });
  }, [chartRef, findRangeInstance]);

  const updateAnchoredRange = useCallback(
    (overlayId: string, startTimestamp: number, endTimestamp: number) => {
      if (!Number.isFinite(startTimestamp) || !Number.isFinite(endTimestamp)) return;
      const instance = findRangeInstance(overlayId);
      if (!chartRef.current || !instance) return;

      const start = Math.min(startTimestamp, endTimestamp);
      const end = Math.max(startTimestamp, endTimestamp);
      const calcParams = rangeCalcParams(instance, start, end);
      commit(instancesRef.current.map(item => item.id === instance.id
        ? { ...item, calcParams, anchorStartTimestamp: start, anchorEndTimestamp: end }
        : item));
      previewAnchoredRange(overlayId, start, end);
    },
    [chartRef, commit, findRangeInstance, previewAnchoredRange],
  );

  /** Lets a range follow the latest bar, or fixes its end at the bar that is latest now. */
  const setRangeExtended = useCallback((id: string, extended: boolean) => {
    const instance = instancesRef.current.find(item => item.id === id);
    const range = instance && getAnchorTimestamps(instance);
    const latest = chartRef.current?.getDataList().at(-1)?.timestamp;
    if (!instance || !range || latest === undefined) return;
    updateAnchoredRange(getRangeOverlayId(instance), range[0], extended ? OPEN_RANGE_END : Math.max(range[0], latest));
  }, [chartRef, updateAnchoredRange]);

  const editingInstance = instances.find(i => i.id === editingInstanceId) ?? null;
  const { createRangeHandlers, selectedRangeRef } = useAnchoredRanges({
    chartRef,
    getRange: overlayId => {
      const instance = findRangeInstance(overlayId);
      return instance ? getAnchorTimestamps(instance) : null;
    },
    onPreview: previewAnchoredRange,
    onCommit: (overlayId, start, end) => {
      const instance = findRangeInstance(overlayId);
      const before = instance && getAnchorTimestamps(instance);
      updateAnchoredRange(overlayId, start, end);
      if (before) onRangeMoved?.(overlayId, before, [start, end]);
    },
    onEdit: overlayId => setEditingInstanceId(findRangeInstance(overlayId)?.id ?? null),
    editingOverlayId: editingInstance && isAnchoredIndicator(editingInstance.name)
      ? getRangeOverlayId(editingInstance) : null,
  });

  /** Appearance and events of a range overlay, for new and restored indicators alike. */
  const rangeOverlayConfig = useCallback((chart: Chart, instance: IndicatorInstance, range: [number, number]) => ({
    id: getRangeOverlayId(instance),
    visible: instance.visible,
    extendData: {
      label: isAnchoredIndicator(instance.name) ? getAnchoredRangeLabel(instance.name) : instance.name,
      color: instance.color,
      openEnd: range[1] === OPEN_RANGE_END,
    } satisfies AnchoredRangeData,
    ...createRangeHandlers(chart),
  }), [createRangeHandlers]);

  const restoreRangeOverlay = useCallback((chart: Chart, instance: IndicatorInstance) => {
    const name = getRangeOverlayForAnchoredIndicator(instance.name);
    const range = getAnchorTimestamps(instance);
    if (!name || !range || typeof chart.getDataList !== 'function' || chart.getDataList().length === 0) return;
    chart.createOverlay({
      name,
      groupId: INDICATOR_RANGE_GROUP_ID,
      points: getRangePoints(chart, range),
      ...rangeOverlayConfig(chart, instance, range),
    }, CANDLE_PANE_ID);
  }, [rangeOverlayConfig]);

  const restoreInstances = useCallback((chart: Chart, restored: IndicatorInstance[]) => {
    restored.forEach(instance => {
      if (MERGEABLE_OVERLAYS.has(instance.name)) return;
      const isOscillator = isOscillatorIndicator(instance.name);
      const engineName = getIndicatorEngineName(instance);
      const pane = getIndicatorPane(instance);
      chart.createIndicator(
        { name: engineName, calcParams: instance.calcParams, visible: instance.visible, ...indicatorAppearance(instance, timeframe) },
        !isOscillator,
        { id: pane },
      );
      if (isAnchoredIndicator(instance.name)) {
        restoreRangeOverlay(chart, instance);
      }
    });

    MERGEABLE_OVERLAYS.forEach(name => syncMergedOverlay(chart, name, restored));
  }, [restoreRangeOverlay, syncMergedOverlay, timeframe]);

  // Restore the chart-specific indicators after the chart instance is ready.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !chartReady || !dataReady || hydratedKey === persistenceKey) return;

    removeIndicatorInstances(chart, instancesRef.current);
    removedRangesRef.current.clear();
    const restored = useChartStateStore.getState().getIndicators(chartId, symbol)
      .map(saved => {
        // Charts saved before the stop-only feed used the book indicator name and colors.
        const instance = saved.name === 'Book Liquidity'
          ? { ...saved, name: 'Stop Liquidity', settings: { sellColor: saved.settings?.askColor ?? '#fb7185' } }
          : saved;
        const calcParams = instance.name === 'Stop Liquidity' && instance.calcParams.length === 0
          ? initialCalcParams(instance.name) : instance.calcParams;
        return resolveIndicatorSettings({ ...instance, calcParams }, getCustomIndicator(instance.name));
      });
    commit(restored);
    colorIndexRef.current = restored.length;
    setEditingInstanceId(null);
    restoreInstances(chart, restored);
    setHydratedKey(persistenceKey);
  }, [chartId, chartReady, chartRef, commit, dataReady, hydratedKey, persistenceKey, restoreInstances, symbol]);

  useEffect(() => {
    // Never let a render from before hydration overwrite the saved indicators.
    if (instances !== instancesRef.current || hydratedKey !== persistenceKey) return;
    useChartStateStore.getState().saveIndicators(chartId, instances, symbol);
  }, [chartId, hydratedKey, instances, persistenceKey, symbol]);

  /** Add a new indicator instance */
  const addIndicator = useCallback(
    (name: string, range?: AnchoredIndicatorRange) => {
      const chart = chartRef.current;
      if (!chart || !supportsIndicator(getCustomIndicator(name), context)) return;
      const isAnchored = isAnchoredIndicator(name);
      if (isAnchored && !range) return;

      const uniqueId = `${name.toLowerCase()}_${Date.now()}_${indicatorIdSequence++}`;
      const definition = getCustomIndicator(name);
      const removed = range && removedRangesRef.current.get(range.overlayId);
      const color = removed?.color ?? definition?.defaultColor ?? nextColor();
      const calcParams = removed
        ? rangeCalcParams(removed, range.startTimestamp, range.endTimestamp)
        : initialCalcParams(name, isAnchored ? range : undefined);
      const isMergeable = MERGEABLE_OVERLAYS.has(name);
      const instance = resolveIndicatorSettings({
        id: uniqueId,
        name,
        calcParams,
        color,
        opacity: removed?.opacity ?? definition?.defaultOpacity ?? 1,
        visible: true,
        paneId: CANDLE_PANE_ID,
        rangeOverlayId: range?.overlayId,
        anchorStartTimestamp: range?.startTimestamp,
        anchorEndTimestamp: range?.endTimestamp,
      }, definition);

      if (!isMergeable) {
        const isOscillator = isOscillatorIndicator(name);
        const paneId = isOscillator ? uniqueId : CANDLE_PANE_ID;
        const createdPane = chart.createIndicator(
          { name: getIndicatorEngineName(instance), calcParams, ...indicatorAppearance(instance, timeframe) },
          !isOscillator,
          { id: paneId },
        );
        if (isOscillator) instance.paneId = createdPane ?? paneId;
      }

      const next = [...instancesRef.current, instance];
      commit(next);
      if (!removed) setEditingInstanceId(uniqueId);

      if (isMergeable) syncMergedOverlay(chart, name, next);
      if (range && isAnchored) {
        const timestamps: [number, number] = [range.startTimestamp, range.endTimestamp];
        chart.overrideOverlay({
          ...rangeOverlayConfig(chart, instance, timestamps),
          ...(chart.getDataList().length > 0 && { points: getRangePoints(chart, timestamps) }),
        });
      }
      return instance;
    },
    [chartRef, commit, context, nextColor, rangeOverlayConfig, syncMergedOverlay, timeframe],
  );

  /** Remove an indicator instance and, for anchored indicators, its range overlay. */
  const removeIndicator = useCallback(
    (id: string) => {
      const chart = chartRef.current;
      if (!chart) return;
      const instance = instancesRef.current.find(i => i.id === id);
      if (!instance) return;

      const next = instancesRef.current.filter(i => i.id !== id);
      if (MERGEABLE_OVERLAYS.has(instance.name)) {
        syncMergedOverlay(chart, instance.name, next);
      } else {
        if (isOscillatorIndicator(instance.name)) chart.removeIndicator(instance.paneId, PANE_OVERLAY_NAME);
        chart.removeIndicator(getIndicatorPane(instance), getIndicatorEngineName(instance));
      }
      if (isAnchoredIndicator(instance.name)) {
        chart.removeOverlay({ id: getRangeOverlayId(instance) });
        removedRangesRef.current.set(getRangeOverlayId(instance), instance);
      }

      commit(next);
      setEditingInstanceId(current => (current === id ? null : current));
    },
    [chartRef, commit, syncMergedOverlay],
  );

  /** Update calculation parameters or colors of an indicator instance */
  const updateInstance = useCallback(
    (id: string, changes: IndicatorChanges) => {
      const chart = chartRef.current;
      if (!chart) return;

      const next = instancesRef.current.map(inst => inst.id === id ? {
        ...inst,
        ...changes,
        ...(changes.settings && { settings: { ...inst.settings, ...changes.settings } }),
      } : inst);
      commit(next);
      const updated = next.find(i => i.id === id);
      if (!updated) return;

      const colorChanged = changes.color !== undefined || changes.opacity !== undefined;
      if (MERGEABLE_OVERLAYS.has(updated.name)) {
        syncMergedOverlay(chart, updated.name, next);
      } else {
        const engineName = getIndicatorEngineName(updated);
        const pane = getIndicatorPane(updated);
        if (changes.calcParams) {
          chart.overrideIndicator({ name: engineName, calcParams: updated.calcParams }, pane);
        }
        if (colorChanged || changes.settings !== undefined) {
          chart.overrideIndicator({ name: engineName, ...indicatorAppearance(updated, timeframe) }, pane);
        }
      }
      if (isAnchoredIndicator(updated.name) && colorChanged) {
        const overlay = chart.getOverlayById(getRangeOverlayId(updated));
        if (overlay) patchOverlayExtendData(chart, overlay, { color: updated.color });
      }
    },
    [chartRef, commit, syncMergedOverlay, timeframe],
  );

  /** Toggle visibility of an indicator instance */
  const toggleVisibility = useCallback(
    (id: string) => {
      const chart = chartRef.current;
      if (!chart) return;
      const instance = instancesRef.current.find(i => i.id === id);
      if (!instance) return;

      const visible = !instance.visible;
      const next = instancesRef.current.map(i => (i.id === id ? { ...i, visible } : i));
      commit(next);

      if (MERGEABLE_OVERLAYS.has(instance.name)) {
        syncMergedOverlay(chart, instance.name, next);
      } else {
        chart.overrideIndicator({
          name: getIndicatorEngineName(instance), visible,
          ...(getCustomIndicator(instance.name)?.rightMargin && indicatorAppearance(instance, timeframe)),
        }, getIndicatorPane(instance));
      }
      if (isAnchoredIndicator(instance.name)) {
        chart.overrideOverlay({ id: getRangeOverlayId(instance), visible });
      }
    },
    [chartRef, commit, syncMergedOverlay, timeframe],
  );

  // Projection settings depend on the chart interval even when the symbol stays the same.
  useEffect(() => {
    for (const instance of instancesRef.current) {
      if (getCustomIndicator(instance.name)?.rightMargin) {
        chartRef.current?.overrideIndicator({
          name: getIndicatorEngineName(instance), ...indicatorAppearance(instance, timeframe),
        }, CANDLE_PANE_ID);
      }
    }
  }, [chartRef, timeframe]);

  // A saved indicator keeps its settings while its feed is unavailable. Only fetch
  // for instances hydrated for the current chart, and keep snapshots out of persistence.
  const activeContext = chartReady && dataReady && hydratedKey === persistenceKey ? context : undefined;
  const snapshots = useIndicatorFeeds(instances, activeContext);
  const series = useIndicatorSeries(instances, activeContext, timeframe, firstBarTime);
  const orderFlow = useOrderFlow(chartRef, instances, activeContext);
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || instances !== instancesRef.current) return;
    for (const instance of instances) {
      const definition = getCustomIndicator(instance.name);
      if (!definition?.compatibility) continue;
      const visible = instance.visible && supportsIndicator(definition, activeContext);
      const snapshot = visible ? snapshots?.[instance.name] : undefined;
      chart.overrideIndicator({
        name: getIndicatorEngineName(instance), visible,
        ...(definition.compatibility.levelFeed && { extendData: {
          color: instance.color, opacity: instance.opacity, settings: instance.settings,
          levels: selectedLevels(instance, snapshot?.levels) ?? [],
          heatmap: snapshot?.heatmap,
        } }),
        ...(definition.compatibility.seriesFeed && { extendData: {
          color: instance.color, opacity: instance.opacity, settings: instance.settings,
          points: visible ? series?.[instance.name]?.points : undefined,
          intervalMs: TIMEFRAME_SECONDS[timeframe] * 1000,
        } }),
        ...(definition.compatibility.orderFlow && { extendData: {
          color: instance.color, opacity: instance.opacity, settings: instance.settings,
          book: visible ? orderFlow?.book : undefined,
        } }),
      }, getIndicatorPane(instance));
    }
  }, [activeContext, chartRef, instances, orderFlow?.book, series, snapshots, timeframe]);

  // Declared after the effect above, so averages read the indicator's latest data.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || instances !== instancesRef.current) return;
    for (const instance of instances) {
      if (!isOscillatorIndicator(instance.name)) continue;
      const visible = instance.visible && supportsIndicator(getCustomIndicator(instance.name), activeContext);
      syncPaneOverlay(chart, instance, visible, symbol);
    }
  }, [activeContext, chartRef, instances, series, symbol, timeframe]);

  useProjectionMargin(chartRef, instances, timeframe);

  return {
    instances,
    snapshots,
    series,
    orderFlow,
    levelsFor: (instance: IndicatorInstance) => selectedLevels(instance, snapshots?.[instance.name]?.levels),
    addIndicator,
    removeIndicator,
    updateInstance,
    updateAnchoredRange,
    setRangeExtended,
    selectedRangeRef,
    toggleVisibility,
    editingInstance,
    editingLevels: editingInstance ? selectedLevels(editingInstance, snapshots?.[editingInstance.name]?.levels) : undefined,
    setEditingInstanceId,
  };
}
