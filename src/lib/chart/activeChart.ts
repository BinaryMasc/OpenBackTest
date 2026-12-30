/**
 * The chart the user last pressed. Every chart listens for keyboard shortcuts
 * on the window, so this decides which one of them undoes, copies or pastes.
 */
let activeChartId: string | null = null;

export function setActiveChart(chartId: string): void {
  activeChartId = chartId;
}

/** Forgets a chart that was closed. */
export function releaseActiveChart(chartId: string): void {
  if (activeChartId === chartId) activeChartId = null;
}

/** Before any chart is pressed, the first one takes the shortcuts. */
export function isActiveChart(chartId: string, isFirstChart: boolean): boolean {
  return activeChartId === null ? isFirstChart : activeChartId === chartId;
}
