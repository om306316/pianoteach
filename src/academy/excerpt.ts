import type { Song, SongNote, SongTrack } from '../contracts';
import { assignedHandsOnly, measureGrid, resolveHand, tempoMap } from '../engine/timeline';

// Bars `from`–`to` of an existing score as a self-contained score starting at beat zero.
// Every selected source note keeps its pitch, written onset within the bar, duration, velocity,
// fingering and spelling. As in a lesson range, a note tied past the last bar is clipped at that bar line.
// Hands are written onto each note so the excerpt keeps the source's hand evidence.
export function excerpt(source: Song, from: number, to: number): Omit<Song, 'id' | 'title' | 'metadata'> & Pick<Song, 'metadata'> {
  const bars = measureGrid(source);
  const count = bars.length - 1;
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to > count || from > to) {
    throw new RangeError(`${source.id} has bars 1–${count}; bars ${from}–${to} are not available.`);
  }
  const start = bars[from - 1];
  const end = bars[to];
  const within = (n: { measure: number; startBeat: number }) =>
    n.measure >= from && n.measure <= to && n.startBeat >= start - 1e-9 && n.startBeat < end - 1e-9;
  const rebase = <T extends { measure: number; startBeat: number }>(n: T): T =>
    ({ ...n, measure: n.measure - from + 1, startBeat: n.startBeat - start });
  const tracks: SongTrack[] = [];
  for (const track of source.tracks) {
    const notes: SongNote[] = [];
    for (const n of track.notes) {
      if (!within(n)) continue;
      const note: SongNote = { ...rebase(n), durationBeats: Math.min(n.durationBeats, end - n.startBeat) };
      const hand = resolveHand(n, track, source);
      if (hand) note.hand = hand;
      // Absolute ticks and page regions describe the whole source file, not this excerpt.
      delete note.startTick;
      delete note.endTick;
      delete note.region;
      delete note.sourcePage;
      if (note.restBefore) note.restBefore = Math.min(note.startBeat, note.restBefore);
      if (note.restBefore === 0) delete note.restBefore;
      notes.push(note);
    }
    const rests = (track.rests ?? []).filter(within).map(r => ({ ...rebase(r), durationBeats: Math.min(r.durationBeats, end - r.startBeat) }));
    if (!notes.length && !rests.length) continue;
    const initial = new Map<number, NonNullable<SongTrack['clefs']>[number]>();
    const changes: NonNullable<SongTrack['clefs']> = [];
    for (const clef of track.clefs ?? []) {
      const staff = clef.staff ?? 1;
      if (clef.startBeat <= start + 1e-9) {
        if (clef.startBeat >= (initial.get(staff)?.startBeat ?? -1)) initial.set(staff, clef);
      } else if (within(clef)) changes.push(rebase(clef));
    }
    const clefs = [...initial.values()].map(c => ({ ...c, measure: 1, startBeat: 0 })).concat(changes);
    const pedals: NonNullable<SongTrack['pedals']> = [];
    const down = new Map<number, boolean>();
    for (const p of [...(track.pedals ?? [])].sort((a, b) => a.startBeat - b.startBeat || (a.order ?? 0) - (b.order ?? 0))) {
      if (p.startBeat < start - 1e-9) down.set(p.channel ?? 0, p.down);
      else if (p.startBeat <= end + 1e-9) pedals.push({ ...p, startBeat: p.startBeat - start });
    }
    for (const [channel, isDown] of down) if (isDown) pedals.unshift({ startBeat: 0, down: true, channel });
    tracks.push({
      ...track, notes, rests, clefs,
      pedals: pedals.length ? pedals : undefined,
      programChanges: track.programChanges?.filter(c => c.startBeat >= start && c.startBeat < end)
        .map(c => ({ ...c, startBeat: c.startBeat - start })),
    });
  }
  const inside = <T extends { startBeat: number }>(items: readonly T[] = []) => [...items]
    .filter(c => c.startBeat > start + 1e-9 && c.startBeat < end - 1e-9)
    .sort((a, b) => a.startBeat - b.startBeat)
    .map(c => ({ ...c, startBeat: c.startBeat - start }));
  let meter = source.timeSignature;
  for (const c of [...(source.timeSignatureChanges ?? [])].sort((a, b) => a.startBeat - b.startBeat)) {
    if (c.startBeat <= start + 1e-9) meter = c;
  }
  let key = source.keySignature;
  for (const c of [...(source.keyChanges ?? [])].sort((a, b) => a.startBeat - b.startBeat)) {
    if (c.startBeat <= start + 1e-9) key = c.keySignature;
  }
  const totalMeasures = to - from + 1;
  const labels = new Map((source.measures ?? []).map(b => [b.measure, b.label]));
  return {
    composer: source.composer,
    sourceType: source.sourceType === 'midi' || source.sourceType === 'musicxml' ? source.sourceType : 'manual',
    tempo: tempoMap(source).bpmAt(start),
    tempoChanges: inside(source.tempoChanges),
    timeSignature: { numerator: meter.numerator, denominator: meter.denominator },
    timeSignatureChanges: inside(source.timeSignatureChanges),
    keySignature: key,
    keyChanges: inside(source.keyChanges),
    totalMeasures,
    pickupBeats: from === 1 ? source.pickupBeats : undefined,
    measures: Array.from({ length: totalMeasures }, (_, i) => ({
      measure: i + 1, label: labels.get(from + i) ?? String(from + i),
      startBeat: bars[from + i - 1] - start, durationBeats: bars[from + i] - bars[from + i - 1],
    })),
    tracks,
    metadata: {
      ...(assignedHandsOnly(source) && { handPolicy: 'assigned' as const }),
      difficulty: source.metadata.difficulty,
      attribution: source.metadata.attribution,
      license: source.metadata.license,
    },
  };
}
