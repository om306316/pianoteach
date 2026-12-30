import { model } from '../../content/sources/difficulty-model.json';
import type { Difficulty, Hand, MidiSource, Song, SongTrack } from '../contracts/music';
import { check } from './common';
import { legacyDifficulty, levelFromMetrics, measureScore, nameHand } from './scoreMetrics';

export interface MidiTrackAnalysis {
  trackId: string;
  name: string;
  instrument?: string;
  noteCount: number;
  pitchMin?: number;
  pitchMax?: number;
  channels: number[];
  programs: number[];
  piano: 'piano' | 'possible' | 'mixed' | 'non-piano' | 'percussion' | 'silent';
  suggestedHand?: Hand;
  handSource: 'marked' | 'estimated' | 'unknown';
  role: 'melody' | 'accompaniment' | 'mixed' | 'unknown';
  evidence: string[];
}

export interface MidiMetrics {
  durationMs: number;
  noteCount: number;
  uniquePitches: number;
  pitchMin: number;
  pitchMax: number;
  onsetCount: number;
  maxSimultaneous: number;
  maxOverlap: number;
  chordCount: number;
  chordDensity: number;
  averageNoteMs: number;
  notesPerSecond: number;
  tempoMin: number;
  tempoMax: number;
  activeTracks: number;
  leftNoteCount: number;
  rightNoteCount: number;
  unassignedNoteCount: number;
  bothHandsActiveRatio: number;
  handIndependence: number;
  rhythmicComplexity: number;
}

export interface MidiAnalysis {
  tracks: MidiTrackAnalysis[];
  metrics: MidiMetrics;
  difficulty: Difficulty;
}

export type MidiInspection = { analysis: MidiAnalysis; error?: never } | { error: string; analysis?: never };

type DirectoryEntry = MidiSource['tracks'][number];
const sorted = (items: Set<number>) => Array.from(items).sort((a, b) => a - b);

function describeTrack(track: SongTrack, source?: DirectoryEntry) {
  const { id: trackId, name, instrument, notes } = track;
  const text = `${name} ${instrument ?? ''}`.replace(/[_-]/g, ' ');
  const evidence: string[] = [];
  const parts = new Set<Hand | undefined>();
  const channels = new Set<number>();
  const programs = new Set<number>();
  const starts = new Set<number>();
  const pitches = new Uint32Array(128);
  let low = 127, high = 0, start = Infinity, end = 0;
  let drums = 0, keys = 0, other = 0, keyboard = 0;
  for (const n of notes) {
    const channel = n.channel ?? track.channel;
    const program = n.program ?? track.program;
    if (channel !== undefined) channels.add(channel);
    if (program !== undefined) programs.add(program);
    if (channel === 9) drums++;
    else if (program !== undefined && n.programExplicit !== false) {
      if (program <= 5) keys++;
      else if (program <= 7) keyboard++;
      else other++;
    }
    parts.add(n.hand ?? (track.hand === 'both' ? undefined : track.hand));
    starts.add(n.startBeat);
    pitches[n.midiNote]++;
    low = Math.min(low, n.midiNote);
    high = Math.max(high, n.midiNote);
    start = Math.min(start, n.startBeat);
    end = Math.max(end, n.startBeat + n.durationBeats);
  }
  const count = notes.length;
  let median = 0, cumulative = 0;
  while (median < 127 && (cumulative += pitches[median]) < count / 2) median++;
  const marked = parts.size === 1 ? parts.values().next().value : undefined;
  const pianoName = /\b(?:piano(?:forte)?|grand piano|pno|rhodes|wurlitzer)\b/i.test(text);
  const drumName = /\b(?:drums?|percussion|kit|cymbals?)\b/i.test(text);
  const otherName = /\b(?:violin|viola|cello|strings?|guitar|flute|trumpet|clarinet|sax(?:ophone)?|choir|vocals?|organ)\b/i.test(text);
  const implicit = count - drums - keys - keyboard - other;
  let piano: MidiTrackAnalysis['piano'];
  if (!count) {
    piano = 'silent';
    evidence.push('No playable notes in this track.');
    for (const channel of source?.channels ?? []) channels.add(channel);
    for (const change of track.programChanges ?? []) programs.add(change.program);
  } else {
    if (drums) evidence.push('Channel 10 normally carries percussion.');
    if (keys) evidence.push('A piano program is active at note-on.');
    if (keyboard) evidence.push('Harpsichord or clavinet program; check suitability for piano.');
    if (other) evidence.push('A non-piano program is active at note-on.');
    if (pianoName) evidence.push('The track or instrument names a piano.');
    if (otherName || drumName) evidence.push('The track or instrument names a different instrument.');
    if (implicit) evidence.push('Some attacks have no explicit program; default program 0 is not proof of piano.');
    if (drums === count) piano = 'percussion';
    else if (drums || ((keys || keyboard || pianoName) && (other || otherName || drumName))) piano = 'mixed';
    else if (drumName) piano = 'percussion';
    else if (other || otherName) piano = other && implicit && !otherName ? 'mixed' : 'non-piano';
    else if (keyboard || (!pianoName && keys < count)) piano = 'possible';
    else piano = 'piano';
  }
  const summary: MidiTrackAnalysis = {
    trackId, name, instrument, noteCount: count, channels: sorted(channels), programs: sorted(programs),
    pitchMin: count ? low : undefined, pitchMax: count ? high : undefined,
    piano, suggestedHand: marked, handSource: marked ? 'marked' : 'unknown', role: 'unknown', evidence,
  };
  const melodic = /\b(?:melody|lead|theme|solo)\b/i.test(text);
  const backing = /\b(?:accomp(?:animent)?|backing|ostinato|bass line|chords?)\b/i.test(text);
  const candidate = piano === 'piano' || piano === 'possible';
  const line = starts.size >= 2 && starts.size >= 0.9 * count && high > low;
  if (marked) evidence.push(`The score assigns the ${marked} hand.`);
  if (candidate && (melodic || backing)) {
    summary.role = melodic && backing ? 'mixed' : melodic ? 'melody' : 'accompaniment';
    evidence.push('The part name suggests its musical role.');
  }
  const bothNamed = /\b(?:left|l\.?\s*h)\b/i.test(text) && /\b(?:right|r\.?\s*h)\b/i.test(text);
  const estimable = !marked && !bothNamed && parts.size === 1 && track.hand !== 'both';
  return { summary, start, end, median, line, candidate, estimable, hint: nameHand(text) };
}

