import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { particleLifetime, preferencesSchema, selectedEffect, selectedLight, selectLook, type VisualizerPreferences } from '../contracts';
import { pianoPart, privateCard } from '../import/privateMidi';
import { parseMusicFile } from '../music';
import { performanceFromScore } from '../music/scoreMidi';
import { bundledScore, loadBundledArrangement } from '../repertoire/arrangements';
import { withFiledShelves } from '../repertoire/filing';
import { transposedPracticeCopy } from '../repertoire/transpose';
import { MAX_BACKUP_BYTES, type Backup } from './backup';
import { checkpoint, database, song } from './fixtures';
import { migrations } from './sqlite';
import { openTestRepository } from './testing';

function packItem(bytes: Uint8Array) {
  const piece = pianoPart(bytes, createHash('sha256').update(bytes).digest('hex'), 'practice.mid');
  return privateCard({ ...piece, metadata: { ...piece.metadata, recognition: 'reviewed', libraryShelves: ['classical'] } });
}

test('Discover remembers only six distinct local queries across upgrades, never in backups', async t => {
  const db = database(t);
  db.exec(`${migrations.slice(0, 3).join('\n')} PRAGMA user_version = 3;`);
  const store = await openTestRepository(db);
  for (const name of ['First', 'Orange', 'Canon', 'Again', 'Time', 'Sparkle', 'Aria', ' orange ']) {
    await store.updateSearches(name);
  }
  const reopened = await openTestRepository(db);
  assert.deepEqual((await reopened.load()).recentSearches, ['orange', 'Aria', 'Sparkle', 'Time', 'Again', 'Canon']);
  assert.doesNotMatch(await reopened.backup(), /orange|recentSearches/);
  await reopened.updateSearches(null);
  assert.equal((await store.load()).recentSearches, undefined);
  await store.updateSearches('Bach');
  await store.clear();
  assert.equal((await store.load()).recentSearches, undefined);
});

test('private MIDI batches roll back on bad bytes, yield, resume and keep original files and learner changes across upgrades', async t => {
  const db = database(t);
  const repo = await openTestRepository(db);
  const first = bundledScore('bach-aria-bwv-515--score')!;
  const next = bundledScore('chopin-prelude-op-28-no-7--score')!;
  const a = packItem(first), b = packItem(next);
  const read = (hash: string) => hash === a.sha256 ? first : next;
  const current = () => true;
  await assert.rejects(repo.installPrivateMidi([a, b], () => first, current), /integrity/);
  assert.equal((await repo.load()).privateMidi, undefined);
  assert.equal(await repo.installPrivateMidi([a], read, () => false), 0);
  let yielded = false;
  setTimeout(() => { yielded = true; }, 0);
  assert.equal(await repo.installPrivateMidi([a, a], read, current), 1);
  assert.ok(yielded);
  const opened = await repo.openPrivateMidi(a.id);
  await assert.rejects(repo.saveSong({ ...opened, id: 'import:again' }, [], first), /already in My Library/);
  await repo.saveSong(withFiledShelves(opened, ['pop']));
  await repo.favorite(a.id, true);
  const attempt = checkpoint({ songId: a.id, selection: { mode: 'wait' } });
  await repo.saveSession(attempt);
  const saved = database(t);
  saved.deserialize(db.serialize());
  const reopened = await openTestRepository(saved);
  assert.equal(await reopened.installPrivateMidi([a, b], read, current), 1);
  assert.equal(await reopened.installPrivateMidi([a, b], assert.fail, current), 0);
  const library = await reopened.load();
  assert.equal(library.privateMidi?.length, 2);
  assert.deepEqual(library.songs, []);
  assert.deepEqual(library.sessions, [attempt]);
  assert.deepEqual(library.favorites, [a.id]);
  assert.deepEqual((await reopened.openPrivateMidi(a.id)).metadata.libraryShelves, ['pop']);
  assert.deepEqual((await reopened.openPrivateMidi(a.id)).tracks, opened.tracks);
  assert.deepEqual(saved.prepare('SELECT original FROM midi_sources WHERE song_id=?').get(a.id)?.original, first);
  const backup = await reopened.backup();
  assert.ok(!backup.includes('tracks') && !backup.includes(Buffer.from(first).toString('base64')));
  await reopened.restore(backup);
  assert.deepEqual(await reopened.load(), library);
  const sync = await reopened.prepareSync({ project: 'https://test.invalid', userId: 'ab119bd6-24e5-48bb-b58f-cacda954c294' });
  assert.deepEqual(sync.active, []);
  assert.equal(sync.retired.size, 0);
  await reopened.deleteSong(a.id);
  assert.equal(await reopened.installPrivateMidi([a, b], read, current), 0);
  await assert.rejects(reopened.openPrivateMidi(a.id), /no longer/);
  await assert.rejects(reopened.saveSong(opened), /no longer/);
  await assert.rejects(reopened.restore(backup), /missing from the private pack/);
  assert.deepEqual((await reopened.load()).privateMidi?.map(song => song.id), [b.id]);
  await reopened.clear();
  assert.equal(await reopened.installPrivateMidi([a, b], read, current), 0);
  assert.equal(saved.prepare('SELECT * FROM midi_sources').get(), undefined);
});

