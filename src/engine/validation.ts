import type { Song } from '../contracts';

export function validationSong(): Song {
  return {
    id: 'keyflow-validation',
    title: 'KeyFlow MIDI Validation',
    sourceType: 'manual',
    tempo: 100,
    timeSignature: { numerator: 4, denominator: 4 },
    totalMeasures: 1,
    measures: [{ measure: 1, startBeat: 0, durationBeats: 4 }],
    tracks: [{
      id: 'right', name: 'Piano', hand: 'right',
      notes: [60, 62, 64, 67].map((midiNote, startBeat) => ({
        id: `validation-${startBeat}`, measure: 1, midiNote, startBeat, durationBeats: 1,
      })),
    }],
    metadata: { difficulty: 'beginner' },
  };
}
