import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { LessonEvent, Song, SongNote } from '../src/contracts';
import { createLesson } from '../src/engine';
import { parseMusicFile } from '../src/music';
import { fitRange, pianoGeometry } from '../src/visuals/piano';
import { tileBounds } from '../src/visuals/scene';
import { makeScoreTimeline, makeTimeline } from '../src/visuals/timeline';
import { fallbackLoader, practiceArrangement, resolveLoader, type QaArrangement, type QaSong } from '../tools/content/lib/practice';
import { expectedSelection, laneProblems, rollProblems, staveProblems, timelineProblems, type Selection } from '../tools/content/lib/selection';
import { smf } from './music-fixtures';

// The practice gate compares each selection one to one with an independent selection from the source
// notes (tools/content/lib/selection.ts). These controls show it catches what equal totals hide, and the
// state before per-voice timelines (one target per key and onset, no shorter voice, no split key lane).

type MutableTarget = SongNote & { voices?: SongNote[] };
const copy = (events: readonly LessonEvent[]) => events.map(event => ({
  ...event,
  notes: event.notes.map(({ voices, ...note }): MutableTarget => voices ? { ...note, voices: voices.map(v => ({ ...v })) } : note),
}));

const vlq = (n: number) => {
  const out = [n & 0x7f];
  while ((n >>= 7)) out.unshift((n & 0x7f) | 0x80);
  return out;
};
// One MTrk with a name and [pitch, start beat, beats] notes at 96 ticks per quarter; releases first at a tie.
function part(name: string, channel: number, notes: [number, number, number][], end = 8) {
  const events = notes.flatMap(([pitch, start, beats]) => [
    { tick: (start + beats) * 96, order: 0, bytes: [0x80 | channel, pitch, 0] },
    { tick: start * 96, order: 1, bytes: [0x90 | channel, pitch, 80] },
  ]).sort((a, b) => a.tick - b.tick || a.order - b.order);
  const out = [0, 0xff, 3, name.length, ...[...name].map(c => c.charCodeAt(0))];
  let tick = 0;
  for (const e of events) {
    out.push(...vlq(e.tick - tick), ...e.bytes);
    tick = e.tick;
  }
  out.push(...vlq(end * 96 - tick), 0xff, 0x2f, 0);
  return out;
}

// Two bars of 4/4 at 120 BPM. Right hand: an uneven unison 72 (1.5 and 0.5 beats, which Melody cuts at the
// next onset), an equal unison 74, a chord 76/67; left hand: 48 struck again while still held.
const bytes = smf(
  [0, 0xff, 0x51, 3, 0x07, 0xa1, 0x20, 0, 0xff, 0x58, 4, 4, 2, 24, 8, ...vlq(8 * 96), 0xff, 0x2f, 0],
  part('Piano RH', 0, [[72, 0, 1.5], [74, 1, 1], [76, 2, 2], [67, 2, 1], [79, 4, 4]]),
  part('RH voice 2', 1, [[72, 0, 0.5], [74, 1, 1]]),
  part('Piano LH', 2, [[48, 0, 2], [48, 1, 1], [43, 4, 4]]),
);
const parsed = parseMusicFile({ id: 'qa-unisons', name: 'qa-unisons.mid', bytes });
const trackHands = Object.fromEntries(parsed.tracks.map(t => [t.id, /LH/.test(t.name ?? '') ? 'left' : 'right'])) as Record<string, 'left' | 'right'>;
const entry: QaSong = { id: 'qa', title: 'QA unisons', category: 'test', copyright: { status: 'test' }, arrangements: [] };
const arrangement: QaArrangement = {
  id: 'qa-unisons', songId: 'qa', title: 'synthetic', level: 1, kind: 'test', rightsStatus: 'test', handMode: 'both_hands', handsStatus: 'explicit',
  tempo: 120, sourceFormat: 'midi', scoreFile: { path: 'qa-unisons.mid', mediaType: 'audio/midi', bytes: bytes.length, sha256: '' },
  trackHands, metrics: { noteCount: 10, rightNoteCount: 7, leftNoteCount: 3 },
};
const song = fallbackLoader.song(entry, arrangement, bytes);
const lessonEvents = (s: Song, hand: Selection) => createLesson(s, { mode: 'wait', hand, countInBeats: 0 }).events;

