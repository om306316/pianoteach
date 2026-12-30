import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as wait } from 'node:timers/promises';
import { replayPort } from '../../tests/midi/replay';
import type { LibraryPiece, Song } from '../../src/contracts';
import { openTestRepository } from '../../src/data/testing';
import { createDownloads, type ReadyMidi } from '../../src/discovery/downloads';
import { importDraft, ownedPiece } from '../../src/discovery/draft';
import { createHttp, type Fetcher } from '../../src/discovery/http';
import { createOrchestrator, type SearchSnapshot } from '../../src/discovery/orchestrator';
import { providers } from '../../src/discovery/providers';
import type { RankedResult } from '../../src/discovery/rank';
import { createLesson } from '../../src/engine';
import { provenanceOf, withProvenance } from '../../src/import/provenance';
import { finalizeScore } from '../../src/import/review';
import { PracticeTransport } from '../../src/practice/transport';

// Live evidence for docs/MIDI_DOWNLOAD_TEST_RESULTS.md. Runs the app's own engine against the real providers,
// spaced and limited, then downloads, checks, imports and plays one direct file per query in an in-memory Library.
// Evidence and downloaded files go to ignored test-results/midi-search/ only. Nothing is committed.
//
//   node --import tsx tools/content/search-midi.ts --live [--controls] [--each-provider] [--query "Title"]
//
// --each-provider downloads the best direct file from every provider that returned one, not just the top result.

const queries = [
  'Harry Potter', 'Orange — Your Lie in April', 'Merry-Go-Round of Life', 'Canon in D', 'River Flows in You',
  'Interstellar', 'Naruto', 'One Piece', 'Für Elise', 'Tum Hi Ho', 'Clair de Lune', 'La Campanella',
];
// Known files used as live controls. Each must still be found through search, never fetched directly.
const controls: { query: string; pick: (r: RankedResult) => boolean; label: string }[] = [
  { query: 'Electricity', label: 'MIDIsss documented API, id 138', pick: r => r.id === 'midisss:138' },
  { query: 'Für Elise', label: 'Internet Archive CC BY 4.0 item by Chordzy',
    pick: r => r.id.startsWith('archive:chordzy-sheet-music-ludwig-van-beethoven-fur-elise-piano/') },
  { query: 'Chopin Waltz', label: 'GitHub pinned CC0 practice take', pick: r => r.providerId === 'github' },
  { query: 'Canon in D', label: 'Mutopia reviewed edition 1700', pick: r => r.id === 'mutopia:1700' },
  { query: 'Für Elise', label: 'Pianovera CC0 edition', pick: r => r.id === 'pianovera:fur-elise' },
  { query: 'Clair de Lune', label: 'Pianovera CC0 edition', pick: r => r.id === 'pianovera:clair-de-lune' },
  { query: 'La Campanella', label: 'MAESTRO pinned performance', pick: r => r.providerId === 'maestro' },
  { query: 'Für Elise', label: 'Lakh Clean pinned Fur_Elise.2.mid', pick: r => r.id === 'lakh:Ludwig_van_Beethoven/Fur_Elise.2.mid' },
  { query: 'Für Elise', label: 'MIDI Collection song 48474 via sitemap', pick: r => r.id === 'midicollection:48474' },
];
const gapMs = 7_000;

const fetcher: Fetcher = async (url, init) => {
  const response = await fetch(url, init);
  return { status: response.status, url: response.url || url, headers: response.headers, body: response.body };
};

function summary(snapshot: SearchSnapshot) {
  return {
    providersQueried: snapshot.providers.map(p => p.name),
    providersWithResults: snapshot.providers.filter(p => p.count > 0).map(p => `${p.name} (${p.count})`),
    providerStates: snapshot.providers.map(p => ({ id: p.id, state: p.state, count: p.count, hasMore: p.hasMore, error: p.error, warnings: p.warnings })),
    results: snapshot.results.length,
    directDownloads: snapshot.results.filter(r => r.downloadable).length,
    sourcePageOnly: snapshot.results.filter(r => !r.downloadable).length,
    top: snapshot.results.slice(0, 12).map(r => ({
      id: r.id, provider: r.providerName, title: r.title, creator: r.artist ?? r.composer, context: r.context, access: r.accessMethod,
      downloadable: r.downloadable, licence: r.licence, arrangement: r.arrangement, bytes: r.fileSizeBytes, page: r.sourcePageUrl, score: r.score,
    })),
  };
}

