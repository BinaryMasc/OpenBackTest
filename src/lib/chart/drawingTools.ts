import type { DrawingStyle } from './drawingAppearance';
import {
  DEFAULT_REWARD_COLOR,
  DEFAULT_RISK_COLOR,
  FIBONACCI_LEVELS,
  fibonacciLevelKey,
  formatFibonacciLevel,
} from './overlays/measurements';

export type DrawingToolName =
  | 'segment' | 'horizontalStraightLine' | 'verticalStraightLine' | 'parallelChannel'
  | 'rect' | 'circle'
  | 'measurement' | 'fibonacciLine' | 'trade'
  | 'pencil' | 'text';

/** Groups of style settings a drawing responds to. */
export type DrawingStyleSection = 'line' | 'fill' | 'text';

/** A named color stored in the overlay's extendData. */
export interface DrawingPaletteColor {
  key: string;
  label: string;
  /** Without a default, the color follows the line color until it is set. */
  default?: string;
}

export interface DrawingToolDefinition {
  label: string;
  shortcut?: string;
  sections: readonly DrawingStyleSection[];
  palette?: readonly DrawingPaletteColor[];
  /** Overrides of the default style. */
  style?: Partial<DrawingStyle>;
}

/** Every drawing tool. The keys are overlay names, which are saved with drawings. */
export const DRAWING_TOOLS: Record<DrawingToolName, DrawingToolDefinition> = {
  segment: { label: 'Straight line', sections: ['line'] },
  horizontalStraightLine: { label: 'Horizontal line', sections: ['line'] },
  verticalStraightLine: { label: 'Vertical line', sections: ['line'] },
  parallelChannel: { label: 'Channel', sections: ['line', 'fill'], style: { fillOpacity: 0.1 } },
  rect: { label: 'Rectangle', sections: ['line', 'fill'] },
  circle: { label: 'Circle', sections: ['line', 'fill'] },
  measurement: { label: 'Measure', shortcut: 'Ctrl+Shift', sections: ['line', 'fill', 'text'] },
  fibonacciLine: {
    label: 'Fibonacci retracement',
    sections: ['line', 'text'],
    palette: FIBONACCI_LEVELS.map(level => ({ key: fibonacciLevelKey(level), label: formatFibonacciLevel(level) })),
  },
  trade: {
    label: 'Trade position',
    sections: [],
    palette: [
      { key: 'rewardColor', label: 'Profit zone', default: DEFAULT_REWARD_COLOR },
      { key: 'riskColor', label: 'Risk zone', default: DEFAULT_RISK_COLOR },
    ],
  },
  pencil: { label: 'Pencil', sections: ['line'], style: { lineSize: 2 } },
  text: { label: 'Text', sections: ['text', 'fill'], style: { fillOpacity: 0, fontSize: 14 } },
};

/** Settings for saved drawings whose tool is no longer offered. */
const UNKNOWN_TOOL: DrawingToolDefinition = { label: 'Drawing', sections: ['line'] };

export function getDrawingTool(name: string): DrawingToolDefinition {
  return Object.hasOwn(DRAWING_TOOLS, name) ? DRAWING_TOOLS[name as DrawingToolName] : UNKNOWN_TOOL;
}

export interface DrawingToolGroup {
  id: string;
  label: string;
  tools: readonly DrawingToolName[];
}

/** Toolbar layout, top to bottom. A group with a single tool is a plain button. */
export const DRAWING_TOOL_GROUPS: readonly DrawingToolGroup[] = [
  { id: 'lines', label: 'Lines', tools: ['segment', 'horizontalStraightLine', 'verticalStraightLine', 'parallelChannel'] },
  { id: 'shapes', label: 'Shapes', tools: ['rect', 'circle'] },
  { id: 'measurements', label: 'Measurements', tools: ['measurement', 'fibonacciLine', 'trade'] },
  { id: 'pencil', label: 'Pencil', tools: ['pencil'] },
  { id: 'text', label: 'Text', tools: ['text'] },
];
