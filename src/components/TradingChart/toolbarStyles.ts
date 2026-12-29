/** Classes of a toolbar button. Active marks the selected drawing tool. */
export function toolbarButtonClass(active = false): string {
  return `rounded border transition-colors ${active
    ? 'bg-blue-500/20 text-blue-400 border-blue-500/30'
    : 'border-transparent text-slate-400 hover:bg-dark-700 disabled:cursor-not-allowed disabled:text-slate-600 disabled:hover:bg-transparent'}`;
}
