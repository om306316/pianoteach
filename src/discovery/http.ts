import { strFromU8 } from 'fflate';
import { MAX_BYTES } from '../music/common';

export interface HttpResponse {
  status: number;
  url: string;
  headers: { get(name: string): string | null };
  body: { getReader(): Pick<ReadableStreamDefaultReader<Uint8Array>, 'read' | 'releaseLock' | 'cancel'> } | null;
}

// expo/fetch on Android (OkHttp) and Node's fetch both return the raw 3xx response for redirect:'manual'.
export type Fetcher = (url: string, init: {
  signal: AbortSignal; redirect: 'manual'; credentials: 'omit'; headers: Record<string, string>;
}) => Promise<HttpResponse>;

export type ErrorCode = 'cancelled' | 'timeout' | 'network' | 'not_found' | 'rate_limited' | 'blocked' | 'server'
  | 'http' | 'redirect' | 'unsupported_url' | 'too_large' | 'invalid_response';

export class ProviderError extends Error {
  constructor(readonly code: ErrorCode, message: string, readonly retryAfterMs = 0, readonly status?: number) {
    super(message);
  }
}

export function errorOf(cause: unknown): ProviderError {
  if (cause instanceof ProviderError) return cause;
  const name = (cause as { name?: string } | null)?.name;
  if (name === 'AbortError') return new ProviderError('cancelled', 'Cancelled.');
  if (cause instanceof TypeError || /network|socket|connect|resolve host|timed? ?out/i.test(String((cause as Error)?.message))) {
    return new ProviderError('network', 'Network unavailable.');
  }
  return new ProviderError('invalid_response', 'Unexpected response.');
}

export const USER_AGENT = 'KeyFlow/0.1 (+https://github.com/om306316/pianoteach)';
const redirects = new Set([301, 302, 303, 307, 308]);

export interface RequestOptions {
  signal: AbortSignal;
  accept?: string;
  maxBytes?: number;
  // A redirect is followed only to one of these exact host + decoded path routes.
  redirectRoutes?: readonly { host: string; path: string }[];
  onProgress?: (received: number, total?: number) => void;
}

export interface Fetched {
  bytes: Uint8Array;
  status: number;
  finalUrl: string;
  contentType?: string;
  disposition?: string;
}

export interface ProviderHttp {
  bytes(url: string, options: RequestOptions): Promise<Fetched>;
  text(url: string, options: RequestOptions): Promise<string>;
  json(url: string, options: RequestOptions): Promise<unknown>;
  // The site asked KeyFlow to slow down in its response body (e.g. an API "too busy" code). No request goes out until then.
  pause(ms: number): void;
}

// Plain HTTPS to a named DNS host on the default port. No credentials, IP literals or local names.
export function safeUrl(value: string): URL | undefined {
  if (value.length > 4096 || /[\s\\\u0000-\u001f\u007f]/.test(value)) return;
  let url: URL;
  try { url = new URL(value); } catch { return; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return;
  const host = url.hostname.toLowerCase();
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)
    || /\.(?:local|internal|localhost|home|lan|test|invalid|onion|arpa)$/.test(host)) return;
  return url;
}

// No dot segments or encoded separators, NULs or percent signs that could change the path after decoding.
export function cleanPath(url: URL) {
  return !/(?:^|\/)\.{1,2}(?:\/|$)|%(?:2e|2f|5c|00|25)/i.test(url.pathname) && !url.hash;
}

function decodedPath(url: URL) {
  try { return decodeURIComponent(url.pathname); } catch { return undefined; }
}

function retryDelay(header: string | null) {
  if (!header) return 0;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, Math.min(seconds, 3600)) * 1000;
  const date = Date.parse(header);
  return Number.isFinite(date) ? Math.max(0, Math.min(date - Date.now(), 3_600_000)) : 0;
}

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(new ProviderError('cancelled', 'Cancelled.'));
    const timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, ms);
    const stop = () => { clearTimeout(timer); reject(new ProviderError('cancelled', 'Cancelled.')); };
    signal.addEventListener('abort', stop, { once: true });
  });
}

