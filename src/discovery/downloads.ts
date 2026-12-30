import type { Song } from '../contracts';
import { parseMusicFile } from '../music';
import { MAX_BYTES } from '../music/common';
import { sha256Hex } from '../repertoire/bytes';
import { gitBlobSha, sha1Hex } from './digest';
import { midiFacts, type MidiFacts } from './facts';
import { cleanPath, errorOf, safeUrl, type ErrorCode, type HttpClient } from './http';
import { plain } from './providers/common';
import type { ConfirmedRights, MidiSearchProvider, MidiSearchResult } from './types';
import { sniffMidi, type MidiProblem } from './validate';

export type DownloadCode = ErrorCode | MidiProblem | 'unsupported' | 'mismatch' | 'truncated' | 'unreadable' | 'no_notes';

export interface ReadyMidi {
  resultId: string;
  providerId: string;
  providerName: string;
  title: string;
  // The original bytes exactly as received. Never decoded as text.
  bytes: Uint8Array;
  fileName: string;
  sha256: string;
  song: Song;
  facts: MidiFacts;
  finalUrl: string;
  retrievedAt: number;
  // A checksum the provider published and the bytes matched.
  verified?: 'sha256' | 'sha1' | 'gitBlob';
  // Another result that produced identical bytes.
  sameAs?: string;
  // Rights confirmed on the file's own page when it was resolved.
  rights?: ConfirmedRights;
}

export type DownloadState =
  | { phase: 'queued' }
  | { phase: 'downloading'; received: number; total?: number }
  | { phase: 'checking' }
  | { phase: 'ready'; file: ReadyMidi }
  | { phase: 'failed'; code: DownloadCode; message: string; retryable: boolean };

export class DownloadError extends Error {
  constructor(readonly code: DownloadCode, message: string, readonly retryable = false) { super(message); }
}

// Temporary on-device copies. Files leave the cache when imported, discarded or expired.
export interface MidiCache {
  write(sha256: string, bytes: Uint8Array): Promise<void>;
  read(sha256: string): Promise<Uint8Array | undefined>;
  remove(sha256: string): Promise<void>;
  // Keep only these files; remove everything else, including leftovers from an interrupted session.
  sweep(keep: ReadonlySet<string>): Promise<void>;
}

export interface CachedRecord {
  resultId: string; providerId: string; sha256: string; fileName: string; finalUrl: string; retrievedAt: number; rights?: ConfirmedRights;
}

// Only plain strings survive from stored or provider-reported rights.
export function cleanRights(value: unknown): ConfirmedRights | undefined {
  if (!value || typeof value !== 'object') return;
  const row = value as Record<string, unknown>;
  const text = (v: unknown, max: number) => typeof v === 'string' && v.trim() ? plain(v, max) : undefined;
  const restrictions = Array.isArray(row.restrictions) ? row.restrictions.map(v => text(v, 512)).filter((v): v is string => !!v).slice(0, 8) : undefined;
  const rights = { licence: text(row.licence, 200), restrictions: restrictions?.length ? restrictions : undefined, attribution: text(row.attribution, 512) };
  return rights.licence || rights.restrictions || rights.attribution ? rights : undefined;
}

export interface DownloadOptions {
  http: HttpClient;
  providers: readonly MidiSearchProvider[];
  cache?: MidiCache;
  // Download records survive a restart so a cached file is reused instead of fetched again.
  records?: { load(): Promise<CachedRecord[]>; save(records: CachedRecord[]): Promise<void> };
  clock?: { now(): number };
  timeoutMs?: number;
  retries?: number;
  retryDelayMs?: number;
  concurrency?: number;
  keep?: number;
  ttlMs?: number;
}

const retryable = new Set<DownloadCode>(['network', 'timeout', 'server', 'truncated']);
const midiAccept = 'audio/midi, audio/x-midi, audio/mid, application/x-midi, application/octet-stream;q=0.8, */*;q=0.1';

