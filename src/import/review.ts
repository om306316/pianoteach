import { noteSchema, songSchema, type Song, type SongNote } from '../contracts';
import { createLesson } from '../engine';
import { measureGrid, upperBound } from '../engine/timeline';

export type NoteValues = Pick<SongNote, 'midiNote' | 'startBeat' | 'durationBeats' | 'hand'>;
export interface Edit {
  track: string;
  before?: SongNote;
  after?: SongNote;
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

export function editScore(song: Song, change: Edit): Song {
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
  return edits.map(edit => JSON.stringify({ track: edit.track, before: values(edit.before), after: values(edit.after) }));
}
