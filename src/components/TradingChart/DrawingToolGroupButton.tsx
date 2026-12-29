import { useCallback, useId, useRef, useState, type KeyboardEvent } from 'react';
import {
  ChevronRight, Circle, MoveVertical, Minus, PanelBottom, Pen, Rows4, Ruler, Slash, Square, Type,
  type LucideIcon,
} from 'lucide-react';
import { useClickOutside } from '../../hooks/useClickOutside';
import { DRAWING_TOOLS, type DrawingToolGroup, type DrawingToolName } from '../../lib/chart/drawingTools';
import { ChannelIcon } from './ChannelIcon';
import { toolbarButtonClass } from './toolbarStyles';

const TOOL_ICONS: Record<DrawingToolName, LucideIcon | typeof ChannelIcon> = {
  segment: Slash,
  horizontalStraightLine: Minus,
  verticalStraightLine: MoveVertical,
  parallelChannel: ChannelIcon,
  rect: Square,
  circle: Circle,
  measurement: Ruler,
  fibonacciLine: Rows4,
  trade: PanelBottom,
  pencil: Pen,
  text: Type,
};

function toolTitle(name: DrawingToolName): string {
  const { label, shortcut } = DRAWING_TOOLS[name];
  return shortcut ? `${label} (${shortcut})` : label;
}

interface DrawingToolGroupButtonProps {
  group: DrawingToolGroup;
  activeTool: string | null;
  onToolClick: (tool: string) => void;
}

/**
 * Toolbar entry of a tool group. The main button picks the group's last used
 * tool, and the arrow next to it opens the list with the others.
 */
export function DrawingToolGroupButton({ group, activeTool, onToolClick }: DrawingToolGroupButtonProps) {
  const [open, setOpen] = useState(false);
  const [lastTool, setLastTool] = useState(group.tools[0]);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const dismiss = useCallback(() => setOpen(false), []);
  useClickOutside(root, dismiss, open);

  const activeInGroup = group.tools.find(name => name === activeTool);
  const shownTool = activeInGroup ?? lastTool;
  const ShownIcon = TOOL_ICONS[shownTool];

  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  const selectFromMenu = (name: DrawingToolName) => {
    close();
    setLastTool(name);
    // Clicking the active tool would turn it off.
    if (name !== activeTool) onToolClick(name);
  };

  const navigate = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      // Closing the menu must not also cancel the active drawing.
      event.stopPropagation();
      close();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    event.stopPropagation();
    const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')];
    const step = event.key === 'ArrowUp' ? -1 : 1;
    const current = items.findIndex(item => item === document.activeElement);
    items[(current + step + items.length) % items.length]?.focus();
  };

  return (
    <div ref={root} className="relative flex items-stretch">
      <button type="button" title={toolTitle(shownTool)} aria-pressed={activeInGroup !== undefined}
        onClick={() => {
          setLastTool(shownTool);
          onToolClick(shownTool);
        }}
        className={`p-2 ${toolbarButtonClass(activeInGroup !== undefined)}`}>
        <ShownIcon size={24} />
      </button>

      {group.tools.length > 1 && (
        <button ref={trigger} type="button" title={group.label} aria-label={`${group.label} tools`}
          aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined}
          onClick={() => setOpen(!open)}
          className={`absolute -right-2 inset-y-0 flex w-3 items-center justify-center ${toolbarButtonClass(open)}`}>
          <ChevronRight size={10} />
        </button>
      )}

      {open && (
        <div id={menuId} role="menu" aria-label={group.label} onKeyDown={navigate}
          className="absolute left-full top-0 z-50 ml-3 w-max rounded-lg border border-slate-600 bg-dark-800 p-1 shadow-2xl">
          <p className="px-2.5 py-1 text-[11px] font-medium text-slate-400" aria-hidden="true">{group.label}</p>
          {group.tools.map(name => {
            const Icon = TOOL_ICONS[name];
            return (
              <button key={name} type="button" role="menuitemradio" aria-checked={name === activeTool}
                autoFocus={name === shownTool} onClick={() => selectFromMenu(name)}
                className={`flex w-full items-center gap-3 px-2.5 py-2 text-left text-sm ${toolbarButtonClass(name === activeTool)}`}>
                <Icon size={18} />
                {toolTitle(name)}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
