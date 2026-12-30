import { createHash } from 'node:crypto';
import { MAX_BYTES } from '../../../src/music/common';
import { checkDownloadUrl, PolicyError, type UrlRule } from './policy';
import { inspectSmf, MidiFileError, type SmfInfo } from './smf';
import type { Expected } from './types';

export const USER_AGENT = 'KeyFlow-content-audit/1.0 (host-side MIDI source discovery; repository om306316/pianoteach)';

// transient: worth retrying. permanent: retrying cannot help. cancelled: the caller stopped.
export type DownloadErrorKind = 'transient' | 'permanent' | 'cancelled';

export class DownloadError extends Error {
  attempts = 0;
  constructor(
    readonly kind: DownloadErrorKind,
    readonly code: string,
    message: string,
    readonly status?: number,
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = 'DownloadError';
  }
}

export interface DownloadEvent {
  type: 'request' | 'redirect' | 'retry' | 'complete';
  url: string;
  attempt: number;
  detail?: string;
  delayMs?: number;
}

export interface DownloadOptions {
  rules: readonly UrlRule[];
  expected?: Expected;
  maxBytes?: number;
  retries?: number;
  backoffMs?: number;
  maxBackoffMs?: number;
  timeoutMs?: number;
  maxRedirects?: number;
  signal?: AbortSignal;
  fetch?: typeof fetch;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  userAgent?: string;
  onEvent?: (event: DownloadEvent) => void;
  now?: () => Date;
}

export interface Hashes {
  sha256: string;
  sha1: string;
  gitBlobSha1: string;
}

export interface Downloaded extends Hashes {
  bytes: Uint8Array;
  smf: SmfInfo;
  url: string;
  finalUrl: string;
  redirects: string[];
  status: number;
  contentType: string | null;
  etag: string | null;
  lastModified: string | null;
  attempts: number;
  retrievedAt: string;
  matched: string[];
}

export function hashes(bytes: Uint8Array): Hashes {
  const blob = createHash('sha1');
  blob.update(`blob ${bytes.byteLength}\0`);
  blob.update(bytes);
  return {
    sha256: createHash('sha256').update(bytes).digest('hex'),
    sha1: createHash('sha1').update(bytes).digest('hex'),
    gitBlobSha1: blob.digest('hex'),
  };
}

// Checks every pinned value that is present; at least one hash is required by approvals.
export function verifyExpected(bytes: Uint8Array, digest: Hashes, expected: Expected = {}): string[] {
  const matched: string[] = [];
  if (expected.bytes !== undefined) {
    if (bytes.byteLength !== expected.bytes) {
      throw new DownloadError('permanent', 'size-mismatch', `Expected ${expected.bytes} bytes, received ${bytes.byteLength}.`);
    }
    matched.push('bytes');
  }
  for (const key of ['sha256', 'sha1', 'gitBlobSha1'] as const) {
    const want = expected[key];
    if (want === undefined) continue;
    if (digest[key] !== want) {
      throw new DownloadError('permanent', 'hash-mismatch', `${key} mismatch: expected ${want}, received ${digest[key]}.`);
    }
    matched.push(key);
  }
  return matched;
}

export function validateMidiBytes(bytes: Uint8Array, maxBytes = MAX_BYTES): SmfInfo {
  if (bytes.byteLength > maxBytes) {
    throw new DownloadError('permanent', 'oversize', `The file is larger than ${maxBytes} bytes.`);
  }
  try {
    return inspectSmf(bytes);
  } catch (error) {
    if (error instanceof MidiFileError) throw new DownloadError('permanent', error.code, error.message);
    throw error;
  }
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal!.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function retryAfter(header: string | null, now: Date): number | undefined {
  if (!header) return undefined;
  if (/^\d+$/.test(header.trim())) return Number(header.trim()) * 1000;
  const at = Date.parse(header);
  return Number.isNaN(at) ? undefined : Math.max(0, at - now.getTime());
}

const TRANSIENT_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

async function discard(response: Response) {
  try {
    await response.body?.cancel();
  } catch {
    // The body is unused; a failed cancel must not hide the real outcome.
  }
}

// Streams with a running size cap so an oversized or endless body never fills memory.
export async function readCapped(response: Response, maxBytes: number, signal: AbortSignal): Promise<Uint8Array> {
  if (signal.aborted) {
    await discard(response);
    throw signal.reason;
  }
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const onAbort = () => { reader.cancel(signal.reason).catch(() => undefined); };
  signal.addEventListener('abort', onAbort, { once: true });
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try {
        chunk = await reader.read();
      } catch (error) {
        if (signal.aborted) throw signal.reason;
        throw transport(error);
      }
      if (signal.aborted) throw signal.reason;
      const { done, value } = chunk;
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new DownloadError('permanent', 'oversize', `The response exceeded ${maxBytes} bytes.`);
      }
      chunks.push(value);
    }
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