function tiles(notes: ReturnType<typeof makeTimeline>['notes'], keepLanes = true) {
  const geometry = pianoGeometry(fitRange(notes, 1080, false), 1080, 180);
  const lanes = new Map([...geometry.byPitch].map(([pitch, key]) => [pitch, { left: key.center - key.tileWidth / 2, right: key.center + key.tileWidth / 2 }]));
  const rects = notes.flatMap(note => {
    const key = geometry.byPitch.get(note.midiNote);
    return key ? [{ id: note.id, midiNote: note.midiNote, ...tileBounds(keepLanes ? note : { ...note, lane: undefined }, key, 600, 0) }] : [];
  });
  return laneProblems(rects, lanes);
}
const count = (lines: string[], kind: string) => lines.filter(l => l.includes(kind)).reduce((n, l) => n + Number(l.split(' ')[0]), 0);

test('a synthetic song with unisons, a Melody cut and a re-struck key passes the whole practice gate', async () => {
  assert.equal(parsed.tracks.length, 3);
  const loader = await resolveLoader();
  assert.equal(loader.provisional, false);
  const fixture = { ...arrangement, attribution: 'Synthetic QA fixture', legacyDifficulty: 'beginner', pickupBeats: 0 };
  const result = practiceArrangement(entry, fixture, bytes, loader);
  assert.deepEqual(result.failures, []);
  assert.equal(result.renderer, 'score time');
  assert.deepEqual(result.selections, [
    { selection: 'both', targets: 8, voices: 10, unisonTargets: 2, laneSplitTiles: 6 },
    { selection: 'right', targets: 5, voices: 7, unisonTargets: 2, laneSplitTiles: 4 },
    { selection: 'left', targets: 3, voices: 3, unisonTargets: 0, laneSplitTiles: 2 },
    { selection: 'melody', targets: 4, voices: 6, unisonTargets: 2, laneSplitTiles: 4 },
  ]);
  assert.equal(result.sheet.heads, 10 + 7 + 3 + 6, 'both voices of each selected unison reach the score pages');
  const melody = expectedSelection(song, 'melody');
  const first = melody.byKey.get('0|72')!;
  assert.deepEqual(first.voices.map(v => v.durationBeats).sort(), [0.5, 1], 'Melody cuts the 1.5-beat voice at the next onset');
  assert.equal(first.durationBeats, 1);
  assert.equal(expectedSelection(song, 'both').byKey.get('0|72')!.durationBeats, 1.5);
});