test('a category-only upgrade fills old cards without touching the file, saved work, deliberate unfiling or deletes', async t => {
  const db = database(t);
  const repo = await openTestRepository(db);
  const first = bundledScore('bach-aria-bwv-515--score')!;
  const next = bundledScore('chopin-prelude-op-28-no-7--score')!;
  const a = packItem(first), b = packItem(next);
  const current = () => true;
  a.metadata.libraryShelves = [];
  await repo.installPrivateMidi([a, b], hash => hash === a.sha256 ? first : next, current);
  await repo.saveSong(withFiledShelves(await repo.openPrivateMidi(b.id), []));
  await repo.favorite(a.id, true);
  const attempt = checkpoint({ songId: b.id });
  await repo.saveSession(attempt);
  const saved = () => db.prepare('SELECT id, saved_at, corrections FROM songs ORDER BY id').all();
  const before = saved();
  const upgrade = [a, b].map(card => ({
    ...card, metadata: { ...card.metadata, primaryCategory: 'classical' as const, categorySuggested: true, libraryShelves: ['classical'] },
  }));
  const apply = () => repo.installPrivateMidi(upgrade, assert.fail, current);
  assert.equal(await apply(), 2);
  assert.equal(await apply(), 0);
  assert.deepEqual(saved(), before);
  const updated = await repo.openPrivateMidi(a.id);
  assert.deepEqual(updated.metadata.libraryShelves, ['classical']);
  assert.equal(updated.metadata.primaryCategory, 'classical');
  assert.ok(updated.metadata.categorySuggested);
  assert.equal((await repo.openPrivateMidi(b.id)).metadata.libraryShelves, undefined);
  assert.deepEqual((await repo.load()).sessions, [attempt]);
  assert.deepEqual((await repo.load()).favorites, [a.id]);
  await repo.saveSong({ ...updated, metadata: { ...updated.metadata, primaryCategory: 'practice', categorySuggested: false } });
  await repo.restore(await repo.backup());
  await repo.deleteSong(b.id);
  const reopened = await openTestRepository(db);
  assert.equal(await reopened.installPrivateMidi(upgrade, assert.fail, current), 0);
  const cards = (await reopened.load()).privateMidi!;
  assert.deepEqual(cards.map(c => c.id), [a.id]);
  assert.equal(cards[0].metadata.primaryCategory, 'practice');
  assert.equal(cards[0].metadata.categorySuggested, false);
  assert.deepEqual(db.prepare('SELECT original FROM midi_sources WHERE song_id=?').get(a.id)?.original, first);
});

