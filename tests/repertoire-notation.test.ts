import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { before, test } from 'node:test';
import type { Song } from '../src/contracts';
import { createLesson } from '../src/engine';
import { parseMusicFile } from '../src/music';
import { makeScoreTimeline, makeTimeline } from '../src/visuals/timeline';
import {
  PRACTICE_DEFAULT_VELOCITY, practiceArrangement, resolveLoader, transcriptionExpectations,
  type Loader, type QaArrangement, type QaSong,
} from '../tools/content/lib/practice';
import { expectedSelection, rollProblems, selectionNotation, staveProblems, timelineProblems } from '../tools/content/lib/selection';

let loader: Loader;
before(async () => {
  loader = await resolveLoader();
  assert.equal(loader.provisional, false, 'notation QA requires the production arrangement loader');
});

const catalogue: { songs: QaSong[] } = JSON.parse(readFileSync('content/catalogue.json', 'utf8'));
const scores: Record<string, string> = JSON.parse(readFileSync('content/scores.json', 'utf8'));
const bundled = catalogue.songs.flatMap(song => song.arrangements.filter(a => a.id in scores).map(arrangement => ({ song, arrangement })));
const bytes = (id: string) => new Uint8Array(Buffer.from(scores[id], 'base64'));
const printed = (a: QaArrangement) => a.sourceFormat !== 'midi';
const reread = (a: QaArrangement) => parseMusicFile({ id: a.id, name: a.scoreFile.path.split('/').pop()!, bytes: bytes(a.id) });

test('every bundled arrangement passes the practice gate with estimated MIDI notation and derived printed-score MIDI', t => {
  t.diagnostic(`loader: ${loader.name}`);
  const expected = transcriptionExpectations();
  const failures: string[] = [];
  let printedNotes = 0;
  let absent = 0;
  let defaulted = 0;
  let derived = 0;
  let estimated = 0;
  let midi = 0;
  let unisonTargets = 0;
  let byClef = 0;
  let selections = 0;
  let heads = 0;
  let pages = 0;
  let targets = 0;
  for (const { song, arrangement } of bundled) {
    const result = practiceArrangement(song, arrangement, bytes(arrangement.id), loader, expected[arrangement.id]);
    failures.push(...result.failures.map(f => `${arrangement.id}: ${f}`));
    unisonTargets += result.selections.reduce((s, c) => s + c.unisonTargets, 0);
    byClef += result.sheet.byClef;
    selections += result.selections.length;
    heads += result.sheet.heads;
    pages += result.sheet.pages;
    targets += result.selections.reduce((s, c) => s + c.targets, 0);
    assert.deepEqual(result.selections.map(c => c.selection), loader.hands(arrangement), arrangement.id);
    assert.equal(result.sheet.heads, result.selections.reduce((s, c) => s + c.voices, 0), `${arrangement.id}: one head per selected voice`);
    if (printed(arrangement)) {
      const notes = reread(arrangement).tracks.flatMap(track => track.notes);
      printedNotes += notes.length;
      absent += notes.filter(n => n.velocity === undefined).length;
      defaulted += result.velocityDefaults;
      if (result.derivedScore) derived++;
      assert.equal(result.sheet.estimated, false, `${arrangement.id}: printed notation must keep its own label`);
    } else {
      midi++;
      assert.equal(result.derivedScore, false, arrangement.id);
      assert.equal(result.velocityDefaults, 0, arrangement.id);
      if (result.sheet.estimated === true) estimated++;
    }
  }
  t.diagnostic(`printed: ${derived}/${bundled.length - midi} derived performances, ${printedNotes} notes; ${defaulted}/${absent} absent velocities played at ${PRACTICE_DEFAULT_VELOCITY}`);
  t.diagnostic(`MIDI: ${estimated}/${midi} laid out as estimated notation; ${byClef} score notes checked against the clef in force`);
  t.diagnostic(`${selections} selections: ${pages} pages, ${heads} heads, ${targets} physical targets, ${unisonTargets} multi-voice targets`);
  assert.deepEqual(failures, []);
  assert.ok(midi > 0 && printedNotes > 0 && absent > 0);
  assert.equal(derived, bundled.length - midi);
  assert.equal(defaulted, absent, 'every absent written velocity, and nothing else, plays at the default');
  assert.equal(estimated, midi);
  assert.equal(unisonTargets, 21, 'the real unisons survive estimated notation and derived performances');
});

