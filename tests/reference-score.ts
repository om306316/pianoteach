import { noteName, songSchema, type PianoNoteEvent, type Song } from '../src/contracts';

// Hand-annotated attacks, independent of the file fixtures and their parsers.
export const attacks = [
  { startBeat: 0, measure: 1, durationBeats: 1, pitches: [60] },
  { startBeat: 1, measure: 1, durationBeats: 1, pitches: [62] },
  { startBeat: 2, measure: 1, durationBeats: 1, pitches: [64] },
  { startBeat: 3, measure: 1, durationBeats: 1, pitches: [67] },
  { startBeat: 4, measure: 2, durationBeats: 1, pitches: [60, 64, 67] },
  { startBeat: 5, measure: 2, durationBeats: 2, pitches: [69] },
];

export function referenceScore(): Song {
  return songSchema.parse({
    id: 'qa-study', title: 'Two bars', sourceType: 'manual', metadata: {},
    tempo: 60, timeSignature: { numerator: 4, denominator: 4 }, totalMeasures: 2,
    tracks: [{
      id: 'keys', name: 'Piano', hand: 'right',
      notes: attacks.flatMap(({ pitches, ...position }) =>
        pitches.map(midiNote => ({ id: `${position.startBeat}:${midiNote}`, midiNote, ...position }))),
    }],
  });
}

export function key(
  midiNote: number, timestampMs: number, eventType: PianoNoteEvent['eventType'] = 'note_on',
): PianoNoteEvent {
  return {
    id: `${timestampMs}:${midiNote}:${eventType}`, source: 'midi', channel: 2,
    eventType, timestampMs, midiNote, noteName: noteName(midiNote),
    velocity: eventType === 'note_on' ? 90 : 0, confidence: 1,
  };
}