test('existing imports, even after backup restore, take precedence over preloading; a transposed drill does not', async t => {
  const bytes = bundledScore('bach-aria-bwv-515--score')!;
  const item = packItem(bytes);
  const own = parseMusicFile({ id: 'import:own', name: 'retained.mid', bytes });
  for (const restored of [false, true]) {
    const db = database(t);
    const repo = await openTestRepository(db);
    await repo.saveSong(own, [], bytes);
    if (restored) await repo.restore(await repo.backup());
    assert.equal(await repo.installPrivateMidi([item], restored ? () => bytes : assert.fail, () => true), 0);
    assert.deepEqual(db.prepare('SELECT original FROM midi_sources WHERE song_id=?').get(own.id)?.original, bytes);
    assert.deepEqual((await repo.load()).songs.map(song => song.id), [own.id]);
  }
  const repo = await openTestRepository(database(t));
  await repo.saveSong(transposedPracticeCopy(own, 1, 'drill:private'));
  assert.equal(await repo.installPrivateMidi([item], () => bytes, () => true), 1);
  assert.equal((await repo.openPrivateMidi(item.id)).metadata.midi?.sha256, item.sha256);
});

test('original MIDI and corrections commit together, deduplicate by bytes, and stay outside backups and sync', async t => {
  const db = database(t);
  db.exec(`${migrations[0]} ${migrations[1]} PRAGMA user_version = 2;`);
  const repo = await openTestRepository(db);
  const midi = bundledScore('bach-aria-bwv-515--score')!;
  const piece = parseMusicFile({ id: 'private', name: 'original.mid', bytes: midi });
  const copy = { ...piece, id: 'second', title: 'Renamed' };
  const other = bundledScore('chopin-prelude-op-28-no-7--score')!;
  await assert.rejects(repo.saveSong(piece, [], other), /does not match/);
  db.exec("CREATE TRIGGER fail_source BEFORE INSERT ON midi_sources BEGIN SELECT RAISE(ABORT, 'no space'); END;");
  await assert.rejects(repo.saveSong(piece, ['hand'], midi), /no space/);
  assert.equal((await repo.load()).songs.length, 0);
  db.exec('DROP TRIGGER fail_source');
  const saves = await Promise.allSettled([repo.saveSong(piece, ['hand'], midi), repo.saveSong(copy, [], midi)]);
  assert.deepEqual(saves.map(s => s.status), ['fulfilled', 'rejected']);
  await assert.rejects(repo.saveSong(copy, [], midi), /already in My Library/);
  await assert.rejects(repo.saveSong(parseMusicFile({ id: piece.id, name: 'different.mid', bytes: other })), /does not match/);
  await repo.saveSong({ ...piece, title: 'Retitled' });
  const source = () => db.prepare('SELECT sha256, original FROM midi_sources WHERE song_id = ?').get(piece.id);
  assert.deepEqual(source()?.original, midi);
  assert.equal(source()?.sha256, createHash('sha256').update(midi).digest('hex'));
  const reopened = database(t);
  reopened.deserialize(db.serialize());
  const next = await openTestRepository(reopened);
  assert.deepEqual(reopened.prepare('SELECT original FROM midi_sources').get()?.original, midi);
  assert.equal((await next.load()).songs[0].title, 'Retitled');
  await assert.rejects(next.saveSong(copy, [], midi), /already in My Library/);
  const backup = await repo.backup();
  assert.deepEqual(Object.keys(JSON.parse(backup).songs[0]).sort(), ['corrections', 'savedAt', 'song']);
  assert.ok(!backup.includes(Buffer.from(midi).toString('base64')));
  await repo.saveSession(checkpoint({ songId: piece.id }));
  const progress = await repo.prepareSync({ project: 'https://test.invalid', userId: 'ab119bd6-24e5-48bb-b58f-cacda954c294' });
  assert.deepEqual(progress.active, []);
  await assert.rejects(repo.restore('invalid'), /backup/);
  db.exec("CREATE TRIGGER fail_restore BEFORE INSERT ON songs BEGIN SELECT RAISE(ABORT, 'no space'); END;");
  await assert.rejects(repo.restore(backup), /no space/);
  db.exec('DROP TRIGGER fail_restore');
  assert.deepEqual(source()?.original, midi);
  await repo.restore(backup);
  assert.equal(source(), undefined);
  assert.deepEqual((await repo.load()).songs.map(s => s.id), [piece.id]);
  await assert.rejects(repo.saveSong(copy, [], midi), /already in My Library/);
  await repo.deleteSong(piece.id);
  await repo.saveSong(piece, [], midi);
  await repo.deleteSong(piece.id);
  assert.equal(source(), undefined);
  await repo.saveSong(piece, [], midi);
  await repo.clear();
  assert.equal(source(), undefined);
});

