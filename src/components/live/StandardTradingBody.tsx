import { Wallet } from 'lucide-react';
import { sortPositionsBySize } from '../../lib/trading/positionOrder';
import { useExecutionStore } from '../../store/useExecutionStore';
import { AccountSummary } from './AccountSummary';
import type { LivePanelBodyProps } from './livePanelRegistry';
import { OrderTicketForm } from './OrderTicketForm';
import { PositionCard } from './PositionCard';
import { EMPTY, SECTION_TITLE } from './styles';
import { WorkingOrders } from './WorkingOrders';

/** Default panel body. It adapts to the capabilities of the connected broker. */
export function StandardTradingBody({ snapshot }: LivePanelBodyProps) {
  const instruments = useExecutionStore(state => state.instruments);
  return (
    <>
      <AccountSummary snapshot={snapshot} />
      <OrderTicketForm snapshot={snapshot} />
      <div>
        <div className={SECTION_TITLE}><Wallet size={12} />Positions</div>
        {snapshot.positions.length === 0 ? (
          <div className={EMPTY}>No open positions.</div>
        ) : (
          <div className="space-y-2">
            {sortPositionsBySize(snapshot.positions, instruments).map(position => (
              <PositionCard
                key={`${position.symbol}-${position.side}`}
                position={position}
                orders={snapshot.orders}
                instrument={instruments.find(item => item.symbol === position.symbol)}
              />
            ))}
          </div>
        )}
      </div>
      <WorkingOrders orders={snapshot.orders} instruments={instruments} />
    </>
  );
}
