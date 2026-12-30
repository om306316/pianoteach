import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createLesson } from '../src/engine';
import { measureGrid } from '../src/engine/timeline';
import { fallbackLoader, longestVoices, melodyBars, practiceArrangement, resolveLoader, transcriptionExpectations, transcriptionProblems, type Loader, type QaArrangement, type QaSong } from '../tools/content/lib/practice';

// Every arrangement whose bytes ship in content/scores.json is played to completion through the
// app's parser, evaluator, transport, tile geometry and score layout. An arrangement listed in the
// catalogue without bundled bytes is prepared, not played; tests/repertoire-rights.test.ts covers those.
const catalogue: { songs: QaSong[] } = JSON.parse(readFileSync('content/catalogue.json', 'utf8'));
const scores: Record<string, string> = JSON.parse(readFileSync('content/scores.json', 'utf8'));
const bundled = catalogue.songs.flatMap(song => song.arrangements.filter(a => a.id in scores).map(arrangement => ({ song, arrangement })));
const bytes = (id: string) => new Uint8Array(Buffer.from(scores[id], 'base64'));
const expected = transcriptionExpectations();

test('the catalogue bundles playable arrangements', () => {
  assert.ok(bundled.length > 0);
});

test('every bundled arrangement plays to completion in KeyFlow practice', async t => {
  const loader = await resolveLoader();
  t.diagnostic(`loader: ${loader.name}${loader.provisional ? ' (provisional: not release evidence)' : ''}`);
  for (const { song, arrangement } of bundled) {
    await t.test(`${arrangement.id} (${song.category}, level ${arrangement.level}, ${arrangement.handsStatus} hands)`, () => {
      const result = practiceArrangement(song, arrangement, bytes(arrangement.id), loader, expected[arrangement.id]);
      assert.deepEqual(result.failures, []);
      assert.ok(result.runs.some(r => r.mode === 'wait' && r.phase === 'COMPLETED'));
      assert.ok(result.tiles.length >= 1 && result.playback.plays > 0 && result.sheet.pages > 0);
      assert.equal(result.noteCount - result.unisons, result.bothTargets, 'only same-pitch, same-onset unisons may merge into one Wait target');
    });
  }
});

// Release evidence must come from the shipped loader and renderer; a stand-in run never counts.
test('release evidence uses arrangementSong/handOptions and the score-time renderer',
  { skip: process.env.KEYFLOW_QA_RELEASE === '1' ? false : 'set KEYFLOW_QA_RELEASE=1 to require release evidence' }, async () => {
    const loader = await resolveLoader();
    assert.equal(loader.provisional, false, 'src/repertoire/arrangements.ts (arrangementSong, handOptions) is required for release QA');
    const { song, arrangement } = bundled[0];
    assert.equal(practiceArrangement(song, arrangement, bytes(arrangement.id), loader).renderer, 'score time',
      'tiles must be checked with runwayScale(height).pixelsPerMs and tileBounds(note, key, height, note.startMs)');
  });

function find(predicate: (a: QaArrangement) => boolean) {
  return bundled.find(({ arrangement }) => predicate(arrangement));
}

const sabotage = (name: string, change: Partial<Loader>): Loader => ({ ...fallbackLoader, name, ...change });

