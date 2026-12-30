import { strFromU8 } from 'fflate';
import { MAX_BYTES } from '../music/common';
import { browserUrl } from './model';

type ResponseStream = Pick<Response, 'status' | 'redirected' | 'url'> & {
  headers: Pick<Headers, 'get'>;
  body: { getReader(): Pick<ReadableStreamDefaultReader<Uint8Array>, 'read' | 'releaseLock' | 'cancel'> } | null;
};
export type RequestFile = (url: string, options: {
  signal: AbortSignal; redirect: 'error'; credentials: 'omit'; headers: Record<string, string>;
}) => Promise<ResponseStream>;

const metadataRoots = [
  'https://public-api.wordpress.com/rest/v1.1/sites/kenziesmithpiano.com/posts/slug:free-anime-sheet-music?',
  'https://public-api.wordpress.com/rest/v1.1/sites/animemidi.wordpress.com/posts/slug:sheet-music-midi-files?',
  'https://api.github.com/repos/jkleinne/PianoSheets/git/trees/master?',
  'https://api.github.com/search/repositories?', 'https://archive.org/advancedsearch.php?',
  'https://commons.wikimedia.org/w/api.php?', 'https://wiby.me/json/?',
  'https://www.mutopiaproject.org/cgibin/make-table.cgi?',
];
const archiveFiles = 'https://archive.org/metadata/';
function metadataRoot(url: string) {
  if (/^https:\/\/archive\.org\/metadata\/[\w][\w.-]{0,199}\/files$/.test(url)) return archiveFiles;
  return metadataRoots.find(prefix => url.startsWith(prefix));
}

export function midiHost(url: string) {
  if (!browserUrl(url) || /(?:[?#]|\/\.{1,2}\/|%(?:25|2e|2f|5c|00))/i.test(url)) return;
  if (/^https:\/\/www\.mutopiaproject\.org\/ftp\/(?:[\w.+()%-]+\/)+[\w.+()%-]+\.midi?$/i.test(url)) return 'Mutopia';
  if (/^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/[a-f0-9]\/[a-f0-9]{2}\/[^/]+\.midi?$/i.test(url)) return 'Wikimedia Commons';
  return undefined;
}

export class SourceError extends Error {
  constructor(message: string, readonly retryMs = 0) { super(message); }
}

const retryAfter = new WeakMap<RequestFile, Map<string, number>>();

// Expo's native fetch supports both redirect:error and streaming. Do not substitute RN's buffering fetch.
export async function readResponse(request: RequestFile, url: string, signal: AbortSignal, midi = false) {
  if (!(midi ? midiHost(url) : browserUrl(url) && metadataRoot(url))) {
    throw new SourceError('Unsupported source address.');
  }
  if (signal.aborted) throw new SourceError('Cancelled.');
  const host = url.split('/')[2];
  const blocked = (retryAfter.get(request)?.get(host) ?? 0) - Date.now();
  if (blocked > 0) throw new SourceError(`Please wait ${Math.ceil(blocked / 1000)}s before trying this site.`, blocked);
  const response = await request(url, {
    signal, redirect: 'error', credentials: 'omit',
    headers: { 'User-Agent': 'KeyFlow/0.1 (https://github.com/om306316/pianoteach)', Accept: midi
      ? 'audio/midi, audio/x-midi, application/octet-stream' : 'application/json, text/html;q=0.8' },
  });
  const reader = response.body?.getReader();
  const limit = midi ? MAX_BYTES : 1024 * 1024;
  let done = false;
  try {
    if (response.redirected || response.url !== url) throw new SourceError('Unexpected redirect.');
    if (response.status !== 200) {
      const retry = response.headers.get('retry-after');
      const delay = retry && !/^\d+$/.test(retry) ? Date.parse(retry) - Date.now() : Number(retry) * 1000;
      const cooldown = Math.max(Number.isFinite(delay) ? delay : 0, [403, 429, 503].includes(response.status) ? 60_000 : 0);
      if (cooldown) {
        const hosts = retryAfter.get(request) ?? new Map<string, number>();
        hosts.set(host, Date.now() + cooldown);
        retryAfter.set(request, hosts);
      }
      throw new SourceError(`HTTP ${response.status}${cooldown ? ' · try again later' : ''}`, cooldown);
    }
    if (!reader) throw new SourceError('Empty response.');
    if (Number(response.headers.get('content-length')) > limit) throw new SourceError('File is too large.');
    if (midi && /(?:text\/|html|json|xml|pdf|zip|image\/)/i.test(response.headers.get('content-type') ?? '')) {
      throw new SourceError('The source returned a page or a different format, not MIDI.');
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (!signal.aborted) {
      const step = await reader.read();
      if (step.done) { done = true; break; }
      size += step.value.byteLength;
      if (size > limit) throw new SourceError('File is too large.');
      chunks.push(step.value);
    }
    if (signal.aborted) throw new SourceError('Cancelled.');
    const bytes = new Uint8Array(size);
    let start = 0;
    for (const chunk of chunks) { bytes.set(chunk, start); start += chunk.byteLength; }
    return bytes;
  } finally {
    if (!done) void reader?.cancel().catch(() => undefined);
    reader?.releaseLock();
  }
}

export function withDeadline<T>(parent: AbortSignal, ms: number, task: (signal: AbortSignal) => Promise<T>) {
  const controller = new AbortController();
  let timedOut = false;
  const abort = () => controller.abort();
  const timer = setTimeout(() => { timedOut = true; abort(); }, ms);
  const stopped = new Promise<never>((_, reject) => {
    controller.signal.addEventListener('abort', () => reject(new SourceError(timedOut ? 'Timed out.' : 'Cancelled.')), { once: true });
  });
  parent.addEventListener('abort', abort, { once: true });
  if (parent.aborted) abort();
  return Promise.race([stopped, Promise.resolve().then(() => task(controller.signal))]).finally(() => {
    clearTimeout(timer);
    parent.removeEventListener('abort', abort);
  });
}

export type ReadMetadata = (url: string) => Promise<string>;

// Only public metadata, in memory. Each provider has a fixed path and budget; never retry a refusal.
export function metadataReader(fetcher: RequestFile) {
  const next = new Map<string, number>();
  return (signal: AbortSignal): ReadMetadata => async url => {
    const key = metadataRoot(url);
    if (!key) throw new SourceError('Unsupported metadata address.');
    const wait = (next.get(key) ?? 0) - Date.now();
    if (wait > 2500) throw new SourceError(`Please wait ${Math.ceil(wait / 1000)}s before searching this source.`);
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
    if (signal.aborted) throw new SourceError('Cancelled.');
    next.set(key, Date.now() + (key.includes('/search/repositories') ? 6500 : 1200));
    const data = await readResponse(fetcher, url, signal);
    return strFromU8(data).replace(/^\uFEFF/, '');
  };
}