// Failures of the connection itself (fetch or body stream) are worth retrying.
function transport(error: unknown): unknown {
  const name = (error as { name?: string })?.name;
  if (error instanceof DownloadError || name === 'TimeoutError' || name === 'AbortError') return error;
  const message = error instanceof Error ? error.message : String(error);
  return new DownloadError('transient', 'network', `Network error: ${message}`);
}

function classify(error: unknown, caller?: AbortSignal): DownloadError {
  if (caller?.aborted) return new DownloadError('cancelled', 'cancelled', 'The download was cancelled.');
  if (error instanceof DownloadError) return error;
  if (error instanceof PolicyError) return new DownloadError('permanent', 'unapproved-url', error.message);
  const name = (error as { name?: string })?.name;
  if (name === 'TimeoutError') return new DownloadError('transient', 'timeout', 'The request timed out.');
  // Anything else is a defect in the tool, never a reason to retry.
  const message = error instanceof Error ? error.message : String(error);
  return new DownloadError('permanent', 'internal', `Internal error: ${message}`);
}

async function attempt(url: string, options: Required<Pick<DownloadOptions,
  'rules' | 'maxBytes' | 'timeoutMs' | 'maxRedirects' | 'userAgent' | 'now'>> & DownloadOptions, attemptNo: number) {
  const timeout = AbortSignal.timeout(options.timeoutMs);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  const fetchImpl = options.fetch ?? fetch;
  const redirects: string[] = [];
  let current = url;
  for (let hop = 0; ; hop++) {
    options.onEvent?.({ type: 'request', url: current, attempt: attemptNo });
    let response: Response;
    try {
      response = await fetchImpl(current, {
        redirect: 'manual',
        signal,
        headers: {
          'user-agent': options.userAgent,
          accept: 'audio/midi, audio/x-midi, application/octet-stream;q=0.9, */*;q=0.1',
          'accept-encoding': 'identity',
        },
      });
    } catch (error) {
      throw transport(error);
    }
    if (response.status >= 300 && response.status < 400) {
      await discard(response);
      const location = response.headers.get('location');
      if (!location) throw new DownloadError('permanent', 'redirect-without-location', `HTTP ${response.status} without a Location header.`, response.status);
      if (hop >= options.maxRedirects) throw new DownloadError('permanent', 'too-many-redirects', `More than ${options.maxRedirects} redirects.`, response.status);
      const next = new URL(location, current).href;
      try {
        checkDownloadUrl(next, options.rules);
      } catch (error) {
        throw new DownloadError('permanent', 'redirect-unapproved', `Refused redirect to ${next}: ${(error as Error).message}`, response.status);
      }
      options.onEvent?.({ type: 'redirect', url: next, attempt: attemptNo });
      redirects.push(next);
      current = next;
      continue;
    }
    if (!response.ok) {
      await discard(response);
      const transient = TRANSIENT_STATUS.has(response.status);
      throw new DownloadError(transient ? 'transient' : 'permanent', `http-${response.status}`,
        `HTTP ${response.status} from ${current}.`, response.status,
        transient ? retryAfter(response.headers.get('retry-after'), options.now()) : undefined);
    }
    // A full download is exactly HTTP 200 without range metadata, even if a partial body parses.
    const range = response.headers.get('content-range');
    if (response.status === 206 || range !== null) {
      await discard(response);
      throw new DownloadError('permanent', 'partial-content',
        `Expected the complete file but received HTTP ${response.status}${range !== null ? ` with Content-Range ${range}` : ''}.`, response.status);
    }
    if (response.status !== 200) {
      await discard(response);
      throw new DownloadError('permanent', `http-${response.status}`, `Expected HTTP 200, received ${response.status}.`, response.status);
    }
    const contentType = response.headers.get('content-type');
    if (contentType && /^\s*(text\/html|application\/xhtml\+xml)/i.test(contentType)) {
      await discard(response);
      throw new DownloadError('permanent', 'html', `The server returned ${contentType}, not MIDI.`, response.status);
    }
    const declared = response.headers.get('content-length');
    const length = declared !== null && /^\d+$/.test(declared) ? Number(declared) : undefined;
    if (length !== undefined && length > options.maxBytes) {
      await discard(response);
      throw new DownloadError('permanent', 'oversize', `Content-Length ${length} exceeds ${options.maxBytes} bytes.`, response.status);
    }
    const bytes = await readCapped(response, options.maxBytes, signal);
    const encoding = response.headers.get('content-encoding');
    if (length !== undefined && (!encoding || encoding === 'identity') && bytes.byteLength !== length) {
      throw new DownloadError('transient', 'partial', `Received ${bytes.byteLength} of ${length} bytes.`, response.status);
    }
    const smf = validateMidiBytes(bytes, options.maxBytes);
    const digest = hashes(bytes);
    const matched = verifyExpected(bytes, digest, options.expected);
    return {
      bytes, smf, ...digest, url, finalUrl: current, redirects, status: response.status, contentType,
      etag: response.headers.get('etag'), lastModified: response.headers.get('last-modified'), matched,
    };
  }
}