test('the one-to-one comparison catches what equal totals and the pre-fix timeline hide', () => {
  const both = expectedSelection(song, 'both');
  const events = lessonEvents(song, 'both');
  assert.deepEqual(timelineProblems(both, events), []);
  assert.deepEqual(rollProblems(both, makeTimeline(song, events).notes), []);
  assert.deepEqual(tiles(makeTimeline(song, events).notes), []);

  // Before per-voice timelines: one target per key and onset, the shorter voice gone from roll and grading.
  const collapsed = copy(events);
  for (const e of collapsed) for (const t of e.notes) delete t.voices;
  assert.equal(collapsed.reduce((n, e) => n + e.notes.length, 0), both.targets.length, 'the pre-fix case has the same target total');
  assert.equal(count(timelineProblems(both, collapsed), 'voices omitted'), 2);
  assert.equal(count(rollProblems(both, makeTimeline(song, collapsed).notes), 'drawn voices omitted'), 2);
  assert.equal(count(rollProblems(both, makeScoreTimeline(song, collapsed).notes), 'drawn voices omitted'), 2);

  // Before split key lanes: coincident voices of one key cover each other.
  assert.equal(count(tiles(makeTimeline(song, events).notes, false), 'pairs of same-key tiles drawn over each other'), 3);

  // A voice moved from one target to another: same voice total, one omitted and one duplicated.
  const swapped = copy(events);
  const flat = swapped.flatMap(e => e.notes);
  const unison = flat.find(t => (t.voices?.length ?? 0) > 1)!;
  const lost = unison.voices!.pop()!;
  const single = flat.find(t => !t.voices)!;
  single.voices = [single, { ...single }];
  assert.equal(swapped.flatMap(e => e.notes.flatMap(t => t.voices ?? [t])).length, both.voices.size);
  const swapProblems = timelineProblems(both, swapped);
  assert.equal(count(swapProblems, 'voices omitted'), 1, swapProblems.join(' | '));
  assert.equal(count(swapProblems, 'voices duplicated'), 1, swapProblems.join(' | '));
  assert.ok(swapProblems.some(l => l.includes(lost.id)));

  // A target dropped and another required twice: the old count check (targets === unique keys) still passes.
  const doubled = copy(events);
  const dropped = doubled[0].notes.pop()!;
  doubled[doubled.length - 1].notes.push({ ...doubled[doubled.length - 1].notes[0] });
  assert.equal(doubled.reduce((n, e) => n + e.notes.length, 0), both.targets.length);
  const doubleProblems = timelineProblems(both, doubled);
  assert.equal(count(doubleProblems, 'targets omitted'), 1, doubleProblems.join(' | '));
  assert.equal(count(doubleProblems, 'targets duplicated'), 1, doubleProblems.join(' | '));
  assert.ok(doubleProblems.some(l => l.includes(`${dropped.startBeat}|${dropped.midiNote}`)));

  // The uneven unison graded as its shorter voice.
  const shorter = copy(events);
  const at = shorter[0].notes.findIndex(t => t.midiNote === 72);
  const voices = shorter[0].notes[at].voices!;
  shorter[0].notes[at] = { ...voices.find(v => v.durationBeats === 0.5)!, voices };
  const shortProblems = timelineProblems(both, shorter);
  assert.ok(shortProblems.some(l => l.startsWith('1 targets not held for their longest voice')), shortProblems.join(' | '));
  assert.ok(shortProblems.some(l => l.startsWith('1 targets graded as a shorter voice')), shortProblems.join(' | '));

  // A voice on the wrong hand, and a voice moved off its onset.
  const handed = copy(events);
  const voice = handed.flatMap(e => e.notes.flatMap(t => t.voices ?? [t])).find(v => v.hand === 'left')!;
  voice.hand = 'right';
  assert.ok(timelineProblems(both, handed).some(l => l.includes('voices off their assigned hand')));
  assert.ok(rollProblems(both, makeScoreTimeline(song, handed).notes).some(l => l.includes('drawn notes off their assigned hand')));
  const shifted = copy(events);
  shifted[1].notes[0].voices = (shifted[1].notes[0].voices ?? [shifted[1].notes[0]]).map(v => ({ ...v, startBeat: v.startBeat + 0.25 }));
  assert.ok(timelineProblems(both, shifted).some(l => l.includes('voices off their source pitch or onset')));
});

test('Melody keeps every voice of the top key and cuts each at the next onset', () => {
  const melody = expectedSelection(song, 'melody');
  const events = lessonEvents(song, 'melody');
  assert.deepEqual(timelineProblems(melody, events), []);
  assert.deepEqual(rollProblems(melody, makeTimeline(song, events).notes), []);
  const source = new Map(song.tracks.flatMap(t => t.notes).map(n => [n.id, n.durationBeats]));
  const uncut = copy(events);
  for (const e of uncut) for (const t of e.notes) for (const v of t.voices ?? [t]) v.durationBeats = source.get(v.id)!;
  const problems = timelineProblems(melody, uncut);
  assert.ok(problems.some(l => l.includes('voices not at their own duration') && l.includes('1.5, expected 1')), problems.join(' | '));
  assert.ok(rollProblems(melody, makeScoreTimeline(song, uncut).notes).some(l => l.includes('1.5, expected 1')));
  const lower = copy(events);
  lower[0].notes[0] = { ...lower[0].notes[0], midiNote: 48, voices: undefined };
  assert.ok(timelineProblems(melody, lower).some(l => l.includes('targets not in the selection')));
});

