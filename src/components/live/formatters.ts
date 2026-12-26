import type { ExecutionInstrument } from '../../services/execution';
import { decimalsOf } from '../../lib/trading/precision';

export function formatCurrency(value?: number) {
  if (value === undefined || !Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 }).format(value);
}

export function formatNumber(value?: number, maximumFractionDigits = 4) {
  if (value === undefined || !Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('en-US', { maximumFractionDigits }).format(value);
}

/** Uses the instrument's tick size, so low-priced coins keep their digits. */
export function formatPrice(value?: number, instrument?: ExecutionInstrument) {
  if (value === undefined || !Number.isFinite(value)) return '—';
  return instrument?.tickSize ? value.toFixed(decimalsOf(instrument.tickSize)) : formatNumber(value);
}

export const pnlClass = (value?: number) =>
  value === undefined ? 'text-slate-400' : value >= 0 ? 'text-emerald-400' : 'text-red-400';
