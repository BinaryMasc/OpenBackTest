import { binanceOrderFlow } from './providers/binanceOrderFlow';
import type { MarketDataConnection } from './marketData';
import type { OrderFlowInstrument, OrderFlowSource } from './orderFlow';
import { OrderFlowBook } from './orderFlowBook';
import { RITHMIC_SOURCE_ID, RITHMIC_SOURCE_NAME } from './providers/rithmic';

/** Streams trades through the chart's authenticated connection. */
const rithmicOrderFlow: OrderFlowSource = {
  id: RITHMIC_SOURCE_ID,
  name: RITHMIC_SOURCE_NAME,
  measure: { unit: 'contracts', of: ({ size }) => size },
  supports: ({ sourceId, symbol }) => sourceId === RITHMIC_SOURCE_ID && symbol.length > 0,
  start({ symbol }, connection, { onTrades, onStatus }, signal) {
    if (!connection?.subscribeTrades) {
      onStatus('Trades unavailable on this connection');
      return;
    }
    const subscription = connection.subscribeTrades(symbol, onTrades, error => onStatus(error.message));
    signal.addEventListener('abort', () => subscription.close(), { once: true });
    onStatus('Live');
  },
};

const sources: OrderFlowSource[] = [binanceOrderFlow, rithmicOrderFlow];

/** Later registrations take precedence, so an adapter can replace a built-in source. */
export function registerOrderFlowSource(source: OrderFlowSource) {
  sources.unshift(source);
  return () => { sources.splice(sources.indexOf(source), 1); };
}

export function findOrderFlowSource(instrument: OrderFlowInstrument) {
  return sources.find(source => source.supports(instrument));
}

export interface OrderFlow {
  book: OrderFlowBook;
  sourceName: string;
  status: string;
}

export interface OrderFlowListener {
  onStatus: (flow: OrderFlow) => void;
  onTrades: () => void;
}

interface Stream {
  flow: OrderFlow;
  connection: MarketDataConnection | null;
  controller: AbortController;
  listeners: Set<OrderFlowListener>;
  linger?: ReturnType<typeof setTimeout>;
}

/** Trades cannot always be fetched again, so survive timeframe changes and brief toggles. */
const LINGER_MS = 30_000;
const streams = new Map<string, Stream>();

function stop(key: string, stream: Stream) {
  clearTimeout(stream.linger);
  stream.controller.abort();
  if (streams.get(key) === stream) streams.delete(key);
}

/** Charts and indicators on one instrument share a single stream and book. */
export function subscribeOrderFlow(
  instrument: OrderFlowInstrument, connection: MarketDataConnection | null, listener: OrderFlowListener,
): () => void {
  const source = findOrderFlowSource(instrument);
  if (!source) return () => undefined;
  const key = `${source.id}:${instrument.symbol}`;
  let stream = streams.get(key);
  if (stream && stream.connection !== connection) {
    stop(key, stream);
    stream = undefined;
  }
  if (!stream) {
    const created: Stream = {
      flow: { book: new OrderFlowBook(source.measure), sourceName: source.name, status: 'Loading trades…' },
      connection, controller: new AbortController(), listeners: new Set(),
    };
    stream = created;
    streams.set(key, created);
    const { signal } = created.controller;
    source.start(instrument, connection, {
      onTrades: trades => {
        if (signal.aborted || !trades.length) return;
        created.flow.book.add(trades);
        created.listeners.forEach(item => item.onTrades());
      },
      onStatus: status => {
        if (signal.aborted || created.flow.status === status) return;
        created.flow = { ...created.flow, status };
        created.listeners.forEach(item => item.onStatus(created.flow));
      },
    }, signal);
  }
  const current = stream;
  clearTimeout(current.linger);
  current.listeners.add(listener);
  listener.onStatus(current.flow);
  return () => {
    current.listeners.delete(listener);
    if (!current.listeners.size && !current.controller.signal.aborted) {
      current.linger = setTimeout(() => stop(key, current), LINGER_MS);
    }
  };
}