// File name from Content-Disposition (RFC 6266), else the provider's. Entities and paths are removed.
export function dispositionName(header: string | undefined, fallback: string) {
  let name: string | undefined;
  const star = header && /filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/.exec(header);
  if (star) { try { name = decodeURIComponent(star[1].trim()); } catch { name = undefined; } }
  name ??= header ? /filename\s*=\s*"([^"]{1,300})"|filename\s*=\s*([^;\s]{1,300})/i.exec(header)?.slice(1).find(Boolean) : undefined;
  const clean = plain((name ?? fallback).split(/[\\/]/).pop() ?? '', 160).replace(/[\u0000-\u001f<>:"|?*]/g, '').trim();
  const base = clean || plain(fallback, 160) || 'download';
  return /\.midi?$/i.test(base) ? base : `${base.replace(/\.[a-z0-9]{1,5}$/i, '')}.mid`;
}

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(new DownloadError('cancelled', 'Cancelled.'));
    const timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, ms);
    const stop = () => { clearTimeout(timer); reject(new DownloadError('cancelled', 'Cancelled.')); };
    signal.addEventListener('abort', stop, { once: true });
  });
}

// Bytes → checked, parsed MIDI. The same checks run for fresh downloads and cached copies.
export function inspectDownload(result: MidiSearchResult, bytes: Uint8Array, details: {
  fileName: string; contentType?: string; finalUrl: string; retrievedAt: number;
  expectedBytes?: number; checksums?: MidiSearchResult['checksums']; rights?: ConfirmedRights;
}): ReadyMidi {
  const sniff = sniffMidi(bytes, details.contentType);
  if (sniff) throw new DownloadError(sniff.problem, sniff.message);
  if (details.expectedBytes !== undefined && details.expectedBytes !== bytes.length) {
    throw new DownloadError(bytes.length < details.expectedBytes ? 'truncated' : 'mismatch', bytes.length < details.expectedBytes
      ? 'The download ended early. Try again.' : 'The file differs from the source record. Nothing was imported.', bytes.length < details.expectedBytes);
  }
  const sha256 = sha256Hex(bytes);
  const sums = details.checksums ?? {};
  const checks = [
    ['sha256', sums.sha256, () => sha256] as const,
    ['sha1', sums.sha1, () => sha1Hex(bytes)] as const,
    ['gitBlob', sums.gitBlob, () => gitBlobSha(bytes)] as const,
  ].filter(([, expected]) => !!expected);
  for (const [, expected, actual] of checks) {
    if (actual() !== expected!.toLowerCase()) throw new DownloadError('mismatch', 'The file differs from the source record. Nothing was imported.');
  }
  let song: Song;
  try {
    song = parseMusicFile({ id: `import:web:${sha256}`, name: details.fileName, bytes });
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    if (/truncated/i.test(message)) throw new DownloadError('truncated', 'The MIDI file ends early. The download may have been cut off.', true);
    if (/no playable notes/i.test(message)) throw new DownloadError('no_notes', 'This MIDI has no notes to play.');
    throw new DownloadError('unreadable', `KeyFlow couldn’t read this MIDI: ${plain(message, 160)}`);
  }
  if (song.sourceType !== 'midi' || song.metadata.midi?.sha256 !== sha256) throw new DownloadError('unreadable', 'KeyFlow couldn’t read this MIDI.');
  if (!song.tracks.some(track => track.notes.length)) throw new DownloadError('no_notes', 'This MIDI has no notes to play.');
  song.title = plain(result.title, 200) || song.title;
  if (result.composer) song.composer = plain(result.composer, 200);
  return {
    resultId: result.id, providerId: result.providerId, providerName: result.providerName, title: song.title,
    bytes, fileName: details.fileName, sha256, song, facts: midiFacts(song), finalUrl: details.finalUrl, retrievedAt: details.retrievedAt,
    verified: checks[0]?.[0], rights: cleanRights(details.rights),
  };
}