type Part = ReturnType<typeof describeTrack>;

function compareParts(candidates: Part[]) {
  if (candidates.length === 1) {
    const { summary, line } = candidates[0];
    if (line && summary.role === 'unknown') {
      summary.role = 'melody';
      summary.evidence.push('A mostly single-note line suggests a melody, not a particular hand.');
    }
    return;
  }
  if (candidates.length !== 2) return;
  const [low, high] = candidates.sort((a, b) => a.median - b.median);
  if (low.end <= high.start || high.end <= low.start || high.median - low.median < 4) return;
  const paired = low.hint !== 'right' && high.hint !== 'left' &&
    low.summary.suggestedHand !== 'right' && high.summary.suggestedHand !== 'left';
  const lowRole = low.summary.role, highRole = high.summary.role;
  for (const part of candidates) {
    const { summary, estimable } = part;
    const upper = part === high;
    const hasContext = low.summary.noteCount > 1 && high.summary.noteCount > 1 || low.hint === 'left' && high.hint === 'right';
    if (estimable && paired && hasContext) {
      summary.suggestedHand = upper ? 'right' : 'left';
      summary.handSource = 'estimated';
      summary.evidence.push(`Estimated from the ${upper ? 'higher' : 'lower'} register of two concurrent parts. Check crossings.`);
    }
    if (summary.role === 'unknown') {
      const other = upper ? lowRole : highRole;
      if (other === 'melody') summary.role = 'accompaniment';
      else if (other === 'accompaniment') summary.role = 'melody';
      else if (hasContext) summary.role = upper ? (part.line ? 'melody' : 'mixed') : 'accompaniment';
      if (summary.role === 'unknown') continue;
      summary.evidence.push('Role estimated from the paired lines, not from a hand assignment.');
    }
  }
}

export function analyzeMidi(song: Song): MidiAnalysis {
  const result = inspectMidi(song);
  if (!result.analysis) throw new Error(result.error);
  return result.analysis;
}

// Only a selection with no matching playable tracks can use register-only notation.
// Invalid timing and unexpected analysis failures must reach the caller.
export function inspectMidi(song: Song): MidiInspection {
  const source = song.metadata.midi;
  check(song.sourceType === 'midi' || source, 'Choose a MIDI score for track analysis.');
  const playing = new Map(song.tracks.map(t => [t.id, t]));
  const parts = source ? source.tracks.map((entry, i) =>
    describeTrack(playing.get(entry.id) ?? {
      id: entry.id, name: entry.name ?? entry.instrument ?? `Track ${i + 1}`, instrument: entry.instrument, notes: [],
    }, entry)) : song.tracks.map(track => describeTrack(track));
  const tracks = parts.map(p => p.summary);
  const active = tracks.filter(t => t.noteCount > 0);
  if (!active.length) return { error: 'No playable MIDI notes to analyze.' };
  compareParts(parts.filter(p => p.candidate));

  // Only stated or accepted hands count toward coordination, never a suggestion.
  const hands = new Map(song.tracks.map(t => [t.id, t.hand ?? 'unknown'] as const));
  const { metrics: m, end, clock, onsetCount, chordCount, uniquePitches, maxAttacks, totalNoteMs } =
    measureScore(song, hands, song.pickupBeats ?? 0, model, 'exact');
  const endBeat = Math.max(end, source ? source.durationTicks / source.ticksPerQuarterNote : 0);
  const durationMs = clock.millisecondsAt(endBeat);
  let tempoMin = clock.bpmAt(0), tempoMax = tempoMin;
  for (const { startBeat } of song.tempoChanges ?? []) {
    if (startBeat >= endBeat) continue;
    const tempo = clock.bpmAt(startBeat);
    tempoMin = Math.min(tempoMin, tempo);
    tempoMax = Math.max(tempoMax, tempo);
  }
  const { noteCount, leftNoteCount, rightNoteCount } = m;
  const handMode = leftNoteCount === noteCount ? 'left_hand' : rightNoteCount === noteCount ? 'right_hand' : 'both_hands';
  const analysis: MidiAnalysis = {
    tracks, difficulty: legacyDifficulty(levelFromMetrics(m, handMode)),
    metrics: {
      durationMs, noteCount, uniquePitches, pitchMin: m.pitchMin, pitchMax: m.pitchMax, onsetCount,
      maxSimultaneous: maxAttacks, maxOverlap: m.maxSimultaneous, chordCount, chordDensity: chordCount / onsetCount,
      averageNoteMs: totalNoteMs / noteCount, notesPerSecond: durationMs ? 1000 * noteCount / durationMs : 0, tempoMin, tempoMax,
      activeTracks: active.length, leftNoteCount, rightNoteCount, unassignedNoteCount: noteCount - leftNoteCount - rightNoteCount,
      bothHandsActiveRatio: m.bothHandsActiveRatio, handIndependence: m.handIndependence, rhythmicComplexity: m.rhythmicComplexity,
    },
  };
  return { analysis };
}