test('score notes sit on the clef in force on their own staff; a clef change moves them, a misdrawn note is reported', () => {
  const sheetOf = (s: Song) => makeTimeline(s, lessonEvents(s, 'both')).notes;
  // No notation: a two-hand MIDI file draws each hand on its own staff.
  const plain = sheetOf(song);
  const bare = staveProblems(song, plain, { handRule: true });
  assert.deepEqual(bare.problems, []);
  assert.equal(bare.byHand, 10);
  const crossed = plain.map(n => n.midiNote === 79 ? { ...n, stave: 'bass' as const } : n);
  assert.ok(staveProblems(song, crossed, { handRule: true }).problems.some(l => l.startsWith('1 notes without a clef drawn on the other hand\'s staff')));

  // A written or estimated clef change: the left hand's staff turns to G at bar 2, so its 43 is drawn on
  // the treble staff. The previous rule (every left-hand note on bass) would reject this correct drawing.
  const clefSong = structuredClone(song);
  const lh = clefSong.tracks.find(t => t.hand === 'left')!;
  lh.clefs = [{ startBeat: 0, measure: 1, sign: 'F', line: 4 }, { startBeat: 4, measure: 2, sign: 'G', line: 2 }];
  const drawn = sheetOf(clefSong);
  const high = drawn.find(n => n.midiNote === 43)!;
  assert.equal(high.stave, 'treble');
  assert.equal(high.hand, 'left');
  assert.equal(drawn.filter(n => n.hand && n.stave !== (n.hand === 'left' ? 'bass' : 'treble')).length, 1, 'the previous hand rule fails this note');
  const placed = staveProblems(clefSong, drawn, { handRule: true });
  assert.deepEqual(placed.problems, []);
  assert.deepEqual([placed.byClef, placed.byHand], [3, 7]);
  const misdrawn = drawn.map(n => n.id === high.id ? { ...n, stave: 'bass' as const } : n);
  assert.ok(staveProblems(clefSong, misdrawn, { handRule: true }).problems.some(l => l.startsWith('1 notes drawn off the clef in force on their staff')));
  // The hand is checked on its own: the clef never excuses a note drawn with the other hand's colour.
  const want = expectedSelection(clefSong, 'both');
  assert.ok(rollProblems(want, drawn.map(n => n.id === high.id ? { ...n, hand: 'right' as const } : n)).some(l => l.includes('drawn notes off their assigned hand')));
  // A MIDI performance never shows a guessed hand for a note its source does not assign.
  const unassigned = structuredClone(song);
  for (const track of unassigned.tracks) delete track.hand;
  const strict = expectedSelection(unassigned, 'both');
  assert.equal(strict.strictHands, true);
  const bareSheet = makeTimeline(unassigned, lessonEvents(unassigned, 'both')).notes;
  assert.deepEqual(rollProblems(strict, bareSheet), []);
  assert.ok(rollProblems(strict, bareSheet.map((n, i) => i ? n : { ...n, hand: 'right' as const })).some(l => l.includes('the source assigns no hand')));
});

test('on all bundled arrangements every score note sits on the clef in force on its staff', async t => {
  const catalogue: { songs: QaSong[] } = JSON.parse(readFileSync('content/catalogue.json', 'utf8'));
  const scores: Record<string, string> = JSON.parse(readFileSync('content/scores.json', 'utf8'));
  const loader = await resolveLoader();
  assert.equal(loader.provisional, false);
  let byClef = 0;
  let byHand = 0;
  const moved: string[] = [];
  for (const qaSong of catalogue.songs) {
    for (const a of qaSong.arrangements.filter(x => x.id in scores)) {
      const s = loader.song(qaSong, a, new Uint8Array(Buffer.from(scores[a.id], 'base64')));
      const notes = makeScoreTimeline(s, lessonEvents(s, 'both')).notes;
      const twoHands = s.sourceType === 'midi' && notes.some(n => n.hand === 'left') && notes.some(n => n.hand === 'right');
      const placed = staveProblems(s, notes, { handRule: twoHands });
      assert.deepEqual(placed.problems, [], a.id);
      byClef += placed.byClef;
      byHand += placed.byHand;
      const other = notes.filter(n => n.hand && n.stave !== (n.hand === 'left' ? 'bass' : 'treble')).length;
      if (other) moved.push(`${a.id}: ${other}`);
    }
  }
  t.diagnostic(`score notes on the clef in force: ${byClef}; on their hand's staff (two-hand MIDI without notation): ${byHand}`);
  t.diagnostic(`notes a clef places on the other hand's staff (the previous hand rule would fail them): ${moved.join('; ') || 'none'}`);
  assert.ok(byClef + byHand > 0);
});

