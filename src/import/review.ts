import { MAX_MANUAL_BPM, MAX_MIDI_BPM, noteSchema, songSchema, type Song, type SongNote, type SongTrack } from '../contracts';
import { createLesson } from '../engine';
import { measureGrid, upperBound } from '../engine/timeline';
import { MAX_NOTES } from '../music/common';
import { performanceFromScore } from '../music/scoreMidi';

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
  midi?: MidiEdit;
}

export type MidiEdit =
  | { kind: 'include'; track: string; include: boolean }
  | { kind: 'hand'; track: string; before?: SongTrack['hand']; after?: SongTrack['hand'] }
  | { kind: 'transpose'; semitones: number };

export interface ArrangementDraft {
  music: Song;
  excluded: ReadonlySet<string>;
  shifts: ReadonlyMap<string, number>;
}

export function startDraft(music: Song): ArrangementDraft {
  return { music, excluded: new Set(), shifts: new Map() };
}

// MIDI controllers may be on a different track than the notes they sustain.
// Mute note events only, never the program, pedal or global tempo/meter maps.
export function selectedScore({ music, excluded, shifts }: ArrangementDraft): Song {
  if (!excluded.size && !shifts.size) return music;
  const tracks = music.tracks.map(track => excluded.has(track.id) ? { ...track, notes: [] } : track);
  const changedKey = tracks.some(track => track.notes.length && (shifts.get(track.id) ?? 0) % 12);
  return { ...music, tracks, ...(changedKey && { keySignature: undefined, keyChanges: undefined }) };
}

export function transposeDraft(draft: ArrangementDraft, delta: number): ArrangementDraft {
  if (!Number.isInteger(delta)) throw new Error('Transpose by a whole number of semitones.');
  const shifts = new Map(draft.shifts);
  const tracks = draft.music.tracks.map(track => {
    if (!track.notes.length || draft.excluded.has(track.id)) return track;
    const shift = (shifts.get(track.id) ?? 0) + delta;
    if (shift) shifts.set(track.id, shift);
    else shifts.delete(track.id);
    const notes = track.notes.map(note => {
      const midiNote = note.midiNote + delta;
      if (midiNote < 0 || midiNote > 127) throw new Error('This shift would move notes outside MIDI 0–127. Nothing was changed.');
      const shifted = { ...note, midiNote };
      delete shifted.spelling;
      delete shifted.accidental;
      delete shifted.fingering;
      return shifted;
    });
    return { ...track, notes };
  });
  return { ...draft, music: { ...draft.music, tracks }, shifts };
}

export function editDraft(draft: ArrangementDraft, edit: Edit): ArrangementDraft {
  const { music } = draft;
  const action = edit.midi;
  if (!action) {
    if (!edit.before && edit.after && music.tracks.reduce((count, t) => count + t.notes.length, 0) >= MAX_NOTES) {
      throw new Error('This score has reached the 100,000-note limit.');
    }
    const next = { ...draft, music: editScore(music, edit) };
    if (!selectedScore(next).tracks.some(t => t.notes.length)) throw new Error('Keep at least one playable note.');
    return next;
  }
  if (music.sourceType !== 'midi') throw new Error('Choose a MIDI file before changing the arrangement.');
  if (action.kind === 'transpose') return transposeDraft(draft, action.semitones);
  const track = music.tracks.find(t => t.id === action.track);
  if (!track) throw new Error('Select a MIDI track.');
  if (action.kind === 'hand') {
    const tracks = music.tracks.map(t => t === track ? { ...track, hand: action.after } : t);
    return { ...draft, music: { ...music, tracks } };
  }
  const excluded = new Set(draft.excluded);
  if (action.include) excluded.delete(action.track);
  else excluded.add(action.track);
  if (!music.tracks.some(t => t.notes.length && !excluded.has(t.id))) throw new Error('Keep at least one track with notes.');
  return { ...draft, excluded };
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
  if (addedId) {
    delete note.region;
    // A learner-added note has no matching event in the original MIDI.
    delete note.startTick;
    delete note.endTick;
    delete note.sourceMidiNote;
    delete note.program;
    delete note.programExplicit;
    delete note.releaseVelocity;
    delete note.releaseOrder;
  }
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
  const action = edit.midi;
  if (action?.kind === 'hand') return { midi: { ...action, before: action.after, after: action.before } };
  if (action?.kind === 'include') return { midi: { ...action, include: !action.include } };
  if (action?.kind === 'transpose') return { midi: { ...action, semitones: -action.semitones } };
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
  const notes = [...track.notes];
  const index = before ? notes.findIndex(n => n.id === before.id) : notes.length;
  if (after) {
    notes.splice(index, before ? 1 : 0, after);
    // Preserve the source order of simultaneous MIDI events, including unisons.
    if (song.sourceType !== 'midi') notes.sort((a, b) => a.startBeat - b.startBeat || a.midiNote - b.midiNote);
    else if (after.startBeat !== before?.startBeat) notes.sort((a, b) => a.startBeat - b.startBeat);
  } else notes.splice(index, 1);
  const tracks = song.tracks.map(t => t === track ? { ...t, notes } : t);
  if (!tracks.some(t => t.notes.length)) throw new Error('Keep at least one playable note.');
  return { ...song, tracks };
}

export function atTempo(song: Song, tempo: number): Song {
  if (tempo === song.tempo) return song;
  const scale = tempo / song.tempo;
  const tempoChanges = song.tempoChanges?.map(c => ({ ...c, tempo: c.tempo * scale }));
  if (!Number.isFinite(tempo) || tempo <= 0 || tempo > Math.max(MAX_MANUAL_BPM, song.tempo)) {
    throw new Error('Choose a positive opening tempo up to 1,000 BPM or the original tempo, whichever is faster.');
  }
  const limit = song.sourceType === 'midi' ? MAX_MIDI_BPM : MAX_MANUAL_BPM;
  if (tempoChanges?.some(c => !(c.tempo > 0 && c.tempo <= limit))) {
    throw new Error(`Tempo changes must be positive and no faster than ${limit.toLocaleString()} BPM.`);
  }
  return { ...song, tempo, tempoChanges };
}

export function finalizeScore(song: Song, title: string, tempo: number, confirmed: boolean) {
  const review = song.metadata.recognition === 'review';
  if (review && !confirmed) throw new Error('Review the interpreted notes before generating a lesson.');
  if (!title.trim()) throw new Error('Give the piece a title.');
  const result = songSchema.safeParse({
    ...atTempo(song, tempo), title, metadata: review ? { ...song.metadata, recognition: 'reviewed' } : song.metadata,
  });
  if (!result.success) throw new Error('Check the corrected notes and tempo.');
  const score = result.data;
  const performance = score.sourceType === 'midi' || score.sourceType === 'manual'
    ? score : performanceFromScore(score).song;
  createLesson(performance);
  return performance;
}

export function editHistory(edits: readonly Edit[]) {
  function values(note?: SongNote) {
    if (!note) return null;
    const { id, midiNote, startBeat, durationBeats, hand, measure } = note;
    return { id, midiNote, startBeat, durationBeats, hand, measure };
  }
  return edits.map(edit => JSON.stringify(edit.midi ? { midi: edit.midi } : edit.timing
    ? { timing: edit.timing }
    : { track: edit.track, before: values(edit.before), after: values(edit.after) }));
}
