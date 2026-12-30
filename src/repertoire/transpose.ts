import type { Song } from '../contracts';
import { selectedScore, startDraft, transposeDraft } from '../import/review';
import { withMidiNotation } from '../music/midiNotation';
import { findArrangement, licence, sourceLink } from './catalogue';

// Keep the source performance (including same-tick pedal ordering), not the source's
// identity, catalogue link, file ownership, or claims about the original engraving.
export function transposedPracticeCopy(song: Song, shift: number, id: string): Song {
  if (!id.startsWith('drill:') || id === song.id || song.metadata.recognition === 'review') {
    throw new Error('Choose a reviewed score and a new practice copy.');
  }
  if (!shift || Math.abs(shift) > 12) throw new Error('Choose a shift of 1 to 12 semitones up or down.');
  const shifted = selectedScore(transposeDraft(startDraft(song), shift));
  const edition = findArrangement(song.id)?.arrangement;
  const { provenance, midi, attribution, license, difficulty } = song.metadata;
  const amount = `${shift > 0 ? '+' : ''}${shift} semitone${Math.abs(shift) === 1 ? '' : 's'}`;
  const source = edition ? sourceLink(edition)?.url : provenance?.sourceUrl;
  const terms = edition ? licence(edition).url : undefined;
  return withMidiNotation({
    ...shifted, id, title: `${amount} · ${song.title}`.slice(0, 512),
    sourceType: song.sourceType === 'midi' ? 'midi' : 'manual',
    metadata: {
      midi, difficulty, handPolicy: 'assigned', skills: ['drill', 'transpose'],
      attribution: provenance?.attribution ?? attribution, license: provenance?.license ?? license,
      objective: `Practice copy · ${amount}`,
      explanation: [
        `Transposed from ${song.title}. Progress belongs to this exercise, not the original.`,
        provenance?.arranger && `Arranger: ${provenance.arranger}`, source, terms,
      ].filter(Boolean).join('\n'),
    },
  });
}