test('private practice copies keep MIDI timing but cannot claim bytes or block the actual import after deletion or restore', async t => {
  const db = database(t);
  const id = 'bach-aria-bwv-515--score';
  const repo = await openTestRepository(db, [id]);
  const bytes = bundledScore(id)!;
  const fromCatalogue = transposedPracticeCopy(loadBundledArrangement(id), -2, 'drill:catalogue');
  await repo.saveSong(fromCatalogue);
  const original = parseMusicFile({ id: 'Drill:personal', name: 'aria.mid', bytes });
  await repo.saveSong(original, [], bytes);
  const fromImport = transposedPracticeCopy(original, 1, 'drill:personal');
  await repo.saveSong(fromImport);
  assert.deepEqual(db.prepare('SELECT original FROM midi_sources').all().map(row => row.original), [bytes]);
  await repo.restore(await repo.backup());
  assert.equal(db.prepare('SELECT * FROM midi_sources').get(), undefined);
  // A differently cased prefix is an ordinary import, even without a BLOB after restore.
  const renamed = { ...original, id: 'renamed' };
  await assert.rejects(repo.saveSong(renamed, [], bytes), /already in My Library/);
  await repo.deleteSong(original.id);
  await repo.saveSong(renamed, [], bytes);
  await assert.rejects(repo.saveSong(original, [], bytes), /already in My Library/);
  await repo.deleteSong(renamed.id);
  await repo.saveSong(original, [], bytes);
  assert.deepEqual(db.prepare('SELECT song_id FROM midi_sources').all().map(row => row.song_id), [original.id]);
  const copies = (await repo.load()).songs.filter(s => s.id.startsWith('drill:'));
  assert.equal(copies.length, 2);
  assert.ok(copies.every(s => s.metadata.midi?.sha256 === original.metadata.midi?.sha256));
  await repo.saveSession(checkpoint({ songId: fromCatalogue.id, fullSong: true }));
  const sync = await repo.prepareSync({ project: 'https://test.invalid', userId: 'ab119bd6-24e5-48bb-b58f-cacda954c294' });
  assert.deepEqual(sync.active, []);
});

test('a derived score performance does not reserve the hash of a separately imported MIDI file', async t => {
  const db = database(t);
  const repo = await openTestRepository(db);
  const performance = performanceFromScore(song());
  await repo.saveSong(performance.song);
  await repo.restore(await repo.backup());
  assert.equal(db.prepare('SELECT * FROM midi_sources').get(), undefined);
  const imported = parseMusicFile({ id: 'private', name: 'my-performance.mid', bytes: performance.bytes });
  await repo.saveSong(imported, [], performance.bytes);
  assert.deepEqual(db.prepare('SELECT song_id FROM midi_sources').all().map(row => row.song_id), [imported.id]);
  assert.deepEqual((await repo.load()).songs.map(s => s.sourceType).sort(), ['midi', 'pdf']);
  await assert.rejects(repo.saveSong({ ...imported, id: 'copy' }, [], performance.bytes), /already in My Library/);
});