// A MIDI performance's notation is estimated per staff, with clef changes where the register moves; the
// previous rule (left hand on bass, right on treble) would reject those, the clef in force does not.
test('estimated MIDI notation follows the clef in force, including changes when Melody removes other voices', t => {
  const changed: string[] = [];
  let notes = 0;
  let checked = 0;
  let changedMelodies = 0;
  let moved = 0;
  for (const { song: entry, arrangement } of bundled.filter(b => !printed(b.arrangement))) {
    const song = loader.song(entry, arrangement, bytes(arrangement.id));
    const sheet = makeScoreTimeline(song, createLesson(song, { mode: 'wait', hand: 'both', countInBeats: 0 }).events).notes;
    const placed = staveProblems(song, sheet, { handRule: true });
    assert.deepEqual(placed.problems, [], arrangement.id);
    notes += sheet.length;
    checked += placed.byClef;
    const other = sheet.filter(n => n.hand && n.stave !== (n.hand === 'left' ? 'bass' : 'treble')).length;
    if (other) changed.push(`${arrangement.id}: ${other}`);

    if (!loader.hands(arrangement).includes('melody')) continue;
    const events = createLesson(song, { mode: 'wait', hand: 'melody' }).events;
    const want = expectedSelection(song, 'melody');
    const reference = selectionNotation(song, want);
    const melody = makeScoreTimeline(song, events);
    assert.deepEqual(rollProblems(want, melody.notes), [], arrangement.id);
    assert.deepEqual(staveProblems(reference, melody.notes, { handRule: false }).problems, [], arrangement.id);

    // The roll still uses the full edition's clefs. Feeding it to ScorePane instead
    // would leave the pitches intact but put some voices on the wrong staff.
    const roll = makeTimeline(song, events);
    const differences = melody.notes.filter(n => roll.byId.get(n.id)?.stave !== n.stave).length;
    if (differences) {
      changedMelodies++;
      moved += differences;
      assert.ok(staveProblems(reference, roll.notes, { handRule: false }).problems.length, arrangement.id);
    }
  }
  t.diagnostic(`${checked} of ${notes} MIDI score notes on an estimated clef; notes a clef places on the other hand's staff: ${changed.join('; ') || 'none'}`);
  t.diagnostic(`${changedMelodies} Melody selections change the staff of ${moved} notes compared with the full score`);
  assert.ok(changedMelodies > 0, 'the catalogue must exercise selection-specific clefs');
  assert.equal(checked, notes, 'every estimated MIDI note has a G or F clef in force');
});

test('deriving a MIDI performance does not change unmarked printed-score hand selection', () => {
  const source = bundled.find(b => printed(b.arrangement) && b.arrangement.handMode === 'both_hands');
  assert.ok(source);
  const song = loader.song(source.song, source.arrangement, bytes(source.arrangement.id));
  assert.ok(song.metadata.midi);
  for (const track of song.tracks) {
    delete track.hand;
    for (const note of track.notes) delete note.hand;
  }
  const legacy = structuredClone(song);
  delete legacy.metadata.midi;
  for (const hand of ['both', 'right', 'left', 'melody'] as const) {
    const want = expectedSelection(legacy, hand);
    assert.equal(want.strictHands, false);
    assert.deepEqual(expectedSelection(song, hand), want);
    const { events } = createLesson(song, { mode: 'wait', hand });
    assert.deepEqual(timelineProblems(want, events), []);
    assert.deepEqual(rollProblems(want, makeScoreTimeline(song, events).notes), []);
  }
});