// The same Library path as Discover → ScoreReview → studio.saveSong, then the app's practice transport in Demo.
async function importAndPlay(result: RankedResult, file: ReadyMidi, db: DatabaseSync, library: LibraryPiece[]) {
  const repo = await openTestRepository(db);
  const draft = importDraft(result, file, library);
  const song = withProvenance(finalizeScore(draft.song, draft.song.title, draft.song.tempo, false), provenanceOf(draft.rights, draft.song, 'midi'));
  await repo.saveSong(song, [], draft.originalMidi);
  const loaded = await (await openTestRepository(db)).load();
  const saved: Song | undefined = loaded.songs.find(s => s.id === song.id);
  assert.ok(saved, 'saved song is in My Library');
  assert.equal(saved.metadata.midi?.sha256, file.sha256);
  const original = db.prepare('SELECT original FROM midi_sources WHERE sha256 = ?').get(file.sha256)?.original as Uint8Array;
  assert.equal(createHash('sha256').update(original).digest('hex'), file.sha256, 'original bytes stored unchanged');
  assert.throws(() => importDraft(result, file, loaded.songs), /already in My Library/);
  const audio = replayPort();
  const run = new PracticeTransport(saved, { mode: 'demo', countInBeats: 0 }, audio.port);
  run.play({ source: 'touch', sound: 'app', metronome: false });
  const started = audio.scores.length;
  audio.at(file.facts.durationMs + 2_000);
  run.pulse();
  library.push(saved);
  return {
    inLibrary: true, libraryId: saved.id, provenance: saved.metadata.provenance,
    demoEvents: createLesson(saved, { mode: 'demo' }).events.length, waitEvents: createLesson(saved, { mode: 'wait' }).events.length,
    playback: { scoresStarted: started, scheduledValues: audio.scores[0]?.data.length ?? 0, endMs: audio.scores[0]?.endMs, finished: run.finished() },
    duplicateRefused: true,
  };
}

async function live() {
  const only = process.argv.indexOf('--query');
  const useControls = process.argv.includes('--controls');
  const eachProvider = process.argv.includes('--each-provider');
  const jobs: { query: string; control?: (typeof controls)[number] }[] = only > 0 ? [{ query: process.argv[only + 1] }]
    : useControls ? controls.map(control => ({ query: control.query, control })) : queries.map(query => ({ query }));
  const list = jobs.map(job => job.query);
  const http = createHttp(fetcher);
  const search = createOrchestrator({ http, providers });
  const downloads = createDownloads({ http, providers, retries: 1 });
  const run = new Date().toISOString().replace(/[:.]/g, '-');
  const folder = join('test-results', 'midi-search', run);
  mkdirSync(join(folder, 'files'), { recursive: true });
  const db = new DatabaseSync(':memory:');
  const library: LibraryPiece[] = [];
  const evidence: unknown[] = [];
  console.log(JSON.stringify({ started: new Date().toISOString(), providers: providers.map(p => p.id), queries: list }));
  for (const [index, { query, control }] of jobs.entries()) {
    if (index) await wait(gapMs);
    const started = Date.now();
    const progressMs: Record<string, Record<string, number>> = {};
    let firstFileMs: number | undefined;
    const snapshot = await search.search(query, update => {
      const ms = Date.now() - started;
      if (update.results.some(r => r.downloadable)) firstFileMs ??= ms;
      for (const p of update.providers) {
        const times = progressMs[p.id] ??= {};
        if (p.progress) times[p.progress.completed] ??= ms;
        if (p.state !== 'searching') times[p.state] ??= ms;
      }
    }).done;
    const row: Record<string, unknown> = { query, searchedAt: new Date(started).toISOString(), ms: Date.now() - started, firstFileMs, progressMs, ...summary(snapshot) };
    const picks = control ? [snapshot.results.find(control.pick)]
      : eachProvider ? [...new Map(snapshot.results.filter(r => r.downloadable).reverse().map(r => [r.providerId, r])).values()].reverse()
        : [snapshot.results.find(r => r.downloadable)];
    row.control = control?.label;
    const attempts: unknown[] = [];
    for (const chosen of picks) {
      if (!chosen) {
        attempts.push({ download: control ? 'control result not found in this search' : 'no direct download among the results' });
        continue;
      }
      if (!chosen.downloadable) {
        attempts.push({ download: `chosen result is not downloadable (${chosen.accessMethod})` });
        continue;
      }
      const attempt: Record<string, unknown> = {};
      try {
        const file = await downloads.start(chosen);
        const name = `${chosen.providerId}-${file.sha256.slice(0, 12)}-${file.fileName.replace(/[^\w.-]+/g, '_')}`;
        writeFileSync(join(folder, 'files', name), file.bytes);
        attempt.download = {
          result: chosen.id, provider: chosen.providerName, title: chosen.title, finalUrl: file.finalUrl, fileName: file.fileName,
          bytes: file.bytes.length, sha256: file.sha256, checksumVerified: file.verified ?? 'none published', sameAs: file.sameAs,
          rights: file.rights, binaryValidation: 'passed', parser: 'passed', facts: file.facts, savedAs: join(folder, 'files', name),
        };
        attempt.import = ownedPiece(library, file.sha256)
          ? { inLibrary: true, note: 'already imported by an earlier query; duplicate refused' }
          : await importAndPlay(chosen, file, db, library);
      } catch (cause) {
        const error = cause as { code?: string; message?: string };
        attempt.download = { result: chosen.id, failed: error.code ?? 'error', message: error.message };
      }
      attempts.push(attempt);
    }
    Object.assign(row, attempts.length === 1 ? attempts[0] : { downloads: attempts });
    evidence.push(row);
    console.log(JSON.stringify(row));
    writeFileSync(join(folder, 'evidence.json'), JSON.stringify({ run, providers: providers.map(p => p.id), evidence }, null, 2));
  }
  db.close();
  console.log(JSON.stringify({ finished: new Date().toISOString(), evidence: join(folder, 'evidence.json') }));
}

if (process.argv.includes('--live')) void live().catch(cause => { console.error(cause); process.exitCode = 1; });
else console.log('Pass --live to query the real providers. See the header for options.');