export async function downloadMidi(url: string, options: DownloadOptions): Promise<Downloaded> {
  // Explicit undefined (for example an omitted CLI option) must not erase a default.
  const given = Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined)) as DownloadOptions;
  const settings = {
    maxBytes: MAX_BYTES, retries: 3, backoffMs: 750, maxBackoffMs: 30_000, timeoutMs: 30_000, maxRedirects: 3,
    userAgent: USER_AGENT, now: () => new Date(), ...given,
  };
  const pause = settings.sleep ?? sleep;
  try {
    checkDownloadUrl(url, settings.rules);
  } catch (error) {
    throw classify(error);
  }
  if (settings.expected?.bytes !== undefined && settings.expected.bytes > settings.maxBytes) {
    throw new DownloadError('permanent', 'oversize', `The pinned size ${settings.expected.bytes} exceeds ${settings.maxBytes} bytes.`);
  }
  for (let attemptNo = 1; ; attemptNo++) {
    if (settings.signal?.aborted) {
      const cancelled = new DownloadError('cancelled', 'cancelled', 'The download was cancelled.');
      cancelled.attempts = attemptNo - 1;
      throw cancelled;
    }
    try {
      const result = await attempt(url, settings, attemptNo);
      settings.onEvent?.({ type: 'complete', url: result.finalUrl, attempt: attemptNo });
      return { ...result, attempts: attemptNo, retrievedAt: settings.now().toISOString() };
    } catch (raw) {
      const error = classify(raw, settings.signal);
      error.attempts = attemptNo;
      if (error.kind !== 'transient' || attemptNo > settings.retries) throw error;
      const delayMs = Math.min(settings.maxBackoffMs,
        error.retryAfterMs ?? settings.backoffMs * 2 ** (attemptNo - 1));
      settings.onEvent?.({ type: 'retry', url, attempt: attemptNo, detail: error.code, delayMs });
      try {
        await pause(delayMs, settings.signal);
      } catch {
        const cancelled = new DownloadError('cancelled', 'cancelled', 'The download was cancelled while waiting to retry.');
        cancelled.attempts = attemptNo;
        throw cancelled;
      }
    }
  }
}