export function createDownloads({
  http, providers, cache, records, clock = Date, timeoutMs = 45_000, retries = 1, retryDelayMs = 1500, concurrency = 2, keep = 12,
  ttlMs = 7 * 24 * 60 * 60_000,
}: DownloadOptions) {
  const states = new Map<string, DownloadState>();
  const jobs = new Map<string, { promise: Promise<ReadyMidi>; controller: AbortController }>();
  const listeners = new Set<() => void>();
  const clients = new Map(providers.map(p => [p.id, http.forProvider(p)]));
  const waiting: (() => void)[] = [];
  const dropped = new Set<string>();
  const writing = new Set<Promise<unknown>>();
  let saved: CachedRecord[] = [];
  let loaded: Promise<void> | undefined;
  let active = 0;
  let version = 0;

  const notify = () => { version++; listeners.forEach(listener => listener()); };
  const set = (id: string, state: DownloadState | undefined) => {
    if (state) states.set(id, state); else states.delete(id);
    notify();
  };

  function persist() {
    void records?.save(saved).catch(() => undefined);
  }

  function load() {
    loaded ??= (async () => {
      try {
        const now = clock.now();
        saved = (await records?.load() ?? []).filter(r => now - r.retrievedAt < ttlMs).slice(-keep);
        await cache?.sweep(new Set(saved.map(r => r.sha256)));
      } catch {
        saved = [];
      }
    })();
    return loaded;
  }

  function remember(file: ReadyMidi) {
    saved = [...saved.filter(r => r.resultId !== file.resultId), {
      resultId: file.resultId, providerId: file.providerId, sha256: file.sha256, fileName: file.fileName,
      finalUrl: file.finalUrl, retrievedAt: file.retrievedAt, ...(file.rights && { rights: file.rights }),
    }];
    const evicted = saved.slice(0, Math.max(0, saved.length - keep));
    saved = saved.slice(-keep);
    for (const record of evicted) {
      if (!saved.some(r => r.sha256 === record.sha256)) void cache?.remove(record.sha256).catch(() => undefined);
      if (states.get(record.resultId)?.phase === 'ready') set(record.resultId, undefined);
    }
    persist();
  }

  async function slot(signal: AbortSignal) {
    if (active < concurrency) { active++; return; }
    await new Promise<void>((resolve, reject) => {
      const go = () => { signal.removeEventListener('abort', stop); active++; resolve(); };
      const stop = () => {
        const index = waiting.indexOf(go);
        if (index >= 0) waiting.splice(index, 1);
        reject(new DownloadError('cancelled', 'Cancelled.'));
      };
      waiting.push(go);
      signal.addEventListener('abort', stop, { once: true });
    });
  }
  function release() {
    active--;
    waiting.shift()?.();
  }

  function drop(id: string, state: DownloadState | undefined) {
    dropped.add(id);
    const record = saved.find(r => r.resultId === id);
    if (!record && state?.phase !== 'ready') return;
    saved = saved.filter(r => r.resultId !== id);
    persist();
    const sha = state?.phase === 'ready' ? state.file.sha256 : record?.sha256;
    if (sha && !saved.some(r => r.sha256 === sha)) void cache?.remove(sha).catch(() => undefined);
  }

  async function fromCache(result: MidiSearchResult) {
    await load();
    const record = saved.find(r => r.resultId === result.id && r.providerId === result.providerId);
    if (!record || !cache) return;
    try {
      const bytes = await cache.read(record.sha256);
      if (!bytes) return;
      return inspectDownload(result, bytes, {
        fileName: record.fileName, finalUrl: record.finalUrl, retrievedAt: record.retrievedAt, checksums: { sha256: record.sha256 }, rights: record.rights,
      });
    } catch {
      void cache.remove(record.sha256).catch(() => undefined);
      return undefined;
    }
  }

  async function attempt(result: MidiSearchResult, provider: MidiSearchProvider, signal: AbortSignal): Promise<ReadyMidi> {
    const client = clients.get(provider.id)!;
    const info = await provider.getDownloadInfo?.(result, { signal, http: client });
    const url = info && safeUrl(info.url);
    if (!info || !url || !cleanPath(url)) throw new DownloadError('unsupported', 'This file can only be downloaded from its source page.');
    const fetched = await client.bytes(url.href, {
      signal, accept: midiAccept, maxBytes: MAX_BYTES,
      // No redirect is followed unless the provider reported the exact storage route for this file.
      redirectRoutes: info.redirectRoutes ?? [],
      onProgress: (received, total) => set(result.id, { phase: 'downloading', received, total: total ?? info.expectedBytes }),
    });
    set(result.id, { phase: 'checking' });
    return inspectDownload(result, fetched.bytes, {
      fileName: dispositionName(fetched.disposition, info.fileName), contentType: fetched.contentType, finalUrl: fetched.finalUrl,
      retrievedAt: clock.now(), expectedBytes: info.expectedBytes, checksums: info.checksums, rights: info.rights,
    });
  }

  async function run(result: MidiSearchResult, provider: MidiSearchProvider, controller: AbortController) {
    const cached = await fromCache(result);
    if (cached) return cached;
    if (controller.signal.aborted) throw new DownloadError('cancelled', 'Cancelled.');
    await slot(controller.signal);
    try {
      for (let round = 0; ; round++) {
        const attemptController = new AbortController();
        const stop = () => attemptController.abort();
        controller.signal.addEventListener('abort', stop, { once: true });
        let timedOut = false;
        const timer = setTimeout(() => { timedOut = true; attemptController.abort(); }, timeoutMs);
        try {
          set(result.id, { phase: 'downloading', received: 0, total: result.fileSizeBytes });
          return await attempt(result, provider, attemptController.signal);
        } catch (cause) {
          if (controller.signal.aborted) throw new DownloadError('cancelled', 'Cancelled.');
          const error = timedOut ? new DownloadError('timeout', 'The download took too long.', true)
            : cause instanceof DownloadError ? cause
              : (() => { const e = errorOf(cause); return new DownloadError(e.code, e.message, retryable.has(e.code)); })();
          if (round >= retries || !error.retryable) throw error;
          await wait(retryDelayMs, controller.signal);
        } finally {
          clearTimeout(timer);
          controller.signal.removeEventListener('abort', stop);
        }
      }
    } finally {
      release();
    }
  }

  function start(result: MidiSearchResult): Promise<ReadyMidi> {
    const running = jobs.get(result.id);
    if (running) return running.promise;
    const current = states.get(result.id);
    if (current?.phase === 'ready') return Promise.resolve(current.file);
    const provider = providers.find(p => p.id === result.providerId);
    if (!provider || !result.downloadable) {
      const error = new DownloadError('unsupported', 'This file can only be downloaded from its source page.');
      set(result.id, { phase: 'failed', code: error.code, message: error.message, retryable: false });
      return Promise.reject(error);
    }
    const controller = new AbortController();
    dropped.delete(result.id);
    set(result.id, { phase: 'queued' });
    const promise = run(result, provider, controller).then(file => {
      const twin = [...states.entries()].find(([id, state]) => id !== result.id && state.phase === 'ready' && state.file.sha256 === file.sha256);
      const ready = twin ? { ...file, sameAs: twin[0] } : file;
      set(result.id, { phase: 'ready', file: ready });
      const write = cache?.write(file.sha256, file.bytes).then(() => {
        if (!dropped.has(result.id)) return remember(ready);
        if (!saved.some(r => r.sha256 === file.sha256)) return cache.remove(file.sha256);
      }).catch(() => undefined);
      if (write) {
        writing.add(write);
        void write.finally(() => writing.delete(write));
      }
      return ready;
    }, (cause: unknown) => {
      const error = cause instanceof DownloadError ? cause : new DownloadError('invalid_response', errorOf(cause).message);
      if (error.code === 'cancelled') set(result.id, undefined);
      else set(result.id, { phase: 'failed', code: error.code, message: error.message, retryable: error.retryable || retryable.has(error.code) || error.code === 'rate_limited' });
      throw error;
    }).finally(() => { jobs.delete(result.id); });
    jobs.set(result.id, { promise, controller });
    return promise;
  }

  return {
    start,
    get: (id: string) => states.get(id),
    version: () => version,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    cancel(id: string) { jobs.get(id)?.controller.abort(); },
    cancelAll() { for (const job of jobs.values()) job.controller.abort(); },
    // Forget a ready download, e.g. after it was discarded. The temporary file is removed.
    discard(id: string) {
      const state = states.get(id);
      set(id, undefined);
      drop(id, state);
    },
    // After import the Library holds the original. Remove the temporary copy but keep showing the result as done.
    drop: (id: string) => drop(id, states.get(id)),
    // Downloads that were completed in an earlier session and can be reopened without the network.
    async cached() {
      await load();
      return saved.map(r => r.resultId);
    },
    // Erase local data: stop every download, then remove each temporary copy and its record.
    async clear() {
      for (const id of states.keys()) dropped.add(id);
      const running = [...jobs.values()];
      for (const job of running) job.controller.abort();
      await Promise.allSettled(running.map(job => job.promise));
      await Promise.allSettled([...writing]);
      await load();
      const files = new Set([...saved.map(r => r.sha256), ...[...states.values()].flatMap(s => s.phase === 'ready' ? [s.file.sha256] : [])]);
      saved = [];
      states.clear();
      notify();
      await records?.save([]);
      for (const sha of files) await cache?.remove(sha);
      await cache?.sweep(new Set());
    },
  };
}

export type Downloads = ReturnType<typeof createDownloads>;
