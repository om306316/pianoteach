import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as wait } from 'node:timers/promises';
import { openTestRepository } from '../../src/data/testing';
import { checkMidi } from '../../src/discovery/download';
import { providers } from '../../src/discovery/providers';
import { createSearch } from '../../src/discovery/search';
import { createLesson } from '../../src/engine';
import { provenanceOf, withProvenance } from '../../src/import/provenance';
import { finalizeScore } from '../../src/import/review';
import { analyzeMidi } from '../../src/music';

const titles = [
  "Harry Potter — Hedwig's Theme", 'Your Lie in April — Orange', 'Your Lie in April — Again',
  'Your Lie in April — Hikaru Nara', "Howl's Moving Castle — Merry-Go-Round of Life", 'Your Name — Sparkle',
  'River Flows in You', "Mariage d'Amour", 'Canon in D', 'Interstellar — Time', 'Tum Hi Ho', 'Another Love',
  'Secret Base', 'Mother Sea', 'Valse di Fantastica',
];

async function live() {
  const client = createSearch(fetch);
  const queries = process.argv.includes('--canon-only') ? ['Canon in D'] : titles;
  console.log(JSON.stringify({ started: new Date().toISOString(), adapters: providers.map(p => p.id) }));
  for (const [index, query] of queries.entries()) {
    if (index) await wait(7100);
    const result = await client.search(query, () => {});
    const items = result.groups.flatMap(g => g.versions);
    const direct = items.filter(i => i.access === 'direct');
    const sources = providers.map(provider => {
      const row = result.sources.find(item => item.id === provider.id)!;
      return row.error || row.count;
    });
    console.log(JSON.stringify({ query, sources, results: items.length, midiListings: items.filter(i => i.format === 'midi').length,
      direct: direct.length, external: items.length - direct.length, hits: items.map(item => ({
        source: item.sourceName, title: item.title, url: item.sourceUrl, status: item.access, licence: item.licenceStatus,
        format: item.format, bytesListed: item.fileSize, warning: item.warning,
      })) }));
    if (query !== 'Canon in D' || !process.argv.includes('--check-canon')) continue;
    const canon = direct.find(item => item.sourceName === 'Mutopia' && item.licenceStatus === 'verified'
      && item.sourceUrl.endsWith('piece-info.cgi?id=1700'));
    if (!canon) { console.error('Reviewed edition not found; no file requested.'); process.exitCode = 1; continue; }
    const db = new DatabaseSync(':memory:');
    try {
      const repo = await openTestRepository(db);
      const draft = await checkMidi(canon, fetch, new AbortController().signal, `import:${randomUUID()}`, []);
      const song = withProvenance(finalizeScore(draft.song, draft.song.title, draft.song.tempo, false),
        provenanceOf(draft.rights, draft.song, 'midi'));
      const analysis = analyzeMidi(song);
      await repo.saveSong(song, [], draft.originalMidi);
      const saved = (await (await openTestRepository(db)).load()).songs[0];
      assert.deepEqual(saved.tracks, JSON.parse(JSON.stringify(song.tracks)));
      assert.equal(saved.metadata.midi?.sha256, canon.sha256);
      assert.equal(saved.metadata.provenance?.sourceUrl, canon.sourceUrl);
      assert.deepEqual(db.prepare('SELECT original FROM midi_sources').get()?.original, draft.originalMidi);
      await assert.rejects(repo.saveSong({ ...song, id: 'import:duplicate' }, [], draft.originalMidi), /already in My Library/);
      console.log(JSON.stringify({ imported: saved.title, format: saved.sourceType, opening: saved.tempo, bytes: draft.originalMidi.length,
        sha256: saved.metadata.midi?.sha256, tracks: saved.tracks.length, notes: analysis.metrics.noteCount,
        duration: analysis.metrics.durationMs, difficulty: analysis.difficulty, demoEvents: createLesson(saved, { mode: 'demo' }).events.length,
        waitEvents: createLesson(saved, { mode: 'wait' }).events.length, duplicateRejected: true }));
    } finally { db.close(); }
  }
}

if (!process.argv.includes('--live')) throw new Error('Pass --live for public metadata searches. --check-canon explicitly selects the reviewed publisher MIDI.');
void live();