test('filing a saved MIDI in Library categories keeps its BLOB, corrections and history, and survives reopen and restore', async t => {
  const db = database(t);
  const repo = await openTestRepository(db);
  const bytes = bundledScore('bach-aria-bwv-515--score')!;
  const piece = parseMusicFile({ id: 'private', name: 'aria.mid', bytes });
  await repo.saveSong(piece, ['hand'], bytes);
  await repo.saveSession(checkpoint({ songId: piece.id, selection: { mode: 'wait', tempo: 100, hand: 'both', trackIds: piece.tracks.map(track => track.id) } }));
  const filed = withFiledShelves(piece, ['bollywood', 'anime']);
  await repo.saveSong(filed);
  const reopened = database(t);
  reopened.deserialize(db.serialize());
  const loaded = await (await openTestRepository(reopened)).load();
  assert.deepEqual(loaded.songs.map(s => s.metadata.libraryShelves), [['anime', 'bollywood']]);
  assert.equal(loaded.songs[0].metadata.provenance, undefined);
  assert.deepEqual(loaded.sessions.map(s => s.songId), [piece.id]);
  assert.deepEqual(reopened.prepare('SELECT corrections FROM songs WHERE id = ?').get(piece.id)?.corrections, '["hand"]');
  assert.deepEqual(reopened.prepare('SELECT original FROM midi_sources WHERE song_id = ?').get(piece.id)?.original, bytes);
  await assert.rejects(repo.saveSong({ ...filed, id: 'again' }, [], bytes), /already in My Library/);
  await repo.restore(await repo.backup());
  assert.deepEqual((await repo.load()).songs.map(s => s.metadata.libraryShelves), [['anime', 'bollywood']]);
  await repo.saveSong(withFiledShelves(filed, []));
  assert.equal('libraryShelves' in (await repo.load()).songs[0].metadata, false);
  await assert.rejects(repo.saveSong({ ...filed, id: 'again' }, [], bytes), /already in My Library/);
});

test('upgrades v1 without inventing filters and reopens exact selections and observations', async t => {
  const db = database(t);
  db.exec(migrations[0]);
  db.exec(`PRAGMA user_version = 1;
    INSERT INTO songs(id, kind) VALUES ('lesson', 'bundled');
    INSERT INTO sessions VALUES ('private-run-id', 'lesson', '00000000-0000-4000-8000-000000000001',
      1, 50, 0, 1, 0, 0);`);
  db.prepare('INSERT INTO skills VALUES (?, ?)').run('private-run-id', JSON.stringify(checkpoint().metrics));
  const repo = await openTestRepository(db, ['lesson']);
  const [legacy] = (await repo.load()).sessions;
  assert.equal(legacy.elapsedMs, 50);
  assert.equal(legacy.selection, undefined);
  assert.equal(legacy.fullSong, undefined);
  const latest = checkpoint({
    fullSong: false, selection: {
      mode: 'wait', trackIds: ['upper'], hand: 'right', tempo: 72, loop: true, startIndex: 1,
      fromMeasure: 1, toMeasure: 2, strictHold: true, tolerateOctave: false, penalizeExtras: false,
    },
  });
  await repo.saveSession(latest);
  const reopened = database(t);
  reopened.deserialize(db.serialize());
  const next = await openTestRepository(reopened, ['lesson']);
  assert.deepEqual((await next.load()).sessions, [latest]);
});

test('failed upgrades roll back DDL and version; future versions are not reset', async t => {
  const db = database(t);
  db.exec(migrations[0]);
  db.exec('PRAGMA user_version = 1; CREATE TABLE cloud_binding(unexpected TEXT);');
  await assert.rejects(openTestRepository(db), /cloud_binding/);
  assert.equal(db.prepare('PRAGMA user_version').get()?.user_version, 1);
  assert.ok(!db.prepare('PRAGMA table_info(sessions)').all().some(row => row.name === 'selection'));
  db.exec('PRAGMA user_version = 100;');
  await assert.rejects(openTestRepository(db), /Unsupported/);
  assert.equal(db.prepare('PRAGMA user_version').get()?.user_version, 100);
});