// Every bundled arrangement: the gate's own comparison is clean, and the pre-fix timeline (no voices) and
// tiles (no split lanes) are flagged exactly where the content has coincident voices on one key.
test('on all bundled arrangements the pre-fix timeline and lanes are flagged exactly where voices coincide', async t => {
  const catalogue: { songs: QaSong[] } = JSON.parse(readFileSync('content/catalogue.json', 'utf8'));
  const scores: Record<string, string> = JSON.parse(readFileSync('content/scores.json', 'utf8'));
  const loader = await resolveLoader();
  assert.equal(loader.provisional, false);
  const affected: string[] = [];
  const lanesSplit: string[] = [];
  let arrangements = 0;
  let omittedTotal = 0;
  for (const qaSong of catalogue.songs) {
    for (const a of qaSong.arrangements.filter(x => x.id in scores)) {
      arrangements++;
      const s = loader.song(qaSong, a, new Uint8Array(Buffer.from(scores[a.id], 'base64')));
      for (const selection of loader.hands(a)) {
        const want = expectedSelection(s, selection);
        const events = lessonEvents(s, selection);
        assert.deepEqual(timelineProblems(want, events), [], `${a.id} ${selection}`);
        const extra = want.voices.size - want.targets.length;
        const collapsed = copy(events);
        for (const e of collapsed) for (const target of e.notes) delete target.voices;
        const omitted = count(timelineProblems(want, collapsed), 'voices omitted');
        assert.equal(omitted, extra, `${a.id} ${selection}: the pre-fix timeline drops ${extra} voices, ${omitted} reported`);
        if (selection === 'both') omittedTotal += omitted;
        if (extra) affected.push(`${a.id} ${selection}: ${want.targets.filter(x => x.voices.length > 1).map(x => `MIDI ${x.midiNote} beat ${x.startBeat} ${x.voices.map(v => v.durationBeats).join('/')}->${x.durationBeats}`).join(', ')}`);
        if (selection !== 'both') continue;
        const notes = makeTimeline(s, events).notes;
        assert.deepEqual(tiles(notes), [], `${a.id}: same-key tiles overlap with split lanes`);
        const byKey = new Map<number, { start: number; end: number }[]>();
        for (const x of notes) (byKey.get(x.midiNote) ?? byKey.set(x.midiNote, []).get(x.midiNote)!).push({ start: x.startBeat, end: x.startBeat + x.durationBeats });
        const overlapping = [...byKey.values()].some(list => {
          let reach = -Infinity;
          return list.sort((p, q) => p.start - q.start).some(x => {
            const hit = x.start < reach - 1e-6;
            reach = Math.max(reach, x.end);
            return hit;
          });
        });
        const pairs = count(tiles(notes, false), 'pairs of same-key tiles drawn over each other');
        assert.equal(pairs > 0, overlapping, `${a.id}: ${pairs} overlaps without lanes, coincident voices ${overlapping}`);
        if (pairs) lanesSplit.push(`${a.id}: ${pairs}`);
      }
    }
  }
  t.diagnostic(`${arrangements} arrangements; both-hands voices the pre-fix timeline drops: ${omittedTotal}`);
  t.diagnostic(`multi-voice targets: ${affected.join('; ') || 'none'}`);
  t.diagnostic(`same-key tile overlaps without split lanes (both hands): ${lanesSplit.join('; ') || 'none'}`);
  assert.ok(arrangements > 0 && omittedTotal > 0);
});