test('the gate rejects missing derivation, changed velocities, moved tracks and hands assigned to unknown MIDI parts', t => {
  const change = (name: string, edit: (song: Song) => void): Loader => ({
    ...loader, name,
    song(entry, arrangement, data) {
      const song = loader.song(entry, arrangement, data);
      edit(song);
      return song;
    },
  });
  const notesOf = (song: Song) => song.tracks.flatMap(track => track.notes);
  const withAbsent = bundled.find(b => printed(b.arrangement) && reread(b.arrangement).tracks.some(tr => tr.notes.some(n => n.velocity === undefined)))!;
  const withWritten = bundled.find(b => printed(b.arrangement) && reread(b.arrangement).tracks.some(tr => tr.notes.some(n => n.velocity !== undefined && n.velocity !== PRACTICE_DEFAULT_VELOCITY)))!;
  const unknownMidi = bundled.find(b => !printed(b.arrangement) && b.arrangement.handsStatus === 'unknown')!;
  const twoPartPrinted = bundled.find(b => printed(b.arrangement) && reread(b.arrangement).tracks.filter(tr => tr.notes.length).length >= 2);
  assert.ok(twoPartPrinted, 'the moved-track control requires a printed score with two parts');
  const controls: [string, typeof withAbsent, Loader, RegExp][] = [
    ['an unconverted printed file', withWritten, { ...loader, song: (_, a) => reread(a) }, /no derived MIDI performance/],
    ['a score with a MIDI directory but no note ticks', withAbsent, change('missing ticks', song => {
      const note = notesOf(song)[0];
      delete note.startTick;
      delete note.endTick;
    }), /lack matching MIDI attack and release evidence/],
    ['catalogue MIDI notation missing before the view re-estimates it', unknownMidi, change('missing clefs', song => {
      for (const track of song.tracks) delete track.clefs;
    }), /missing estimated MIDI notation/],
    ['a defaulted velocity other than the default', withAbsent, change('default 64', song => {
      const absent = new Set(reread(withAbsent.arrangement).tracks.flatMap(tr => tr.notes).filter(n => n.velocity === undefined).map(n => n.id));
      notesOf(song).find(n => absent.has(n.id))!.velocity = 64;
    }), /do not keep the file's velocity/],
    ['a written printed velocity replaced by the default', withWritten, change('written to default', song => {
      const written = new Set(notesOf(reread(withWritten.arrangement)).filter(n => n.velocity !== undefined && n.velocity !== PRACTICE_DEFAULT_VELOCITY).map(n => n.id));
      notesOf(song).find(n => written.has(n.id))!.velocity = PRACTICE_DEFAULT_VELOCITY;
    }), /do not keep the file's velocity/],
    ['a default without the derived performance\'s MIDI evidence', withAbsent, change('evidence dropped', song => {
      delete song.metadata.midi;
    }), /do not keep the file's velocity/],
    ['unknown MIDI hands assigned from the estimated staves', unknownMidi, change('staff hands', song => {
      for (const note of notesOf(song)) note.hand = (note.staff ?? 1) === 2 ? 'left' : 'right';
    }), /unknown-hand notes were assigned a hand/],
    ['unknown MIDI hands guessed after losing file evidence', unknownMidi, change('lost MIDI', song => {
      delete song.metadata.midi;
    }), /unknown-hand MIDI performance resolve to a hand/],
    ['a derived note moved to another part', twoPartPrinted, change('moved', song => {
      const [from, to] = song.tracks.filter(tr => tr.notes.length);
      to.notes.push(from.notes.pop()!);
      for (const note of to.notes) { delete note.startTick; delete note.endTick; }
    }), /not in their own track/],
  ];
  for (const [label, target, sabotaged, pattern] of controls) {
    assert.ok(target, `no bundled arrangement for "${label}"`);
    const { failures } = practiceArrangement(target.song, target.arrangement, bytes(target.arrangement.id), sabotaged);
    assert.ok(failures.some(f => pattern.test(f)), `${label} on ${target.arrangement.id} was not caught: ${failures.join(' | ')}`);
    t.diagnostic(`${label} (${target.arrangement.id}): caught`);
  }
});