test('keyboard zoom, size, Sustain and Concert settings survive reopen and restore without grading legacy backups', async t => {
  const db = database(t);
  const repo = await openTestRepository(db, ['lesson']);
  await repo.saveSession(checkpoint());
  const before = await repo.load();
  const visualizer: VisualizerPreferences = {
    ...selectLook('golden', 'low'), particles: 35, lighting: false, dissolveMs: 700, tileInk: 'rose',
    background: 'nebula', outline: false, texture: false, gradient: 'duet', strikeLine: 'white',
    effect: 'fluid', speed: 175, fluid: 90, lifetimeMs: 375, lightPreset: 'cosmic', style: 'fluid',
  };
  await repo.savePreferences({ ...before.preferences, keyboardSize: 'large', keyboardZoom: 'focused', visualizer, sustain: true });
  const reopened = await openTestRepository(db, ['lesson']);
  const stored = (await reopened.load()).preferences;
  assert.deepEqual(stored.visualizer, visualizer);
  assert.equal(stored.keyboardSize, 'large');
  assert.equal(stored.keyboardZoom, 'focused');
  assert.equal(stored.sustain, true);
  const saved: Backup = JSON.parse(await reopened.backup());
  await reopened.restore(JSON.stringify(saved, (key, value) =>
    ['visualizer', 'keyboardSize', 'keyboardZoom', 'sustain'].includes(key) ? undefined : value));
  const legacy = await reopened.load();
  assert.equal(legacy.preferences.keyboardSize, 'medium');
  assert.equal(legacy.preferences.keyboardZoom, 'fit');
  assert.equal(legacy.preferences.sustain, false);
  assert.equal(legacy.preferences.visualizer.mode, 'learn');
  assert.equal(legacy.preferences.visualizer.preset, 'stardust');
  assert.equal(legacy.preferences.visualizer.background, 'ember');
  assert.deepEqual(legacy.sessions, before.sessions);
  const studio = {
    mode: 'concert', preset: 'aurora', style: 'crystal', background: 'ocean', glow: 95, particles: 60, dissolveMs: 700,
    trail: 35, perspective: false, lighting: true, left: 'violet', right: 'mint', intensity: 55, quality: 'medium',
  };
  await reopened.restore(JSON.stringify({ ...saved, preferences: { ...saved.preferences, visualizer: studio } }));
  const migrated = (await reopened.load()).preferences.visualizer;
  assert.deepEqual(migrated, { ...studio, tileInk: 'hands', gradient: 'material', texture: true, outline: true,
    strikeLine: 'match', effect: 'preset', speed: 100, fluid: 65 });
  assert.equal(particleLifetime(migrated), 760);
  assert.equal(selectedEffect(migrated), 'stardust');
  assert.equal(selectedLight(migrated), 'aurora');
  await reopened.restore(JSON.stringify(saved));
  assert.equal((await reopened.load()).preferences.keyboardSize, 'large');
  assert.equal((await reopened.load()).preferences.keyboardZoom, 'focused');
  assert.equal((await reopened.load()).preferences.sustain, true);
  await assert.rejects(reopened.restore(JSON.stringify({ ...saved, preferences: { ...saved.preferences, keyboardSize: 80 } })), /backup/i);
  await assert.rejects(reopened.restore(JSON.stringify({ ...saved, preferences: { ...saved.preferences, keyboardZoom: 'near' } })), /backup/i);
  assert.deepEqual((await reopened.load()).preferences.visualizer, visualizer);
  for (const patch of [{ particles: 101 }, { speed: 201 }, { lifetimeMs: 0 }, { fluid: -1 }, { effect: 'rain' },
    { lightPreset: 'torch' }, { unknown: true }]) {
    const bad = { ...saved, preferences: { ...saved.preferences, visualizer: { ...visualizer, ...patch } } };
    await assert.rejects(reopened.restore(JSON.stringify(bad)), /backup/i);
  }
  assert.deepEqual((await reopened.load()).preferences.visualizer, visualizer);
});

