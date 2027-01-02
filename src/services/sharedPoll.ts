export interface PollSource<T> {
  refreshMs: number;
  timeoutMs: number;
  /** Shortest wait after a failure. Defaults to refreshMs. */
  retryMs?: number;
  load: (signal: AbortSignal) => Promise<T>;
  /** What listeners receive after a failed load. */
  onError: (reason: string, previous?: T) => T;
}

interface Poll<T> {
  listeners: Set<(value: T) => void>;
  value?: T;
  controller: AbortController;
  timer?: ReturnType<typeof setTimeout>;
}

/**
 * Creates a subscribe function for periodic requests. Subscribers with the same
 * owner and key share one poll, which stops when the last of them leaves.
 */
export function createSharedPoll<T>() {
  const owners = new WeakMap<object, Map<string, Poll<T>>>();

  return (owner: object, key: string, open: () => PollSource<T>, listener: (value: T) => void): (() => void) => {
    const polls = owners.get(owner) ?? new Map<string, Poll<T>>();
    owners.set(owner, polls);
    let poll = polls.get(key);
    if (!poll) {
      poll = { listeners: new Set(), controller: new AbortController() };
      polls.set(key, poll);
      void run(poll, open());
    }
    const current = poll;
    current.listeners.add(listener);
    if (current.value !== undefined) listener(current.value);
    return () => {
      current.listeners.delete(listener);
      if (current.listeners.size) return;
      current.controller.abort();
      clearTimeout(current.timer);
      // A newer poll may already use this key.
      if (polls.get(key) === current) polls.delete(key);
    };
  };
}

async function run<T>(poll: Poll<T>, source: PollSource<T>): Promise<void> {
  const { signal } = poll.controller;
  let value: T;
  let delay = source.refreshMs;
  try {
    value = await source.load(AbortSignal.any([signal, AbortSignal.timeout(source.timeoutMs)]));
  } catch (error) {
    value = source.onError(error instanceof Error ? error.message : 'Request failed', poll.value);
    delay = Math.max(delay, source.retryMs ?? 0);
  }
  if (signal.aborted) return;
  poll.value = value;
  poll.listeners.forEach(notify => notify(value));
  poll.timer = setTimeout(() => void run(poll, source), delay);
}
