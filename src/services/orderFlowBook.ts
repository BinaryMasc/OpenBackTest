import type { OrderFlowSource, Trade } from './orderFlow';

const MINUTE = 60_000;
const PRICE_SCALE = 1e8;
/** Bounds memory on busy instruments. The oldest minutes are dropped first. */
const MAX_LEVELS = 400_000;
/** Only the largest orders of each minute are kept for bubbles. */
const ORDERS_PER_MINUTE = 20;

export interface FlowVolume {
  buy: number;
  sell: number;
}

/** Fills by one aggressor at one instant, priced at their average. */
export interface AggressiveOrder extends Trade {
  value: number;
}

interface MinuteFlow {
  levels: Map<number, FlowVolume>;
  orders: AggressiveOrder[];
}

function greatestCommonDivisor(a: number, b: number): number {
  while (b) [a, b] = [b, a % b];
  return a;
}

/** Traded volume by minute and price. Any chart timeframe can be assembled from it. */
export class OrderFlowBook {
  readonly measure: OrderFlowSource['measure'];
  /** Time of the oldest retained trade. Candles opening earlier are incomplete. */
  from = Infinity;
  private readonly minutes = new Map<number, MinuteFlow>();
  private levelCount = 0;
  private scaledTick = 0;

  constructor(measure: OrderFlowSource['measure']) {
    this.measure = measure;
  }

  /** Price increment inferred from every trade seen so far. */
  get tick() {
    return this.scaledTick / PRICE_SCALE;
  }

  add(trades: Trade[]) {
    for (const trade of trades) {
      const { time, price, size, side } = trade;
      if (!(time > 0 && price > 0 && size > 0)) continue;
      const key = Math.floor(time / MINUTE) * MINUTE;
      let minute = this.minutes.get(key);
      if (!minute) this.minutes.set(key, minute = { levels: new Map(), orders: [] });
      let level = minute.levels.get(price);
      if (!level) {
        minute.levels.set(price, level = { buy: 0, sell: 0 });
        this.levelCount++;
        this.scaledTick = greatestCommonDivisor(Math.round(price * PRICE_SCALE), this.scaledTick);
      }
      level[side] += size;
      this.addOrder(minute, trade);
      this.from = Math.min(this.from, time);
    }
    if (this.levelCount > MAX_LEVELS) this.prune();
  }

  /** Volume by row between two times. Row r covers r * rowSize up to (r + 1) * rowSize. */
  footprint(start: number, end: number, rowSize: number): Map<number, FlowVolume> {
    const rows = new Map<number, FlowVolume>();
    for (const { levels } of this.between(start, end)) {
      for (const [price, volume] of levels) {
        // The nudge keeps prices on a row boundary from rounding into the row below.
        const index = Math.floor(price / rowSize + 1e-6);
        const row = rows.get(index);
        if (row) {
          row.buy += volume.buy;
          row.sell += volume.sell;
        } else rows.set(index, { ...volume });
      }
    }
    return rows;
  }

  orders(start: number, end: number): AggressiveOrder[] {
    return this.between(start, end).flatMap(minute => minute.orders);
  }

  private between(start: number, end: number) {
    const found: MinuteFlow[] = [];
    if ((end - start) / MINUTE < this.minutes.size) {
      for (let time = Math.ceil(start / MINUTE) * MINUTE; time < end; time += MINUTE) {
        const minute = this.minutes.get(time);
        if (minute) found.push(minute);
      }
      return found;
    }
    for (const [time, minute] of this.minutes) {
      if (time >= start && time < end) found.push(minute);
    }
    return found;
  }

  /** An order that sweeps several prices prints once per price at the same instant. */
  private addOrder({ orders }: MinuteFlow, trade: Trade) {
    const value = this.measure.of(trade);
    const same = orders.find(order => order.time === trade.time && order.side === trade.side);
    if (same) {
      same.price = (same.price * same.size + trade.price * trade.size) / (same.size + trade.size);
      same.size += trade.size;
      same.value += value;
      return;
    }
    orders.push({ ...trade, value });
    // Trim in blocks so fills of a sweep can still join while it is arriving.
    if (orders.length >= ORDERS_PER_MINUTE * 4) {
      orders.sort((a, b) => b.value - a.value);
      orders.length = ORDERS_PER_MINUTE;
    }
  }

  private prune() {
    for (const time of [...this.minutes.keys()].sort((a, b) => a - b)) {
      if (this.levelCount <= MAX_LEVELS * 0.9) break;
      this.levelCount -= this.minutes.get(time)!.levels.size;
      this.minutes.delete(time);
      this.from = time + MINUTE;
    }
  }
}