test('local song edits preserve review history, favorites and cascade only on local deletion', async t => {
  const db = database(t);
  const repo = await openTestRepository(db, ['lesson']);
  const imported = song();
  await repo.saveSong(imported, ['Corrected first pitch']);
  const revised = { ...imported, title: 'Final score' };
  await repo.saveSong(revised);
  await repo.favorite(imported.id, true);
  await repo.favorite(imported.id, true);
  await repo.favorite('lesson', true);
  await repo.saveSession(checkpoint({ id: 'score-run', songId: imported.id }));
  await repo.saveSession(checkpoint());
  const saved: Backup = JSON.parse(await repo.backup());
  assert.deepEqual(saved.songs[0].corrections, ['Corrected first pitch']);
  assert.deepEqual((await repo.load()).songs, [revised]);
  assert.deepEqual((await repo.load()).favorites, ['lesson', imported.id]);
  await assert.rejects(repo.saveSong({ ...imported, id: 'lesson' }), /bundled/);
  await assert.rejects(repo.deleteSong('lesson'), /bundled/);
  await assert.rejects(openTestRepository(db, ['lesson', imported.id]), /conflicts/);
  await repo.deleteSong(imported.id);
  assert.deepEqual((await repo.load()).songs, []);
  assert.deepEqual((await repo.load()).favorites, ['lesson']);
  assert.deepEqual((await repo.load()).sessions, [checkpoint()]);
  assert.equal(db.prepare('SELECT count(*) AS n FROM skills').get()?.n, 1);
  await repo.favorite('lesson', false);
  assert.deepEqual((await repo.load()).favorites, []);
  await assert.rejects(repo.saveSession(checkpoint({ id: 'orphan', songId: imported.id })));
});

test('IDs must round-trip through SQLite without aliasing a different song or run', async t => {
  const repo = await openTestRepository(database(t));
  const valid = { ...song(), id: '🎹-\uFFFD' };
  const broken = '🎹-\uD800';
  await repo.saveSong(valid);
  await repo.saveSession(checkpoint({ id: valid.id, songId: valid.id }));
  const before = await repo.backup();
  await assert.rejects(repo.saveSong({ ...valid, id: broken }));
  await assert.rejects(repo.favorite(broken, true));
  await assert.rejects(repo.deleteSong(broken));
  await assert.rejects(repo.saveSession(checkpoint({ id: broken, songId: valid.id, updatedAt: 200 })));
  await assert.rejects(repo.restore(before.replaceAll(JSON.stringify(valid.id), JSON.stringify(broken))), /backup/);
  assert.equal(await repo.backup(), before);
});

test('serialized checkpoints reject reassignment and stale writes; a failed skill update rolls back progress', async t => {
  const db = database(t);
  const repo = await openTestRepository(db, ['lesson', 'other']);
  const initial = checkpoint();
  const latest = checkpoint({ updatedAt: 110, progress: 0.8, metrics: { ...initial.metrics, correct: 4 } });
  await Promise.all([initial, latest, latest, initial].map(s => repo.saveSession(s)));
  await assert.rejects(repo.saveSession(checkpoint({ songId: 'other' })), /change songs/);
  assert.deepEqual((await repo.load()).sessions, [latest]);
  db.exec(`CREATE TRIGGER fail_skill BEFORE UPDATE ON skills
    BEGIN SELECT raise(ABORT, 'simulated write failure'); END;`);
  const completed = checkpoint({ updatedAt: 120, completed: true, progress: 1 });
  await assert.rejects(repo.saveSession(completed), /simulated/);
  assert.deepEqual((await repo.load()).sessions, [latest]);
  db.exec('DROP TRIGGER fail_skill;');
  await repo.saveSession(completed);
  const next = checkpoint({ id: 'another-run', updatedAt: 130 });
  await repo.saveSession(next);
  assert.deepEqual((await repo.load()).sessions, [next, completed]);
  assert.deepEqual(db.prepare('SELECT id FROM progress').all().map(row => row.id), [next.id]);
});

