import { createHmac, randomUUID } from 'node:crypto';
import { vi } from 'vitest';

export class FakeSocket {
  static OPEN = 1;
  static instances: FakeSocket[] = [];
  readyState = 1;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  url: string;

  constructor(url: string) {
    this.url = url;
    FakeSocket.instances.push(this);
  }
  send(message: string) { this.sent.push(message); }
  close() { this.readyState = 3; }
  receive(message: unknown) { this.onmessage?.({ data: typeof message === 'string' ? message : JSON.stringify(message) }); }
}

export interface RecordedRequest {
  method: string;
  path: string;
  params: Record<string, string>;
  body: Record<string, unknown>;
  headers: Record<string, string>;
  url: string;
  rawBody: string;
}
type Reply = unknown | ((request: RecordedRequest) => unknown);

/** Error reply with an HTTP status. */
export class HttpReply {
  status: number;
  body: unknown;
  headers: Record<string, string>;
  constructor(status: number, body: unknown, headers: Record<string, string> = {}) {
    this.status = status;
    this.body = body;
    this.headers = headers;
  }
}

/** Same HMAC as Web Crypto, but settled in microtasks so fake timers control all progress. */
const cryptoStub = {
  randomUUID,
  subtle: {
    importKey: async (_format: string, secret: Uint8Array) => secret,
    sign: async (_algorithm: string, secret: Uint8Array, message: Uint8Array) => createHmac('sha256', secret).update(message).digest(),
  },
};

const createResponse = (status: number, text: string, headers: Record<string, string> = {}) => ({
  ok: status < 400, status, headers: new Headers(headers), text: async () => text,
});

/** Replaces fetch, WebSocket and Web Crypto with a scripted exchange. */
export function installExchange(routes: Record<string, Reply>, pathPrefix = '') {
  const requests: RecordedRequest[] = [];
  FakeSocket.instances = [];
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.stubGlobal('crypto', cryptoStub);
  vi.stubGlobal('fetch', vi.fn(async (input: string, init: { method: string; headers?: Record<string, string>; body?: string }) => {
    const url = new URL(input);
    const request: RecordedRequest = {
      method: init.method,
      path: url.pathname.replace(pathPrefix, ''),
      params: Object.fromEntries(url.searchParams),
      body: init.body ? JSON.parse(init.body) : {},
      headers: init.headers ?? {},
      url: input,
      rawBody: init.body ?? '',
    };
    requests.push(request);
    const route = routes[`${request.method} ${request.path}`];
    if (route === undefined) throw new Error(`Unexpected request ${request.method} ${request.path}`);
    const reply = typeof route === 'function' ? route(request) : route;
    if (reply instanceof HttpReply) return createResponse(reply.status, JSON.stringify(reply.body), reply.headers);
    return createResponse(200, typeof reply === 'string' ? reply : JSON.stringify(reply));
  }));
  return {
    requests,
    sent: (method: string, path: string) => requests.filter(item => item.method === method && item.path === path),
  };
}
