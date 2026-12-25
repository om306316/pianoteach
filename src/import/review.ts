import { noteSchema, songSchema, type Song, type SongNote } from '../contracts';
import { createLesson } from '../engine';
import { measureGrid, upperBound } from '../engine/timeline';

export type NoteValues = Pick<SongNote, 'midiNote' | 'startBeat' | 'durationBeats' | 'hand'>;
interface TimingEdit {
  measure: number;
  startBeat: number;
  importedBeats: number;
  expectedBeats: number;
  undo?: boolean;
}

export interface Edit {
  track?: string;
  before?: SongNote;
  after?: SongNote;
  timing?: TimingEdit;
}

export function correctNote(song: Song, original: SongNote, values: NoteValues, addedId?: string): SongNote {
  const bars = measureGrid(song);
  const end = bars[bars.length - 1];
  const { midiNote, startBeat, durationBeats, hand } = values;
  if (startBeat < 0 || startBeat >= end || startBeat + durationBeats > end + 1e-7) {
    throw new Error('Place the note and its release within the score.');
  }
  const note: SongNote = {
    ...original, midiNote, startBeat, durationBeats, hand, id: addedId ?? original.id,
    measure: upperBound(bars, startBeat, n => n),
  };
  if (addedId || midiNote !== original.midiNote) {
    delete note.spelling;
    delete note.accidental;
    delete note.fingering;
  }
  if (addedId || startBeat !== original.startBeat || durationBeats !== original.durationBeats) {
    delete note.tied;
    delete note.dots;
    delete note.tuplet;
    delete note.restBefore;
  }
  if (addedId) delete note.region;
  delete note.confidence;
  const result = noteSchema.safeParse(note);
  if (!result.success) throw new Error('Use MIDI 0 to 127, a valid start and a positive duration.');
  return result.data;
}

export function measureEdit(song: Song, measure: number): Edit {
  const bar = song.measures?.[measure - 1];
  const mismatch = bar?.meterMismatch;
  if (!bar || bar.measure !== measure || !mismatch || bar.durationBeats <= mismatch.expectedBeats + 1e-7) {
    throw new Error('Select a measure longer than its meter.');
  }
  return { timing: { measure, startBeat: bar.startBeat, ...mismatch } };
}

export function inverseEdit(edit: Edit): Edit {
  if (edit.timing) return { timing: { ...edit.timing, undo: !edit.timing.undo } };
  return { track: edit.track, before: edit.after, after: edit.before };
}

function fitMeasure(song: Song, edit: TimingEdit): Song {
  const { measure, startBeat, importedBeats, expectedBeats, undo } = edit;
  const before = undo ? expectedBeats : importedBeats;
  const after = undo ? importedBeats : expectedBeats;
  const bar = song.measures?.[measure - 1];
  if (!bar || bar.measure !== measure || bar.startBeat !== startBeat || bar.durationBeats !== before
      || (undo ? bar.meterMismatch : bar.meterMismatch?.expectedBeats !== after)) {
    throw new Error('The measure changed. Select it again.');
  }
  const oldEnd = startBeat + before;
  const newEnd = startBeat + after;
  // Move the following music intact. Never compress the voice that overran
  // the bar, cut a hold or guess what to do with a marking inside the gap.
  function shift<T extends { startBeat: number; durationBeats?: number }>(event: T): T {
    if (event.startBeat >= oldEnd) return { ...event, startBeat: newEnd + (event.startBeat - oldEnd) };
    if (!undo && (event.startBeat >= newEnd || event.startBeat + (event.durationBeats ?? 0) > newEnd + 1e-7)) {
      throw new Error('Correct notes past the new barline first. For overlapping ties, rests or markings, edit the MusicXML.');
    }
    return event;
  }
  return {
    ...song,
    measures: song.measures!.map(m => m === bar ? {
      ...m, durationBeats: after, meterMismatch: undo ? { importedBeats, expectedBeats } : undefined,
    } : m.measure > measure ? shift(m) : m),
    tracks: song.tracks.map(track => ({
      ...track, notes: track.notes.map(shift),
      ...(track.rests && { rests: track.rests.map(shift) }),
      ...(track.clefs && { clefs: track.clefs.map(shift) }),
      ...(track.pedals && { pedals: track.pedals.map(shift) }),
      ...(track.programChanges && { programChanges: track.programChanges.map(shift) }),
    })),
    ...(song.tempoChanges && { tempoChanges: song.tempoChanges.map(shift) }),
    ...(song.timeSignatureChanges && { timeSignatureChanges: song.timeSignatureChanges.map(shift) }),
    ...(song.keyChanges && { keyChanges: song.keyChanges.map(shift) }),
  };
}

export function editScore(song: Song, change: Edit): Song {
  if (change.timing) return fitMeasure(song, change.timing);
  const { before, after } = change;
  const track = song.tracks.find(t => t.id === change.track);
  if (!track || (!before && !after) || (before && !track.notes.some(n => n.id === before.id))) {
    throw new Error('Select a note in this score.');
  }
  const notes = track.notes.filter(n => n.id !== before?.id);
  if (after) {
    notes.push(after);
    notes.sort((a, b) => a.startBeat - b.startBeat || a.midiNote - b.midiNote);
  }
  const tracks = song.tracks.map(t => t === track ? { ...t, notes } : t);
  if (!tracks.some(t => t.notes.length)) throw new Error('Keep at least one playable note.');
  return { ...song, tracks };
}

export function finalizeScore(song: Song, title: string, tempo: number, confirmed: boolean) {
  const review = song.metadata.recognition === 'review';
  if (review && !confirmed) throw new Error('Review the interpreted notes before generating a lesson.');
  if (!title.trim()) throw new Error('Give the piece a title.');
  const scale = tempo / song.tempo;
  const result = songSchema.safeParse({
    ...song, title, tempo, metadata: review ? { ...song.metadata, recognition: 'reviewed' } : song.metadata,
    tempoChanges: song.tempoChanges?.map(c => ({ ...c, tempo: c.tempo * scale })),
  });
  if (!result.success) throw new Error('Check the corrected notes and tempo. Tempo changes must stay within 1 to 1,000 BPM.');
  createLesson(result.data);
  return result.data;
}

export function editHistory(edits: readonly Edit[]) {
  function values(note?: SongNote) {
    if (!note) return null;
    const { id, midiNote, startBeat, durationBeats, hand, measure } = note;
    return { id, midiNote, startBeat, durationBeats, hand, measure };
  }
  return edits.map(edit => JSON.stringify(edit.timing
    ? { timing: edit.timing }
    : { track: edit.track, before: values(edit.before), after: values(edit.after) }));
}
