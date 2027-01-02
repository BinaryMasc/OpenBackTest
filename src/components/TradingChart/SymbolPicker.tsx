import { useCallback, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronDown, Star } from 'lucide-react';
import { useClickOutside } from '../../hooks/useClickOutside';
import { getSymbolName } from '../../lib/symbols';
import { getFavoriteKey, useFavoriteSymbolsStore } from '../../store/useFavoriteSymbolsStore';
import { useMarketDataStore } from '../../store/useMarketDataStore';

/** Shows the charted symbol with its name and switches to another one. */
export function SymbolPicker({ symbol }: { symbol: string }) {
  const current = useMarketDataStore(state => state.symbols.find(item => item.symbol === symbol));
  const [isOpen, setIsOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const dismiss = useCallback(() => setIsOpen(false), []);
  useClickOutside(root, dismiss, isOpen);

  const close = () => {
    setIsOpen(false);
    trigger.current?.focus();
  };
  const name = current && getSymbolName(current);

  return (
    <div className="relative" ref={root}>
      <button
        ref={trigger}
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        aria-expanded={isOpen}
        className="mr-1 flex items-center gap-1 text-left text-slate-100 transition-colors hover:text-emerald-400"
      >
        <span className="flex flex-col">
          <span className="text-sm font-bold leading-4 tracking-tight">{symbol}</span>
          {name && <span title={name} className="max-w-32 truncate text-[10px] leading-3 text-slate-400">{name}</span>}
        </span>
        <ChevronDown size={12} className={`transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
      </button>
      {isOpen && <SymbolList selected={symbol} onClose={close} />}
    </div>
  );
}

function SymbolList({ selected, onClose }: { selected: string; onClose: () => void }) {
  const symbols = useMarketDataStore(state => state.symbols);
  const sourceId = useMarketDataStore(state => state.sourceId) ?? '';
  const setSymbol = useMarketDataStore(state => state.setSymbol);
  const favorites = useFavoriteSymbolsStore(state => state.favorites);
  const toggleFavorite = useFavoriteSymbolsStore(state => state.toggleFavorite);
  // Sorted by the favorites at opening, so a row stays in place when its star is clicked.
  const [pinned] = useState(() => new Set(favorites));
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const listId = useId();

  const matches = useMemo(() => {
    const text = query.trim().toLowerCase();
    const rank = (symbol: string) =>
      (pinned.has(getFavoriteKey(sourceId, symbol)) ? 0 : 2) + (symbol.toLowerCase().startsWith(text) ? 0 : 1);
    return symbols
      .map(item => ({ symbol: item.symbol, name: getSymbolName(item), rank: rank(item.symbol) }))
      .filter(item => item.symbol.toLowerCase().includes(text) || item.name?.toLowerCase().includes(text))
      .sort((a, b) => a.rank - b.rank);
  }, [pinned, query, sourceId, symbols]);

  const select = (symbol: string) => {
    void setSymbol(symbol);
    onClose();
  };

  const navigate = (event: KeyboardEvent<HTMLInputElement>) => {
    // Typing here must not trigger the chart's playback or drawing shortcuts.
    event.stopPropagation();
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (matches[activeIndex]) select(matches[activeIndex].symbol);
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && matches.length > 0) {
      event.preventDefault();
      const next = (activeIndex + (event.key === 'ArrowUp' ? -1 : 1) + matches.length) % matches.length;
      setActiveIndex(next);
      list.current?.children[next]?.scrollIntoView?.({ block: 'nearest' });
    }
  };

  return (
    <div className="absolute top-full left-0 mt-2 w-64 bg-dark-800 border border-dark-700 rounded-lg shadow-2xl py-1 z-[100] animate-in fade-in slide-in-from-top-1 duration-150">
      <div className="px-2 pb-1 mb-1 border-b border-dark-700/50">
        <input
          autoFocus
          type="text"
          aria-label="Search symbols"
          aria-controls={listId}
          placeholder="Search by symbol or name…"
          value={query}
          onChange={event => {
            setQuery(event.target.value);
            setActiveIndex(0);
            if (list.current) list.current.scrollTop = 0;
          }}
          onKeyDown={navigate}
          spellCheck={false}
          className="w-full bg-dark-900 border border-dark-600 rounded px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-emerald-500"
        />
      </div>
      <ul ref={list} id={listId} aria-label="Symbols" className="max-h-64 overflow-y-auto custom-scrollbar">
        {matches.map(({ symbol, name }, index) => {
          const key = getFavoriteKey(sourceId, symbol);
          const isFavorite = favorites.includes(key);
          return (
            <li
              key={symbol}
              className={`flex items-center transition-colors hover:bg-dark-700 ${index === activeIndex ? 'bg-dark-700/60' : ''}`}
            >
              <button
                type="button"
                onClick={() => toggleFavorite(key)}
                aria-pressed={isFavorite}
                aria-label={`Favorite ${symbol}`}
                className={`shrink-0 py-2 pl-3 pr-2 transition-colors hover:text-amber-300 ${isFavorite ? 'text-amber-400' : 'text-slate-600'}`}
              >
                <Star size={13} fill={isFavorite ? 'currentColor' : 'none'} />
              </button>
              <button
                type="button"
                onClick={() => select(symbol)}
                aria-current={symbol === selected || undefined}
                className={`flex min-w-0 flex-1 items-baseline justify-between gap-2 py-1.5 pr-3 text-left text-xs font-medium ${symbol === selected ? 'text-emerald-500' : 'text-slate-300'}`}
              >
                <span className="shrink-0">{symbol}</span>
                {name && <span className="truncate text-[10px] font-normal text-slate-400">{name}</span>}
              </button>
            </li>
          );
        })}
      </ul>
      {matches.length === 0 && <div role="status" className="px-3 py-2 text-xs text-slate-500 text-center">No symbols found</div>}
    </div>
  );
}