async function readBody(response: HttpResponse, signal: AbortSignal, limit: number, onProgress?: RequestOptions['onProgress']) {
  // A compressed transfer length says nothing about the decoded size, so only trust identity lengths.
  const encoding = response.headers.get('content-encoding');
  const declared = encoding && encoding !== 'identity' ? NaN : Number(response.headers.get('content-length'));
  const total = Number.isFinite(declared) && declared > 0 ? declared : undefined;
  if (total && total > limit) throw new ProviderError('too_large', 'The file is too large.');
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array(0);
  const chunks: Uint8Array[] = [];
  let size = 0, done = false;
  try {
    onProgress?.(0, total);
    while (true) {
      if (signal.aborted) throw new ProviderError('cancelled', 'Cancelled.');
      const step = await reader.read();
      if (step.done) { done = true; break; }
      size += step.value.byteLength;
      if (size > limit) throw new ProviderError('too_large', 'The file is too large.');
      chunks.push(step.value);
      onProgress?.(size, total);
    }
  } finally {
    if (!done) void reader.cancel().catch(() => undefined);
    try { reader.releaseLock(); } catch { /* already released */ }
  }
  if (signal.aborted) throw new ProviderError('cancelled', 'Cancelled.');
  if (total !== undefined && size < total) throw new ProviderError('network', 'The download was interrupted.');
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

function statusError(status: number, detail: string, retryMs: number) {
  const suffix = detail ? ` ${detail}` : '';
  if (status === 404 || status === 410) return new ProviderError('not_found', `Not found.${suffix}`, 0, status);
  if (status === 429) return new ProviderError('rate_limited', 'The site is busy. Try again later.', retryMs, status);
  if (status === 401 || status === 403) return new ProviderError('blocked', 'The site refused automated access.', retryMs, status);
  if (status >= 500) return new ProviderError('server', `The site had a problem (HTTP ${status}).`, retryMs, status);
  return new ProviderError('http', `HTTP ${status}.${suffix}`, 0, status);
}

export interface HttpClient {
  forProvider(provider: { id: string; hosts: readonly string[]; paths: readonly RegExp[]; spacingMs: number }): ProviderHttp;
  cooldown(host: string): number;
}

// One client per app session. Host spacing and cooldowns are shared by every provider and search.
export function createHttp(fetcher: Fetcher, clock: { now(): number } = { now: () => Date.now() }): HttpClient {
  const nextAt = new Map<string, number>();
  const cooling = new Map<string, number>();
  let seen = -Infinity;
  // If the clock moves backwards (a time change), shift every schedule with it so remaining waits stay the same.
  const clockNow = () => {
    const t = clock.now();
    if (t < seen) for (const times of [nextAt, cooling]) for (const [host, at] of times) times.set(host, at - (seen - t));
    seen = t;
    return t;
  };

  async function request(url: string, options: RequestOptions, allowed: readonly string[], paths: readonly RegExp[], spacingMs: number): Promise<Fetched> {
    let current = safeUrl(url);
    if (!current || !allowed.includes(current.hostname.toLowerCase()) || !cleanPath(current) || !paths.some(path => path.test(current!.href))) {
      throw new ProviderError('unsupported_url', 'Unsupported source address.');
    }
    const { signal } = options;
    for (let hop = 0; hop <= 3; hop++) {
      const host = current.hostname.toLowerCase();
      const at = clockNow();
      const blocked = (cooling.get(host) ?? 0) - at;
      if (blocked > 0) {
        throw new ProviderError('rate_limited', `Paused for ${Math.ceil(blocked / 1000)}s after the site asked KeyFlow to slow down.`, blocked);
      }
      const gap = (nextAt.get(host) ?? 0) - at;
      nextAt.set(host, Math.max(at, nextAt.get(host) ?? 0) + spacingMs);
      if (gap > 0) await wait(gap, signal);
      if (signal.aborted) throw new ProviderError('cancelled', 'Cancelled.');
      let response: HttpResponse;
      try {
        response = await fetcher(current.href, {
          signal, redirect: 'manual', credentials: 'omit',
          headers: { 'User-Agent': USER_AGENT, Accept: options.accept ?? '*/*' },
        });
      } catch (cause) {
        if (signal.aborted) throw new ProviderError('cancelled', 'Cancelled.');
        throw errorOf(cause);
      }
      if (redirects.has(response.status)) {
        void response.body?.getReader().cancel().catch(() => undefined);
        const location = response.headers.get('location');
        let target: URL | undefined;
        try { target = location ? safeUrl(new URL(location, current).href) : undefined; } catch { target = undefined; }
        // Metadata may move only within the provider's own URL shapes; files only to the exact reported location.
        const permitted = !!target && cleanPath(target) && (options.redirectRoutes
          ? !target.search && options.redirectRoutes.some(route => route.host === target!.hostname.toLowerCase() && route.path === decodedPath(target!))
          : allowed.includes(target.hostname.toLowerCase()) && paths.some(path => path.test(target!.href)));
        if (!target || !permitted) {
          throw new ProviderError('redirect', 'The site redirected to an unexpected address.', 0, response.status);
        }
        current = target;
        continue;
      }
      if (response.status < 200 || response.status > 299) {
        const retry = retryDelay(response.headers.get('retry-after'));
        const pause = [403, 429, 503].includes(response.status) ? Math.max(retry, 60_000) : retry;
        if (pause) cooling.set(host, clockNow() + pause);
        let detail = '';
        try {
          const text = strFromU8(await readBody(response, signal, 8192));
          detail = (/"error"\s*:\s*"([^"]{1,160})"/.exec(text)?.[1] ?? '').trim();
        } catch { /* the status is the error */ }
        throw statusError(response.status, detail, pause);
      }
      const bytes = await readBody(response, signal, options.maxBytes ?? 1024 * 1024, options.onProgress);
      return {
        bytes, status: response.status, finalUrl: current.href,
        contentType: response.headers.get('content-type') ?? undefined,
        disposition: response.headers.get('content-disposition') ?? undefined,
      };
    }
    throw new ProviderError('redirect', 'Too many redirects.');
  }

  return {
    cooldown: host => { const at = clockNow(); return Math.max(0, (cooling.get(host) ?? 0) - at); },
    forProvider({ hosts, paths, spacingMs }) {
      const allowed = hosts.map(host => host.toLowerCase());
      const http: ProviderHttp = {
        bytes: (url, options) => request(url, options, allowed, paths, spacingMs),
        async text(url, options) {
          const { bytes } = await request(url, { accept: 'text/html, application/json;q=0.9', ...options }, allowed, paths, spacingMs);
          return strFromU8(bytes).replace(/^\uFEFF/, '');
        },
        async json(url, options) {
          const text = await http.text(url, { accept: 'application/json', ...options });
          try { return JSON.parse(text.trim()); } catch { throw new ProviderError('invalid_response', 'The site returned an unreadable response.'); }
        },
        pause(ms) {
          const until = clockNow() + Math.max(0, Math.min(ms, 3_600_000));
          for (const host of allowed) cooling.set(host, Math.max(cooling.get(host) ?? 0, until));
        },
      };
      return http;
    },
  };
}

export const MIDI_LIMIT = MAX_BYTES;
