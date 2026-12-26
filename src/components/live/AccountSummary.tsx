import { useState } from 'react';
import { ChevronDown, Wallet } from 'lucide-react';
import type { ExecutionAccountState } from '../../services/execution';
import { formatCurrency, formatNumber, pnlClass } from './formatters';
import { CARD } from './styles';

function StatCard({ label, value, valueClass = 'text-slate-200' }: { label: string; value: string; valueClass?: string }) {
  return (
    <div className="rounded-lg border border-dark-700/50 bg-dark-900/50 p-2.5">
      <div className="mb-1 text-[10px] font-bold uppercase text-slate-500">{label}</div>
      <div className={`font-mono text-sm font-bold ${valueClass}`}>{value}</div>
    </div>
  );
}

/** Capital per margin asset, plus the broker's account figures on demand. */
export function AccountSummary({ snapshot }: { snapshot: ExecutionAccountState }) {
  const [isExpanded, setIsExpanded] = useState(false);
  // Not every broker reports realized P&L, and a net figure needs it.
  const netPnL = snapshot.realizedPnL === undefined
    ? undefined
    : snapshot.realizedPnL + (snapshot.unrealizedPnL ?? 0) - (snapshot.commissions ?? 0);

  return (
    <div className="space-y-2">
      {snapshot.balances && (
        <div className={`${CARD} space-y-1.5`}>
          {snapshot.balances.length === 0 && <span className="text-slate-500">No margin balance in this account.</span>}
          {snapshot.balances.map(item => (
            <div key={item.asset} className="flex items-baseline justify-between gap-2">
              <span className="font-bold text-slate-300">{item.asset}</span>
              <span className="text-right font-mono text-slate-200">
                {formatNumber(item.equity, item.asset.includes('USD') ? 2 : 6)}
                {item.available !== undefined && (
                  <span className="ml-2 text-[10px] text-slate-500">{formatNumber(item.available, 2)} available</span>
                )}
              </span>
            </div>
          ))}
          {snapshot.sharedCollateral && (
            <div className="flex items-baseline justify-between gap-2 border-t border-dark-700/50 pt-1.5">
              <span className="font-bold text-slate-300">Total</span>
              <span className="text-right font-mono text-slate-200">
                {formatCurrency(snapshot.equity)}
                <span className="ml-2 text-[10px] text-slate-500">{formatCurrency(snapshot.buyingPower)} available</span>
              </span>
            </div>
          )}
          <div className="flex justify-between border-t border-dark-700/50 pt-1.5 text-slate-500">
            <span>Open P&L</span>
            <span className={`font-mono ${pnlClass(snapshot.unrealizedPnL)}`}>{formatCurrency(snapshot.unrealizedPnL)}</span>
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => setIsExpanded(expanded => !expanded)}
        aria-expanded={isExpanded}
        aria-controls="live-account-information"
        className="flex w-full items-center justify-between text-[10px] font-bold uppercase tracking-widest text-slate-500 transition-colors hover:text-slate-300"
      >
        <span className="flex items-center gap-1.5">
          <Wallet size={12} />
          Account Information
        </span>
        <ChevronDown size={14} className={`transition-transform duration-200 ${isExpanded ? '' : '-rotate-90'}`} />
      </button>

      {isExpanded && (
        <div id="live-account-information" className="grid grid-cols-2 gap-3 pt-2 animate-in fade-in slide-in-from-top-2 duration-200">
          <StatCard label="Equity" value={formatCurrency(snapshot.equity)} />
          <StatCard label="Balance" value={formatCurrency(snapshot.balance)} />
          <StatCard label="Open P&L" value={formatCurrency(snapshot.unrealizedPnL)} valueClass={pnlClass(snapshot.unrealizedPnL)} />
          <StatCard label="Realized P&L" value={formatCurrency(snapshot.realizedPnL)} valueClass={pnlClass(snapshot.realizedPnL)} />
          <StatCard label="Net P&L" value={formatCurrency(netPnL)} valueClass={pnlClass(netPnL)} />
          <StatCard label="Daily P&L" value={formatCurrency(snapshot.statistics.dailyPnL)} valueClass={pnlClass(snapshot.statistics.dailyPnL)} />
          <StatCard label="Margin Used" value={formatCurrency(snapshot.marginUsed)} />
          <StatCard label="Open Positions" value={formatNumber(snapshot.statistics.openPositions)} />
          <StatCard label="Working Orders" value={formatNumber(snapshot.statistics.workingOrders)} />
        </div>
      )}
    </div>
  );
}
