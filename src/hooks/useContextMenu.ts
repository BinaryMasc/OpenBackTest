import { useState, useCallback, useMemo } from 'react';
import type { Chart } from 'klinecharts';
import { CANDLE_PANE_ID } from '../lib/chart/constants';
import type { MenuGroup } from '../components/TradingChart/ContextMenu';
import type { ExecutionConfirmation, ExecutionPosition, OrderRequest, PositionProtectionRequest } from '../services/execution';
import { Target, ShieldAlert, Maximize2, Settings2 } from 'lucide-react';
import { useChartStyleStore } from '../store/useChartStyleStore';
import React from 'react';

interface UseContextMenuProps {
  chartRef: React.RefObject<Chart | null>;
  containerRef: React.RefObject<HTMLDivElement | null>;
  position: 'long' | 'short' | 'flat';
  mode: 'playback' | 'simulation' | 'live';
  symbol: string;
  livePosition: ExecutionPosition | null;
  currentPrice: number;
  setTakeProfit: (price: number | null) => void;
  setStopLoss: (price: number | null) => void;
  placeOrder: (order: OrderRequest) => Promise<unknown>;
  /** Set when the broker can attach TP/SL to a position instead of using separate orders. */
  setProtection?: (request: PositionProtectionRequest) => Promise<unknown>;
  requestConfirmation: (confirmation: ExecutionConfirmation) => void;
  askForConfirmations: boolean;
}

export function useContextMenu({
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
}: UseContextMenuProps) {
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; price: number } | null>(null);

  const handleContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    const chart = chartRef.current;
    if (!chart) return;

    const bounding = containerRef.current?.getBoundingClientRect();
    if (!bounding) return;

    const x = e.clientX - bounding.left;
    const y = e.clientY - bounding.top;

    const result = chart.convertFromPixel([{ x, y }], { paneId: CANDLE_PANE_ID });
    const point = Array.isArray(result) ? result[0] : result;
    if (point && point.value !== undefined) {
      setContextMenu({ x: e.clientX, y: e.clientY, price: point.value });
    }
  }, [chartRef, containerRef]);

  const contextMenuGroups: MenuGroup[] = useMemo(() => {
    if (!contextMenu) return [];

    const isLong = position === 'long';
    const isShort = position === 'short';
    const isFlat = position === 'flat';
    const isLive = mode === 'live';
    const liveSide: OrderRequest['side'] | null = livePosition?.side === 'long' ? 'sell' : livePosition?.side === 'short' ? 'buy' : null;

    const isValidTP = isLong ? contextMenu.price > currentPrice : isShort ? contextMenu.price < currentPrice : false;
    const isValidSL = isLong ? contextMenu.price < currentPrice : isShort ? contextMenu.price > currentPrice : false;
    const isValidLiveTP = livePosition?.side === 'long'
      ? contextMenu.price > currentPrice
      : livePosition?.side === 'short'
        ? contextMenu.price < currentPrice
        : false;
    const isValidLiveSL = livePosition?.side === 'long'
      ? contextMenu.price < currentPrice
      : livePosition?.side === 'short'
        ? contextMenu.price > currentPrice
        : false;

    const requestLiveOrder = (order: OrderRequest, description: string) => {
      const submit = async () => {
        if (setProtection && livePosition && livePosition.side !== 'flat') {
          await setProtection({
            symbol: livePosition.symbol,
            side: livePosition.side,
            ...(order.orderType === 'stop' ? { stopLossPrice: order.stopPrice } : { takeProfitPrice: order.limitPrice }),
          });
        } else {
          await placeOrder(order);
        }
      };
      if (!askForConfirmations) {
        void submit();
        return;
      }
      requestConfirmation({
        description: setProtection && livePosition
          ? `Set the ${order.orderType === 'stop' ? 'stop loss' : 'take profit'} of the live ${livePosition.side} ${livePosition.quantity} ${livePosition.symbol} position near ${contextMenu.price.toFixed(4)}?`
          : description,
        confirmLabel: 'Send live order',
        submit
      });
    };

    const liveTakeProfit = liveSide && livePosition && symbol
      ? {
        symbol,
        side: liveSide,
        quantity: livePosition.quantity,
        orderType: 'limit' as const,
        limitPrice: contextMenu.price,
        reduceOnly: true,
      }
      : null;
    const liveStopLoss = liveSide && livePosition && symbol
      ? {
        symbol,
        side: liveSide,
        quantity: livePosition.quantity,
        orderType: 'stop' as const,
        stopPrice: contextMenu.price,
        reduceOnly: true,
      }
      : null;

    return [
      {
        label: 'Trading',
        items: [
          {
            label: 'Set Take Profit here',
            icon: React.createElement(Target, { size: 16 }),
            disabled: isLive ? !isValidLiveTP || !liveTakeProfit : isFlat || !isValidTP,
            type: 'success',
            onClick: () => {
              if (isLive && liveTakeProfit) {
                requestLiveOrder(
                  liveTakeProfit,
                  `Submit live ${liveTakeProfit.side.toUpperCase()} LIMIT ${liveTakeProfit.quantity} ${symbol} @ ${contextMenu.price}?`
                );
              } else if (!isLive) {
                setTakeProfit(contextMenu.price);
              }
            }
          },
          {
            label: 'Set Stop Loss here',
            icon: React.createElement(ShieldAlert, { size: 16 }),
            disabled: isLive ? !isValidLiveSL || !liveStopLoss : isFlat || !isValidSL,
            type: 'danger',
            onClick: () => {
              if (isLive && liveStopLoss) {
                requestLiveOrder(
                  liveStopLoss,
                  `Submit live ${liveStopLoss.side.toUpperCase()} STOP ${liveStopLoss.quantity} ${symbol} @ ${contextMenu.price}?`
                );
              } else if (!isLive) {
                setStopLoss(contextMenu.price);
              }
            }
          }
        ]
      },
      {
        label: 'Chart',
        items: [
          {
            label: 'Reset View',
            icon: React.createElement(Maximize2, { size: 16 }),
            onClick: () => {
              chartRef.current?.resize();
              chartRef.current?.setOffsetRightDistance(50);
            }
          },
          {
            label: 'Chart Properties…',
            icon: React.createElement(Settings2, { size: 16 }),
            onClick: () => useChartStyleStore.getState().setEditorOpen(true)
          }
        ]
      }
    ];
  }, [contextMenu, position, mode, symbol, livePosition, currentPrice, setTakeProfit, setStopLoss, placeOrder, setProtection, requestConfirmation, askForConfirmations, chartRef]);

  return {
    contextMenu,
    setContextMenu,
    handleContextMenu,
    contextMenuGroups
  };
}
