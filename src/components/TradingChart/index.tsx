import { useMemo, useState, useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import type { Overlay, Point } from 'klinecharts';
import { useBacktestStore } from '../../store/useBacktestStore';
import { useChart } from '../../hooks/useChart';
import { useDrawingTools } from '../../hooks/useDrawingTools';
import { useDrawingPersistence, type DrawingHandlers } from '../../hooks/useDrawingPersistence';
import { useUndoRedo } from '../../hooks/useUndoRedo';
import { getRangeOverlayId, isRangeExtended, useIndicators } from '../../hooks/useIndicators';
import { isActiveChart, releaseActiveChart, setActiveChart } from '../../lib/chart/activeChart';
import { CANDLE_PANE_ID, DRAWING_GROUP_ID } from '../../lib/chart/constants';
import { copyDrawing, createPastedDrawing } from '../../lib/chart/drawingClipboard';
import { selectOverlay } from '../../lib/chart/overlaySelection';
import { ChartContainer } from './ChartContainer';
import { DrawingToolbar } from './DrawingToolbar';
import { IndicatorProperties } from './IndicatorProperties';
import { IndicatorLegend } from './IndicatorLegend';
import { OverlayEditor } from './OverlayEditor';
import { PencilOptions } from './PencilOptions';
import { useTradeOverlays } from '../../hooks/useTradeOverlays';
import { useDaySeparators } from '../../hooks/useDaySeparators';
import { SymbolLegend } from './SymbolLegend';
import { ContextMenu } from './ContextMenu';
import { useTradeStore } from '../../store/useTradeStore';
import { useExecutionStore } from '../../store/useExecutionStore';
import { useMarketDataStore } from '../../store/useMarketDataStore';
import { BinanceService } from '../../services/providers/binance';
import { useContextMenu } from '../../hooks/useContextMenu';
import { CandleStyleEditor } from './CandleStyleEditor';
import { useChartStyleStore } from '../../store/useChartStyleStore';
import { TIMEFRAME_SECONDS, type Timeframe } from '../../types';
import { EMPTY_SERIES, getNativeSeries, getVisibleSeries } from '../../utils/series';
import type { ExecutionPosition } from '../../services/execution';
import {
  getAnchoredIndicatorForRangeOverlay,
  getOverlayTimestampRange,
  getRangeOverlayForAnchoredIndicator,
  isAnchoredIndicator,
  isAnchoredRangeOverlay,
} from '../../lib/chart/overlays';
import { supportsIndicator } from '../../lib/chart/indicatorDefinition';
import { getCustomIndicator } from '../../lib/chart/customIndicators';
import { getProviderSymbolKey, sameSymbol } from '../../lib/symbols';
import type { IndicatorInstance } from '../../types/indicatorTypes';

interface TradingChartProps {
  id: string;
  timeframe: Timeframe;
  isFirstChart?: boolean;
}

function isLinkedRangeOverlay(instance: IndicatorInstance, overlayId: string): boolean {
  return getRangeOverlayId(instance) === overlayId;
}

const NON_TEXT_INPUTS = new Set(['button', 'checkbox', 'color', 'file', 'radio', 'range', 'reset', 'submit']);

/** Whether an element edits text, and so has its own undo, copy and paste. */
function isTextField(target: EventTarget | null): target is HTMLElement {
  if (target instanceof HTMLInputElement) return !NON_TEXT_INPUTS.has(target.type);
  return target instanceof HTMLTextAreaElement || (target instanceof HTMLElement && target.isContentEditable);
}

export function TradingChart({ id, timeframe, isFirstChart }: TradingChartProps) {
  const rawData = useBacktestStore(state => state.rawData);
  const currentIndex = useBacktestStore(state => state.currentIndex);
  const mode = useBacktestStore(state => state.mode);
  const symbol = useBacktestStore(state => state.symbol);
  const marketDataConnected = useMarketDataStore(state => state.isConnected);
  const marketDataLoading = useMarketDataStore(state => state.isLoading);
  const marketDataSourceId = useMarketDataStore(state => state.sourceId);
  const marketDataConnectionLost = useMarketDataStore(state => state.isConnectionLost);
  const marketDataIsStale = useMarketDataStore(state => state.isDataStale);
  const marketDataSymbol = useMarketDataStore(state => state.symbol);
  const assetType = useMarketDataStore(state => state.symbols.find(item => item.symbol === symbol)?.assetType);
  const refreshMarketData = useMarketDataStore(state => state.setSymbol);
  const binanceHistory = useMarketDataStore(state => state.binanceHistory[timeframe]);
  const reloadBinanceHistory = useMarketDataStore(state => state.reloadBinanceHistory);
  const accountState = useExecutionStore(state => state.accountState);
  const placeOrder = useExecutionStore(state => state.placeOrder);
  const setProtection = useExecutionStore(state => state.connection?.setProtection ? state.setProtection : undefined);
  const requestConfirmation = useExecutionStore(state => state.requestConfirmation);
  const askForConfirmations = useExecutionStore(state => state.askForConfirmations);

  const isEditorOpen = useChartStyleStore(state => state.isEditorOpen);
  const setEditorOpen = useChartStyleStore(state => state.setEditorOpen);


  const isBinanceChart = marketDataConnected && marketDataSourceId === BinanceService.id && symbol === marketDataSymbol;
  const usesNativeHistory = isBinanceChart && timeframe !== '1m';
  const candles = usesNativeHistory ? binanceHistory?.candles : rawData;
  const cursor = usesNativeHistory ? undefined : currentIndex;
  const series = useMemo(() => {
    if (!candles) return EMPTY_SERIES;
    return cursor === undefined ? getNativeSeries(candles) : getVisibleSeries(candles, timeframe, cursor);
  }, [candles, cursor, timeframe]);

  const { chartRef, containerRef, isReady: chartReady } = useChart({
    containerId: id, symbol, series, timeframe, preserveHistoryView: isBinanceChart
  });
  const isLiveDataLoading = (isBinanceChart ? binanceHistory?.isLoading ?? marketDataLoading : marketDataLoading)
    && marketDataSourceId !== null;
  const rithmicWarning = marketDataSourceId === 'rithmic'
    ? marketDataConnectionLost
      ? 'Rithmic connection lost'
      : marketDataIsStale
        ? 'No Rithmic market data received recently'
        : undefined
    : undefined;
  const connectionWarning = isBinanceChart ? binanceHistory?.error ?? undefined : rithmicWarning;

  const [selectedOverlay, setSelectedOverlay] = useState<Overlay | null>(null);

  const position = useTradeStore(state => state.position);
  const setTakeProfit = useTradeStore(state => state.setTakeProfit);
  const setStopLoss = useTradeStore(state => state.setStopLoss);
  
  const currentPrice = rawData[currentIndex]?.close || 0;
  const handleFitChart = useCallback(() => {
    chartRef.current?.scrollToRealTime(200);
    chartRef.current?.resize();
  }, [chartRef]);

  const handleRefreshData = useCallback(() => {
    if (isBinanceChart) {
      void reloadBinanceHistory(timeframe);
      return;
    }
    if (mode === 'live' && marketDataSymbol) {
      void refreshMarketData(marketDataSymbol);
      return;
    }
    const chart = chartRef.current;
    if (chart) chart.applyNewData(chart.getDataList());
  }, [chartRef, isBinanceChart, reloadBinanceHistory, timeframe, mode, marketDataSymbol, refreshMarketData]);

  const livePosition: ExecutionPosition | null = mode === 'live'
    ? accountState?.positions.find(item => sameSymbol(item.symbol, symbol) && item.quantity > 0) || null
    : null;

  const { contextMenu, setContextMenu, handleContextMenu, contextMenuGroups } = useContextMenu({
    chartRef,
    containerRef,
    position,
    mode,
    symbol,
    livePosition,
    currentPrice,
    setTakeProfit,
    setStopLoss,
    placeOrder,
    setProtection,
    requestConfirmation,
    askForConfirmations
  });

  const { undo, redo, recordAdd, recordRemove, recordMove, clearHistory, canUndo, canRedo } = useUndoRedo();

  const handleOverlaySelected = useCallback((overlay: Overlay | null) => {
    setSelectedOverlay(overlay);
  }, []);
  const closeOverlayEditor = useCallback(() => setSelectedOverlay(null), []);

  const chartSource = marketDataConnected && symbol === marketDataSymbol ? marketDataSourceId : null;
  const liveEdge = !!chartSource && !marketDataConnectionLost && !marketDataIsStale && !isLiveDataLoading
    && series.count > 0 && currentIndex >= 0 && currentIndex === rawData.length - 1;
  const indicatorContext = useMemo(() => ({
    symbol, sourceId: chartSource, assetType, liveEdge,
  }), [symbol, chartSource, assetType, liveEdge]);

  const handleRangeMoved = useCallback((overlayId: string, before: [number, number], after: [number, number]) => {
    const toPoints = (range: [number, number]) => range.map(timestamp => ({ timestamp }));
    recordMove(overlayId, toPoints(before), toPoints(after));
  }, [recordMove]);

  const indicators = useIndicators(chartRef, {
    chartId: id,
    context: indicatorContext,
    timeframe,
    chartReady,
    symbol,
    dataReady: series.count > 0,
    firstBarTime: series.bars[0]?.timestamp,
    onRangeMoved: handleRangeMoved,
  });
  useTradeOverlays(chartRef, chartReady, series.bars);
  useDaySeparators(chartRef, chartReady);
  const { addIndicator, removeIndicator, updateAnchoredRange, selectedRangeRef, instances: indicatorInstances, editingInstance } = indicators;

  const drawingHandlersRef = useRef<(() => DrawingHandlers) | null>(null);
  const handleDrawingsRestored = useCallback(() => {
    clearHistory();
    setSelectedOverlay(null);
  }, [clearHistory]);
  const { trackDrawing, saveDrawings } = useDrawingPersistence({
    chartRef,
    chartReady,
    dataReady: series.count > 0,
    chartId: id,
    storageKey: symbol.trim() ? getProviderSymbolKey(chartSource, symbol) : null,
    timeframe,
    handlersRef: drawingHandlersRef,
    onRestored: handleDrawingsRestored,
  });

  /** Creates the anchored indicator that a range overlay drives, if any. */
  const attachAnchoredIndicator = useCallback((overlay: Overlay): boolean => {
    const anchoredIndicator = getAnchoredIndicatorForRangeOverlay(overlay.name);
    const range = getOverlayTimestampRange(overlay);
    if (!anchoredIndicator || !range) return false;
    addIndicator(anchoredIndicator, {
      startTimestamp: range[0],
      endTimestamp: range[1],
      overlayId: overlay.id,
    });
    return true;
  }, [addIndicator]);

  /** Removes the anchored indicator linked to a range overlay, if any. */
  const detachAnchoredIndicator = useCallback((overlayId: string) => {
    const linkedIndicator = indicatorInstances.find(instance => isLinkedRangeOverlay(instance, overlayId));
    if (linkedIndicator) removeIndicator(linkedIndicator.id);
  }, [indicatorInstances, removeIndicator]);

  const handleOverlayCreated = useCallback((overlay: Overlay) => {
    if (!attachAnchoredIndicator(overlay)) {
      trackDrawing(overlay.id);
      saveDrawings();
    }
    recordAdd(overlay);
  }, [attachAnchoredIndicator, recordAdd, saveDrawings, trackDrawing]);

  const handleOverlayMoved = useCallback((overlay: Overlay, previousPoints: Partial<Point>[]) => {
    recordMove(overlay.id, previousPoints, overlay.points);
  }, [recordMove]);

  const { activeTool, handleToolClick, cancelDrawing, selectedForDeleteRef, createDrawingHandlers } = useDrawingTools({
    chartRef,
    containerRef,
    onOverlayCreated: handleOverlayCreated,
    onOverlayChanged: saveDrawings,
    onOverlayMoved: handleOverlayMoved,
    onOverlaySelected: handleOverlaySelected,
  });
  // Layout effects run before the persistence hook restores drawings.
  useLayoutEffect(() => {
    drawingHandlersRef.current = createDrawingHandlers;
  }, [createDrawingHandlers]);

  const pendingRangeIndicator = activeTool ? getAnchoredIndicatorForRangeOverlay(activeTool) : null;

  const handleAddIndicator = useCallback((name: string) => {
    const rangeOverlay = getRangeOverlayForAnchoredIndicator(name);
    if (rangeOverlay) {
      // Picking the indicator again while its range is pending keeps the tool on.
      if (activeTool !== rangeOverlay) handleToolClick(rangeOverlay);
      return;
    }
    indicators.addIndicator(name);
  }, [activeTool, handleToolClick, indicators]);

  const removeOverlayAndLinkedIndicator = useCallback((overlay: Overlay) => {
    const linkedIndicator = indicatorInstances.find(instance => isLinkedRangeOverlay(instance, overlay.id));
    if (linkedIndicator) {
      // Removing the indicator also removes its range overlay.
      removeIndicator(linkedIndicator.id);
      return;
    }
    chartRef.current?.removeOverlay({ id: overlay.id });
    saveDrawings();
  }, [chartRef, indicatorInstances, removeIndicator, saveDrawings]);

  const clearOverlays = useCallback(() => {
    chartRef.current?.removeOverlay({ groupId: DRAWING_GROUP_ID });
    saveDrawings();
    cancelDrawing();
    setSelectedOverlay(null);
  }, [cancelDrawing, chartRef, saveDrawings]);

  const handleOverlayRemove = useCallback(() => {
    const chart = chartRef.current;
    if (!selectedOverlay || !chart) return;
    const overlay = chart.getOverlayById(selectedOverlay.id);
    if (overlay) {
      recordRemove(overlay);
      removeOverlayAndLinkedIndicator(overlay);
    }
    setSelectedOverlay(null);
  }, [selectedOverlay, chartRef, recordRemove, removeOverlayAndLinkedIndicator]);

  /** Re-adds an overlay that undo or redo recreated. */
  const restoreOverlay = useCallback((overlay: Overlay) => {
    if (attachAnchoredIndicator(overlay)) return;
    trackDrawing(overlay.id);
    if (chartRef.current) selectOverlay(chartRef.current, overlay);
  }, [attachAnchoredIndicator, chartRef, trackDrawing]);

  /** Puts an overlay where undo or redo needs it. */
  const moveOverlay = useCallback((overlayId: string, points: Partial<Point>[]) => {
    const chart = chartRef.current;
    const overlay = chart?.getOverlayById(overlayId);
    if (!chart || !overlay) return;
    if (!isAnchoredRangeOverlay(overlay.name)) {
      chart.overrideOverlay({ id: overlayId, points });
      return;
    }
    const [start, end] = points;
    if (start?.timestamp !== undefined && end?.timestamp !== undefined) {
      updateAnchoredRange(overlayId, start.timestamp, end.timestamp);
    }
  }, [chartRef, updateAnchoredRange]);

  const handleUndo = useCallback(() => {
    undo(chartRef.current, overlayId => {
      setSelectedOverlay(prev => (prev?.id === overlayId ? null : prev));
      detachAnchoredIndicator(overlayId);
    }, restoreOverlay, moveOverlay);
    saveDrawings();
  }, [undo, chartRef, detachAnchoredIndicator, moveOverlay, restoreOverlay, saveDrawings]);

  const handleRedo = useCallback(() => {
    redo(chartRef.current, overlay => {
      if (!isAnchoredRangeOverlay(overlay.name)) setSelectedOverlay(overlay);
      restoreOverlay(overlay);
    }, detachAnchoredIndicator, moveOverlay);
    saveDrawings();
  }, [redo, chartRef, restoreOverlay, detachAnchoredIndicator, moveOverlay, saveDrawings]);

  const intervalMs = TIMEFRAME_SECONDS[timeframe] * 1000;

  const copySelectedDrawing = useCallback((): boolean => {
    const chart = chartRef.current;
    const overlay = selectedForDeleteRef.current ? chart?.getOverlayById(selectedForDeleteRef.current) : null;
    return !!chart && !!overlay && copyDrawing(chart, overlay, intervalMs);
  }, [chartRef, intervalMs, selectedForDeleteRef]);

  const pasteDrawing = useCallback((): boolean => {
    const chart = chartRef.current;
    const config = chart && createPastedDrawing(chart, intervalMs);
    if (!config) return false;
    const pastedId = chart.createOverlay({ ...config, ...createDrawingHandlers() }, CANDLE_PANE_ID);
    const overlay = typeof pastedId === 'string' ? chart.getOverlayById(pastedId) : null;
    if (!overlay) return false;
    handleOverlayCreated(overlay);
    selectOverlay(chart, overlay);
    // The next paste continues from this copy instead of landing on top of it.
    copyDrawing(chart, overlay, intervalMs);
    return true;
  }, [chartRef, createDrawingHandlers, handleOverlayCreated, intervalMs]);

  const deleteSelectedOverlay = useCallback(() => {
    const chart = chartRef.current;
    const editedRange = editingInstance && isAnchoredIndicator(editingInstance.name) ? getRangeOverlayId(editingInstance) : null;
    const idToDelete = selectedForDeleteRef.current ?? selectedRangeRef.current ?? editedRange;
    if (!chart || !idToDelete) return;
    const overlay = chart.getOverlayById(idToDelete);
    if (!overlay) return;
    recordRemove(overlay);
    removeOverlayAndLinkedIndicator(overlay);
    selectedForDeleteRef.current = null;
    setSelectedOverlay(prev => (prev?.id === idToDelete ? null : prev));
  }, [chartRef, editingInstance, selectedForDeleteRef, selectedRangeRef, recordRemove, removeOverlayAndLinkedIndicator]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isMod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (e.ctrlKey && e.shiftKey && (e.key === 'Shift' || e.key === 'Control')) {
        handleToolClick('measurement');
      } else if (isMod && ['z', 'y', 'c', 'v'].includes(key)) {
        // Holding Ctrl+Shift for this shortcut has just turned the measure tool on.
        if (key === 'z' && e.shiftKey) cancelDrawing();
        if (e.altKey || isTextField(e.target) || !isActiveChart(id, !!isFirstChart)) return;
        if (key === 'z' && !e.shiftKey) {
          e.preventDefault();
          handleUndo();
        } else if (key === 'z' || key === 'y') {
          e.preventDefault();
          handleRedo();
        } else if (e.shiftKey) {
          return;
        } else if (key === 'v') {
          if (pasteDrawing()) e.preventDefault();
        } else if (window.getSelection()?.isCollapsed !== false && copySelectedDrawing()) {
          // Text selected on the page is copied by the browser instead.
          e.preventDefault();
        }
      } else if (e.key === 'Escape') {
        cancelDrawing();
      } else if (e.key === 'Delete' && !(e.target instanceof HTMLElement && e.target.matches('input, textarea, select'))) {
        deleteSelectedOverlay();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [id, isFirstChart, handleUndo, handleRedo, handleToolClick, cancelDrawing, deleteSelectedOverlay, copySelectedDrawing, pasteDrawing]);

  useEffect(() => () => releaseActiveChart(id), [id]);

  /** KlineCharts cancels mouse presses, so the browser keeps the old focus and text selection. */
  const handleChartPress = useCallback((event: React.PointerEvent) => {
    if (!containerRef.current?.contains(event.target as Node)) return;
    if (isTextField(document.activeElement)) document.activeElement.blur();
    window.getSelection()?.removeAllRanges();
  }, [containerRef]);

  return (
    <div className="w-full h-full flex flex-col bg-dark-900 text-slate-300" onPointerDownCapture={() => setActiveChart(id)}>
      {/* Top Header Bar */}
      <div className={`h-10 border-b border-dark-700 bg-dark-800 flex items-center pr-4 shrink-0 overflow-visible z-[60] ${isFirstChart ? 'pl-14' : 'pl-4'}`}>
        <SymbolLegend chartId={id} />
      </div>

      <div className="@container flex-1 flex overflow-hidden">
        <DrawingToolbar
          activeTool={activeTool}
          onToolClick={handleToolClick}
          onClear={clearOverlays}
          onUndo={handleUndo}
          onRedo={handleRedo}
          canUndo={canUndo}
          canRedo={canRedo}
          onAddIndicator={handleAddIndicator}
          indicatorContext={indicatorContext}
        />

        <div className="flex-1 relative w-full h-full" onContextMenu={handleContextMenu} onPointerDownCapture={handleChartPress}>
          <ChartContainer
            id={id}
            containerRef={containerRef}
            isLoading={isLiveDataLoading}
            connectionWarning={connectionWarning}
            latestTime={series.last ? series.last.timestamp / 1000 : undefined}
            onFitChart={handleFitChart}
            onRefreshData={handleRefreshData}
          />

          {pendingRangeIndicator && (
            <div className="pointer-events-none absolute left-1/2 top-10 z-40 -translate-x-1/2 whitespace-nowrap rounded-md border border-primary-500/40 bg-dark-800/95 px-3 py-2 text-xs text-slate-200 shadow-lg">
              {pendingRangeIndicator === 'AVWAP'
                ? 'Click the candle where the VWAP starts'
                : 'Click the start and the end of the Volume Profile'} · Esc to cancel
            </div>
          )}

          {activeTool === 'pencil' && <PencilOptions />}

          {/* Top-left indicator legend */}
          <IndicatorLegend
            instances={indicators.instances}
            statusFor={instance => {
              const definition = getCustomIndicator(instance.name);
              if (!definition?.compatibility) return undefined;
              if (!supportsIndicator(definition, indicatorContext)) return definition.compatibility.message;
              if (instance.visible && definition.compatibility.orderFlow) {
                const flow = indicators.orderFlow;
                return flow ? `${flow.sourceName} trades · ${flow.status}` : 'Loading trades…';
              }
              if (instance.visible && definition.compatibility.seriesFeed) {
                return indicators.series?.[instance.name]?.message ?? 'Loading data…';
              }
              if (instance.visible && definition.compatibility.levelFeed) {
                const snapshot = indicators.snapshots?.[instance.name];
                if (!snapshot) return 'Loading levels…';
                if (definition.matchesLevel && snapshot.attribution) {
                  const shown = indicators.levelsFor(instance)?.length ?? 0;
                  return `${shown} of ${snapshot.levels.length} levels meet minimum · ${snapshot.message}`;
                }
                return snapshot.message;
              }
            }}
            onSelect={indicators.setEditingInstanceId}
            onRemove={indicators.removeIndicator}
            onToggleVisibility={indicators.toggleVisibility}
          />

          <div className="pointer-events-none absolute bottom-8 right-2 z-40 flex gap-2">
            {Object.entries(indicators.snapshots ?? {}).map(([name, { attribution }]) => attribution && (
              <a key={name} href={attribution.url} target="_blank" rel="noreferrer"
                className="pointer-events-auto rounded bg-dark-900/80 px-1.5 py-0.5 text-[10px] text-slate-300 underline">
                {attribution.text}
              </a>
            ))}
          </div>

          {/* Indicator properties popup */}
          {indicators.editingInstance && (
            <IndicatorProperties
              instance={indicators.editingInstance}
              levels={indicators.editingLevels}
              onUpdate={indicators.updateInstance}
              extended={isRangeExtended(indicators.editingInstance)}
              onExtendedChange={indicators.setRangeExtended}
              onRemove={indicators.removeIndicator}
              onClose={() => indicators.setEditingInstanceId(null)}
            />
          )}

          {/* Drawing overlay editor */}
          {selectedOverlay && (
            <OverlayEditor
              key={selectedOverlay.id}
              overlay={selectedOverlay}
              onRemove={handleOverlayRemove}
              onClose={closeOverlayEditor}
              onChange={saveDrawings}
              chartRef={chartRef}
            />
          )}

          {/* Candle style editor */}
          {isEditorOpen && (
            <CandleStyleEditor onClose={() => setEditorOpen(false)} />
          )}


          {contextMenu && (
            <ContextMenu
              x={contextMenu.x}
              y={contextMenu.y}
              price={contextMenu.price}
              groups={contextMenuGroups}
              onClose={() => setContextMenu(null)}
            />
          )}
        </div>
      </div>
    </div>
  );
}
