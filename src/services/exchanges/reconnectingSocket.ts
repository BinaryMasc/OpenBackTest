const RECONNECT_MS = 3000;

export interface ReconnectingSocketOptions {
  /** Called before each attempt, so a stream can use a fresh key every time. */
  url: () => string | Promise<string>;
  onOpen?: (send: (message: string) => void) => void;
  onMessage: (text: string, send: (message: string) => void) => void;
  onDisconnect?: () => void;
  heartbeat?: { message: string; intervalMs: number };
  /** Reconnects when nothing arrives for this long, e.g. after the computer sleeps. */
  maxSilenceMs?: number;
}

export interface ReconnectingSocket {
  reconnect: () => void;
  close: () => void;
}

/** Keeps one WebSocket open until closed. */
export function openReconnectingSocket(options: ReconnectingSocketOptions): ReconnectingSocket {
  let closed = false;
  let endSession: (() => void) | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;

  const scheduleRetry = () => {
    if (!closed) retryTimer = setTimeout(() => void connect(), RECONNECT_MS);
  };

  const connect = async () => {
    let socket: WebSocket;
    try {
      const url = await options.url();
      if (closed) return;
      socket = new WebSocket(url);
    } catch {
      scheduleRetry();
      return;
    }

    let ended = false;
    let lastMessageAt = Date.now();
    const send = (message: string) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(message);
    };
    const { heartbeat, maxSilenceMs } = options;
    const heartbeatTimer = heartbeat && setInterval(() => send(heartbeat.message), heartbeat.intervalMs);
    const silenceTimer = maxSilenceMs && setInterval(() => {
      if (Date.now() - lastMessageAt > maxSilenceMs) end();
    }, maxSilenceMs / 2);
    const end = () => {
      if (ended) return;
      ended = true;
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      if (silenceTimer) clearInterval(silenceTimer);
      endSession = null;
      socket.close();
      if (!closed) options.onDisconnect?.();
      scheduleRetry();
    };
    endSession = end;

    socket.onopen = () => { if (!ended) options.onOpen?.(send); };
    socket.onmessage = event => {
      if (ended) return;
      lastMessageAt = Date.now();
      options.onMessage(String(event.data), send);
    };
    socket.onerror = end;
    socket.onclose = end;
  };

  void connect();
  return {
    reconnect: () => endSession?.(),
    close: () => {
      closed = true;
      clearTimeout(retryTimer);
      endSession?.();
    },
  };
}