test('restore rejects corrupt, duplicate, orphaned and oversized snapshots without changing the library', async t => {
  const repo = await openTestRepository(database(t), ['lesson']);
  await repo.saveSong(song(), ['An edit']);
  await repo.saveSession(checkpoint());
  const before = await repo.backup();
  const data: Backup = JSON.parse(before);
  const record = data.sessions[0];
  const invalid = [
    { ...data, version: 2 },
    { ...data, songs: [...data.songs, ...data.songs] },
    { ...data, songs: [{ ...data.songs[0], song: { ...song(), tracks: [] } }] },
    { ...data, songs: [{ ...data.songs[0], song: { ...song(), id: 'lesson' } }] },
    { ...data, sessions: [record, { ...record, session: checkpoint({ id: 'duplicate-key' }) }] },
    { ...data, sessions: [{ ...record, session: checkpoint({ songId: 'missing' }) }] },
    { ...data, sessions: [{ ...record, session: checkpoint({ progress: 2 }) }] },
    { ...data, favorites: ['missing'] },
    { ...data, retiredLessons: ['unused'] },
    { ...data, retiredLessons: ['old', 'old'], favorites: ['old'] },
    { ...data, retiredLessons: [song().id], favorites: [song().id] },
  ];
  for (const bad of invalid) await assert.rejects(repo.restore(JSON.stringify(bad)));
  await assert.rejects(repo.restore('not JSON'), /backup/);
  await assert.rejects(repo.restore('é'.repeat(MAX_BACKUP_BYTES / 2 + 1)), /16 MiB/);
  assert.equal(await repo.backup(), before);
});

test('restore rejects an unreachable local resume before replacing a working library', async t => {
  const repo = await openTestRepository(database(t));
  await repo.saveSong(song());
  await repo.saveSession(checkpoint({ songId: song().id }));
  const before = await repo.backup();
  const data: Backup = JSON.parse(before);
  const [saved] = data.sessions;
  for (const patch of [
    { index: 3 },
    { selection: { trackIds: ['missing'] } },
    { selection: { fromMeasure: 2, toMeasure: 1 } },
    { selection: { hand: 'left' } },
    { completed: true, progress: 0.3 },
    { updatedAt: Number.MAX_SAFE_INTEGER },
    { metrics: { ...saved.session.metrics, left: { correct: 9, attempts: 2 } } },
  ]) {
    const invalid = { ...saved, session: { ...saved.session, ...patch } };
    await assert.rejects(repo.restore(JSON.stringify({ ...data, sessions: [invalid] })), /backup/i);
  }
  assert.equal(await repo.backup(), before);
});

test('a valid restore is all-or-nothing, can recover unreadable records, and clear keeps the curriculum', async t => {
  const source = await openTestRepository(database(t), ['lesson']);
  await source.savePreferences(preferencesSchema.parse({ onboarded: true, dailyMinutes: 35, source: 'midi' }));
  await source.saveSong(song(), ['Updated pitch']);
  await source.favorite('lesson', true);
  await source.saveSession(checkpoint({ songId: song().id }));
  const backup = await source.backup();

  const db = database(t);
  const target = await openTestRepository(db, ['lesson']);
  await target.savePreferences(preferencesSchema.parse({ dailyMinutes: 5 }));
  const before = await target.backup();
  db.exec(`CREATE TRIGGER fail_restore BEFORE INSERT ON skills
    BEGIN SELECT raise(ABORT, 'simulated restore failure'); END;`);
  await assert.rejects(target.restore(backup), /simulated/);
  assert.equal(await target.backup(), before);
  db.exec(`DROP TRIGGER fail_restore; UPDATE preferences SET value = '{"dailyMinutes":0}';`);
  await assert.rejects(target.load(), /restore/i);
  await target.restore(backup);
  assert.equal(await target.backup(), backup);
  assert.deepEqual(await target.load(), await source.load());
  await target.clear();
  assert.deepEqual(await target.load(), {
    songs: [], sessions: [], favorites: [], preferences: preferencesSchema.parse({}),
  });
  await target.favorite('lesson', true);
});
