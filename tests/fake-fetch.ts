import type { Fetcher, HttpResponse } from '../src/discovery/http';

export interface Reply {
  status?: number;
  headers?: Record<string, string>;
  body?: string | Uint8Array;
  // Never answers until the request is aborted.
  hang?: boolean;
  // Sends the body in chunks of this size.
  chunk?: number;
}
export type Route = (url: string) => Reply | undefined;

// A network double for the discovery engine: every request is recorded, unknown URLs fail like an offline device.
export function fakeFetch(route: Route) {
  const calls: { url: string; init: Parameters<Fetcher>[1] }[] = [];
  const fetcher: Fetcher = async (url, init) => {
    calls.push({ url, init });
    if (init.signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    const reply = route(url);
    if (!reply) throw new TypeError('Network request failed');
    if (reply.hang) {
      return await new Promise<HttpResponse>((_, reject) => init.signal.addEventListener('abort', () =>
        reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true }));
    }
    const bytes = typeof reply.body === 'string' ? new TextEncoder().encode(reply.body) : reply.body ?? new Uint8Array(0);
    const headers = new Map(Object.entries(reply.headers ?? {}).map(([key, value]) => [key.toLowerCase(), value]));
    const size = reply.chunk ?? Math.max(1, bytes.length);
    let offset = 0;
    return {
      status: reply.status ?? 200, url,
      headers: { get: (name: string) => headers.get(name.toLowerCase()) ?? null },
      body: { getReader: () => ({
        read: async () => {
          if (offset >= bytes.length) return { done: true as const, value: undefined };
          const value = bytes.slice(offset, offset + size);
          offset += size;
          return { done: false as const, value };
        },
        releaseLock() {},
        async cancel() {},
      }) },
    };
  };
  return { fetcher, calls };
}

export const jsonReply = (value: unknown, extra: Reply = {}): Reply =>
  ({ body: JSON.stringify(value), headers: { 'content-type': 'application/json' }, ...extra });