test('the QA harness catches loaders that lose hands, timing or durations', () => {
  const allNotes = (song: { tracks: { notes: { velocity?: number; startBeat: number; durationBeats: number }[] }[] }) => song.tracks.flatMap(track => track.notes);
  const controls: [string, ReturnType<typeof find>, Loader, RegExp][] = [
    ['ignores the catalogue hands', find(a => a.handsStatus === 'inferred' && a.handMode === 'both_hands'),
      sabotage('no hands', { song: (s, a, b) => fallbackLoader.song(s, { ...a, handsStatus: 'unknown' }, b) }), /hands:/],
    ['offers guessed hands for unknown hands', find(a => a.handsStatus === 'unknown'),
      sabotage('guessed hands', { hands: () => ['both', 'right', 'left'] }), /combined practice only/],
    ['swaps the hands', find(a => a.handsStatus === 'explicit' && a.handMode === 'both_hands'),
      sabotage('swapped', { song: (s, a, b) => {
        const song = fallbackLoader.song(s, a, b);
        const swap = (hand?: string) => hand === 'left' ? 'right' : hand === 'right' ? 'left' : hand;
        for (const track of song.tracks) {
          const original = track.hand;
          track.hand = swap(original) as typeof track.hand;
          for (const note of track.notes) note.hand = swap(note.hand ?? original) as typeof note.hand;
        }
        return song;
      } }), /hands: /],
    ['equalises note durations', find(a => a.sourceFormat === 'musicxml'),
      sabotage('flat', { song: (s, a, b) => {
        const song = fallbackLoader.song(s, a, b);
        for (const note of song.tracks.flatMap(track => track.notes)) note.durationBeats = 1;
        return song;
      } }), /differ in pitch, onset, duration/],
    // Velocities: a MIDI file's are written; a printed score's absent velocity may play at the default only
    // through a derived performance (tests/repertoire-notation.test.ts covers those).
    ['changes a written MIDI velocity', find(a => a.sourceFormat === 'midi'),
      sabotage('revoiced', { song: (s, a, b) => {
        const song = fallbackLoader.song(s, a, b);
        const note = allNotes(song)[0];
        note.velocity = note.velocity === 80 ? 81 : 80;
        return song;
      } }), /do not keep the file's velocity/],
    ['plays an absent printed velocity at the default without a derived performance', find(a => a.sourceFormat === 'musicxml'),
      sabotage('defaulted', { song: (s, a, b) => {
        const song = fallbackLoader.song(s, a, b);
        allNotes(song).find(n => n.velocity === undefined)!.velocity = 80;
        return song;
      } }), /do not keep the file's velocity/],
    // The note that ends first fits inside every other track's MIDI interval, so only its track changes.
    ['moves a note to another track', find(a => a.sourceFormat === 'midi' && Object.keys(a.trackHands).length >= 2),
      sabotage('moved', { song: (s, a, b) => {
        const song = fallbackLoader.song(s, a, b);
        const from = song.tracks.filter(t => t.notes.length).reduce((best, t) => {
          const end = Math.min(...t.notes.map(n => n.startBeat + n.durationBeats));
          return end < best.end ? { track: t, end } : best;
        }, { track: song.tracks[0], end: Infinity }).track;
        const to = song.tracks.find(t => t !== from && t.notes.length)!;
        const index = from.notes.findIndex(n => n.startBeat + n.durationBeats === Math.min(...from.notes.map(x => x.startBeat + x.durationBeats)));
        to.notes.push(...from.notes.splice(index, 1));
        to.notes.sort((x, y) => x.startBeat - y.startBeat);
        return song;
      } }), /not in their own track/],
    // Unknown MIDI hands stay unassigned: losing the MIDI evidence must not let the engine's middle-C
    // fallback assign them, and a loader must not assign them from register either.
    ['lets the pitch fallback assign unknown MIDI hands', find(a => a.sourceFormat === 'midi' && a.handsStatus === 'unknown'),
      sabotage('fallback hands', { song: (s, a, b) => {
        const song = fallbackLoader.song(s, a, b);
        delete song.metadata.midi;
        return song;
      } }), /unknown-hand MIDI performance resolve to a hand/],
    ['assigns unknown MIDI hands from register', find(a => a.sourceFormat === 'midi' && a.handsStatus === 'unknown'),
      sabotage('register hands', { song: (s, a, b) => {
        const song = fallbackLoader.song(s, a, b);
        for (const note of song.tracks.flatMap(track => track.notes)) note.hand = note.midiNote < 60 ? 'left' : 'right';
        return song;
      } }), /unknown-hand notes were assigned a hand/],
  ];
  for (const [label, target, loader, expected] of controls) {
    assert.ok(target, `no bundled arrangement for the control "${label}"`);
    const { failures } = practiceArrangement(target.song, target.arrangement, bytes(target.arrangement.id), loader);
    assert.ok(failures.some(f => expected.test(f)), `${label} on ${target.arrangement.id} was not caught: ${failures.join(' | ')}`);
  }
});

test('reviewed transcriptions play exactly the reviewed bars, key and tempo', async t => {
  const ids = Object.keys(expected).filter(id => id in scores);
  if (!ids.length) return t.skip('this content set has no reviewed transcription with an expected bar table');
  const loader = await resolveLoader();
  for (const id of ids) {
    const { song: entry, arrangement } = bundled.find(b => b.arrangement.id === id)!;
    const song = loader.song(entry, arrangement, bytes(id));
    assert.deepEqual(melodyBars(song), expected[id].melody, id);
    assert.deepEqual(transcriptionProblems(song, expected[id]), [], id);
    const tamper = (label: string, change: (s: typeof song) => void, pattern: RegExp) => {
      const copy = structuredClone(song);
      change(copy);
      assert.ok(transcriptionProblems(copy, expected[id]).some(p => pattern.test(p)), `${id}: ${label} was not caught`);
    };
    tamper('a forced major key', s => { s.keySignature = 'C major'; }, /no key may be inferred/);
    tamper('an added tempo mark', s => { s.tempoChanges = [{ startBeat: 0, tempo: s.tempo }, { startBeat: 4, tempo: s.tempo + 20 }]; }, /tempo mark/);
    tamper('a changed pitch', s => { s.tracks[0].notes[0].midiNote += 1; }, /bar 1 is/);
    tamper('a lost rest', s => {
      const notes = s.tracks.flatMap(tr => tr.notes).sort((a, b) => a.startBeat - b.startBeat);
      const gap = notes.findIndex((n, i) => i > 0 && n.startBeat > notes[i - 1].startBeat + notes[i - 1].durationBeats + 1e-6);
      if (gap > 0) notes[gap - 1].durationBeats = notes[gap].startBeat - notes[gap - 1].startBeat;
    }, /bar \d+ is/);
  }
});

test('a merged unison is held for its longest voice in Wait practice', async t => {
  const loader = await resolveLoader();
  const seen: string[] = [];
  for (const { song: entry, arrangement } of bundled) {
    const song = loader.song(entry, arrangement, bytes(arrangement.id));
    const notes = song.tracks.flatMap(track => track.notes);
    const longest = longestVoices(notes);
    const counts = new Map<string, number[]>();
    for (const n of notes) counts.set(`${n.startBeat}|${n.midiNote}`, [...counts.get(`${n.startBeat}|${n.midiNote}`) ?? [], n.durationBeats]);
    const uneven = [...counts].filter(([, d]) => d.length > 1 && new Set(d).size > 1);
    if (!uneven.length) continue;
    const grid = measureGrid(song);
    const events = createLesson(song, { mode: 'wait', hand: 'both', countInBeats: 0 }).events;
    for (const [key, durations] of uneven) {
      const [start, pitch] = key.split('|').map(Number);
      const held = events.filter(e => Math.abs(e.startBeat - start) < 1e-9).flatMap(e => e.notes).filter(n => n.midiNote === pitch);
      const expected = Math.min(longest.get(key)!, grid[grid.length - 1] - start);
      assert.equal(held.length, 1, `${arrangement.id} MIDI ${pitch} beat ${start}: ${held.length} targets`);
      assert.equal(held[0].durationBeats, expected, `${arrangement.id} MIDI ${pitch} beat ${start}: voices ${durations.join('/')} held for ${held[0].durationBeats}`);
      seen.push(`${arrangement.id} MIDI ${pitch} beat ${start}: ${durations.join('/')} -> ${held[0].durationBeats}`);
    }
  }
  t.diagnostic(seen.length ? seen.join('; ') : 'no unison with voices of different lengths in this content set');
  if (bundled.some(b => b.arrangement.id === 'pachelbel-canon-in-d--noctave-piano')) {
    assert.ok(seen.includes('pachelbel-canon-in-d--noctave-piano MIDI 67 beat 30: 0.5/1 -> 1') || seen.includes('pachelbel-canon-in-d--noctave-piano MIDI 67 beat 30: 1/0.5 -> 1'), seen.join('; '));
  }
});
