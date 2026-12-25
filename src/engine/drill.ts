import {
  noteName, songSchema, type Hand, type Mistake, type Selection, type SkillMetrics, type Song, type SongNote, type SongTrack,
} from '../contracts';
import { compile, measureGrid, resolveHand, tempoMap } from './timeline';

export type DrillMetrics = SkillMetrics & {
  selection?: Pick<Selection, 'hand' | 'trackIds' | 'fromMeasure' | 'toMeasure'>;
};

function selectedScore(song: Song, selection: DrillMetrics['selection']): Song | null {
  const { hand, trackIds, fromMeasure, toMeasure } = selection ?? {};
  if ((!hand || hand === 'both') && !trackIds && !fromMeasure && !toMeasure) return song;
  // Use the same unison, melody and duration rules as the original practice run.
  const selected = new Map<string, SongNote>();
  try {
    const { events } = compile(song, { hand, trackIds, fromMeasure, toMeasure });
    for (const event of events) for (const note of event.notes) selected.set(note.id, note);
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
  const tracks = song.tracks.map(track => ({
    ...track, notes: track.notes.flatMap(n => selected.get(n.id) ?? []),
  })).filter(track => track.notes.length);
  return { ...song, tracks };
}

function focus(song: Song, mistakes: Mistake[]) {
  const measures = new Set(mistakes.map(m => m.measure));
  const notes = new Map<number, { note: SongNote; hand: Hand }[]>();
  for (const track of song.tracks) {
    for (const n of track.notes) {
      if (!measures.has(n.measure)) continue;
      if (!notes.has(n.measure)) notes.set(n.measure, []);
      notes.get(n.measure)!.push({ note: n, hand: resolveHand(n, track) });
    }
  }
  const tally = new Map<string, number>();
  let most = 0;
  let target: Mistake | undefined;
  for (const m of mistakes) {
    const matches = notes.get(m.measure)?.some(({ note, hand }) =>
      (!m.targetId || note.id === m.targetId) && (m.beat === undefined || note.startBeat === m.beat) &&
      (!m.hand || hand === m.hand) && m.expected.includes(note.midiNote));
    if (!matches) continue;
    const key = `${m.measure}:${m.hand}:${m.kind}`;
    const count = (tally.get(key) ?? 0) + 1;
    tally.set(key, count);
    if (count >= most) {
      most = count;
      target = m;
    }
  }
  return target;
}

function instruction(m: Mistake): string {
  const pitches = m.expected.map(noteName).join('–');
  switch (m.kind) {
    case 'pitch': return `Name ${pitches} aloud and find it before playing the preceding note.`;
    case 'octave': return `Find ${pitches} from middle C. Check the octave number before playing.`;
    case 'timing': {
      const hint = m.deviationMs === undefined ? '' : m.deviationMs < 0 ? 'You arrived early. ' : 'You arrived late. ';
      return `${hint}Count eighths aloud, then place ${pitches} with the click in Continuous Play.`;
    }
    case 'miss': return m.expected.length > 1
      ? `Prepare ${m.hand ? `your ${m.hand} hand` : 'the missing notes'} first. Play the whole ${pitches} chord together in Wait for Me, then on the click in Continuous Play.`
      : `Locate ${pitches} before the pulse reaches it. Rehearse in Wait for Me, then try Continuous Play.`;
    case 'extra': return `Prepare ${pitches} with the other fingers resting lightly. Listen for any unintended neighbor.`;
    case 'hold': return `Keep ${pitches} sounding to the end of its written value. Try Strict hold with the pedal up.`;
    case 'chord': return `Prepare ${pitches} silently, then land the whole chord in one motion, without rolling it.`;
  }
}

function cropTrack(track: SongTrack, hand: Hand | undefined, from: number, to: number, start: number, end: number) {
  const inside = (n: { measure: number; startBeat: number }) =>
    n.measure >= from && n.measure <= to && n.startBeat >= start && n.startBeat < end;
  const local = <T extends { measure: number; startBeat: number; durationBeats: number }>(n: T) => ({
    ...n, measure: n.measure - from + 1, startBeat: n.startBeat - start,
    durationBeats: Math.min(n.durationBeats, end - n.startBeat),
  });
  const notes: SongNote[] = [];
  for (const n of track.notes) {
    if (!inside(n)) continue;
    const part = resolveHand(n, track);
    if (hand && part !== hand) continue;
    const note = local(n);
    note.hand = part;
    delete note.sourcePage;
    delete note.region;
    if (note.restBefore) note.restBefore = Math.min(note.startBeat, note.restBefore);
    notes.push(note);
  }
  if (!notes.length) return null;

  const initial = new Map<number, NonNullable<SongTrack['clefs']>[number]>();
  const changes: NonNullable<SongTrack['clefs']> = [];
  for (const clef of track.clefs ?? []) {
    const staff = clef.staff ?? 1;
    if (clef.startBeat <= start && clef.startBeat >= (initial.get(staff)?.startBeat ?? 0)) initial.set(staff, clef);
    else if (inside(clef)) changes.push({ ...clef, startBeat: clef.startBeat - start, measure: clef.measure - from + 1 });
  }
  const clefs = [...initial.values()].map(c => ({ ...c, measure: 1, startBeat: 0 })).concat(changes);
  return {
    id: track.id, name: track.name, hand: hand ?? track.hand, channel: track.channel,
    instrument: 'Piano', program: 0, notes, clefs, rests: track.rests?.filter(inside).map(local),
    pedals: track.pedals?.filter(p => p.startBeat >= start && p.startBeat <= end)
      .map(p => ({ ...p, startBeat: p.startBeat - start })),
  };
}

export function makeDrill(song: Song, metrics: DrillMetrics): Song | null {
  if (!metrics.mistakes.length) return null;
  const score = selectedScore(song, metrics.selection);
  if (!score) return null;
  const m = focus(score, metrics.mistakes);
  if (!m) return null;
  const part = metrics.selection?.hand;
  const hand = part === 'left' || part === 'right' ? part
    : part === 'melody' || m.kind === 'chord' || m.expected.length > 1 ? undefined : m.hand;
  const to = m.measure;
  const hasLead = score.tracks.some(t =>
    t.notes.some(n => n.measure === to - 1 && (!hand || resolveHand(n, t) === hand)));
  const from = hasLead ? to - 1 : to;
  const bars = measureGrid(song);
  const start = bars[from - 1];
  const end = bars[to];
  const tracks = score.tracks.map(t => cropTrack(t, hand, from, to, start, end)).filter(t => t !== null);
  const changes = <T extends { startBeat: number }>(items: T[] = []) => items
    .filter(c => c.startBeat > start && c.startBeat < end)
    .sort((a, b) => a.startBeat - b.startBeat)
    .map(c => ({ ...c, startBeat: c.startBeat - start }));
  let meter = song.timeSignature;
  let signature = song.keySignature;
  for (const c of [...(song.timeSignatureChanges ?? [])].sort((a, b) => a.startBeat - b.startBeat)) {
    if (c.startBeat <= start) meter = c;
  }
  for (const c of [...(song.keyChanges ?? [])].sort((a, b) => a.startBeat - b.startBeat)) {
    if (c.startBeat <= start) signature = c.keySignature;
  }
  const totalMeasures = to - from + 1;
  const source = song.id.replace(/[^a-z0-9_-]+/gi, '-').slice(0, 96);
  const result = songSchema.safeParse({
    id: `drill-${source}-${to}-${m.kind}-${hand ?? 'both'}`,
    title: `Bar ${to} · ${song.title}`.slice(0, 512), composer: song.composer, sourceType: 'manual',
    tracks, totalMeasures, pickupBeats: from === 1 ? song.pickupBeats : undefined,
    measures: Array.from({ length: totalMeasures }, (_, i) => ({
      measure: i + 1, label: song.measures?.find(b => b.measure === from + i)?.label ?? String(from + i),
      startBeat: bars[from + i - 1] - start, durationBeats: bars[from + i] - bars[from + i - 1],
    })),
    tempo: tempoMap(song).bpmAt(start) * 0.8,
    tempoChanges: changes(song.tempoChanges).map(c => ({ ...c, tempo: c.tempo * 0.8 })),
    timeSignature: { numerator: meter.numerator, denominator: meter.denominator },
    timeSignatureChanges: changes(song.timeSignatureChanges),
    keySignature: signature, keyChanges: changes(song.keyChanges),
    metadata: {
      difficulty: song.metadata.difficulty, skills: ['drill', m.kind, ...(hand ? [hand] : [])],
      objective: `Play source bar ${to}${hand ? ` with your ${hand} hand` : ''} cleanly twice.`,
      explanation: `Listen to Demo at 80% of the original tempo. ${hasLead ? 'Use the first bar to prepare the second. ' : ''}${instruction(m)}`,
    },
  });
  return result.success ? result.data : null;
}
