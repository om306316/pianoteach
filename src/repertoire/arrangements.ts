import { noteName, songSchema, type Hand, type Song, type SongTrack } from '../contracts/music';
import { assignedHandsOnly, resolveHand } from '../engine/timeline';
import { statedHandMode } from '../import/provenance';
import { parseMusicFile } from '../music';
import { withMidiNotation } from '../music/midiNotation';
import { performanceFromScore } from '../music/scoreMidi';
import { decodeBase64 } from './bytes';
import {
  findArrangement, handModeLabels, levelAndHands, licence,
  type CatalogueArrangement, type CatalogueSong,
} from './catalogue';
import { matchesRecord } from './store';

export type PracticeHand = 'both' | 'right' | 'left' | 'melody';

// Unknown hand assignments have no trustworthy split: never offer a single hand for them.
export function handOptions(arrangement: Pick<CatalogueArrangement, 'handMode' | 'handsStatus'>): readonly PracticeHand[] {
  if (arrangement.handsStatus === 'unknown' || arrangement.handMode !== 'both_hands') return ['both'];
  return ['both', 'right', 'left', 'melody'];
}

export function fileName(arrangement: CatalogueArrangement) {
  return arrangement.scoreFile.path.replace(/^.*\//, '');
}

const allHands: readonly PracticeHand[] = ['both', 'right', 'left', 'melody'];

// Hand selections the practice screens may offer for any library song.
export function practiceHands(songId: string): readonly PracticeHand[] {
  const found = findArrangement(songId);
  return found ? handOptions(found.arrangement) : allHands;
}

export function practiceParts(song: Song): { parts: readonly PracticeHand[]; fullPart: string; handInfo?: string } {
  if (findArrangement(song.id) || (song.sourceType === 'manual' && !song.metadata.provenance && !assignedHandsOnly(song))) {
    return { parts: practiceHands(song.id), fullPart: partName(song.id) ?? 'Both hands', handInfo: handsNote(song.id) };
  }
  const mode = statedHandMode(song);
  if (!mode && assignedHandsOnly(song)) {
    const assigned = new Set<Hand>();
    for (const track of song.tracks) {
      for (const note of track.notes) {
        const hand = resolveHand(note, track, song);
        if (hand) assigned.add(hand);
      }
    }
    return {
      parts: allHands.filter(part => part === 'both' || part === 'melody' || assigned.has(part)),
      fullPart: 'All notes',
      handInfo: 'Unassigned notes are included in All notes. Only assigned notes count toward left or right hand practice.',
    };
  }
  // Keep Melody for chords and the stated side for saved runs, but never offer an empty opposite part.
  const parts = mode === 'right_hand' ? allHands.filter(part => part !== 'left')
    : mode === 'left_hand' ? allHands.filter(part => part !== 'right') : allHands;
  return { parts, fullPart: mode ? handModeLabels[mode] : 'All notes' };
}

export function handsNote(songId: string): string | undefined {
  const arrangement = findArrangement(songId)?.arrangement;
  if (!arrangement) return undefined;
  if (arrangement.handsStatus === 'unknown') return 'This edition does not mark which hand plays each part. Practise both hands together.';
  if (arrangement.handMode !== 'both_hands') return `${handModeLabels[arrangement.handMode]} arrangement.`;
  if (arrangement.handsStatus === 'inferred') return 'Hands follow the upper and lower staff of the edition.';
  return undefined;
}

// The honest name of an arrangement's only part: its sole hand, or the full score when hands are unmarked.
export function partName(songId: string): string | undefined {
  const arrangement = findArrangement(songId)?.arrangement;
  if (!arrangement) return undefined;
  if (arrangement.handsStatus === 'unknown') return 'Full score';
  return arrangement.handMode !== 'both_hands' ? handModeLabels[arrangement.handMode] : undefined;
}

// A 61-key instrument spans C2–C7. Wider pieces keep every written pitch; nothing is moved to another octave.
export function rangeLabel(range: { min: number; max: number }) {
  const span = `${noteName(range.min)}–${noteName(range.max)}`;
  return range.min < 36 || range.max > 96 ? `${span}, wider than 61 keys` : span;
}

export function barLabel({ measureCount, pickupBeats }: Pick<CatalogueArrangement, 'measureCount' | 'pickupBeats'>) {
  return `${measureCount} ${measureCount === 1 ? 'bar' : 'bars'}${pickupBeats ? ' + pickup' : ''}`;
}

const explanations: Record<string, string> = {
  // The complete file as its source supplied it. That source may itself be an easy arrangement or an excerpt.
  'full-score': 'The complete file exactly as its source published it. KeyFlow did not simplify it; the source may itself be an arrangement or excerpt, as credited.',
  'midi-melody': 'One melody from the source MIDI, marked for right-hand practice. See credits for the exact changes.',
  simplified: 'A KeyFlow simplification of a public-domain score for learning. It is not the composer’s original arrangement.',
  transcription: 'A transcription prepared from a public-domain source. See the credits for where it came from.',
};

function skills(arrangement: CatalogueArrangement) {
  const result = arrangement.handMode === 'right_hand' ? ['right'] : arrangement.handMode === 'left_hand' ? ['left'] : ['right', 'left'];
  if ((arrangement.metrics.maxSimultaneousPerHand ?? 1) > 1) result.push('chords');
  return result;
}

function end(song: Song) {
  let last = 0;
  for (const track of song.tracks) {
    for (const span of [...track.notes, ...(track.rests ?? [])]) last = Math.max(last, span.startBeat + span.durationBeats);
  }
  return last;
}

// MIDI has no barlines. Rebuild written bars so a pickup is bar "0" and loops, labels and the score
// view match the printed edition. Meter changes inside a performance are left to the parser.
export function alignPickup(song: Song, pickupBeats: number): Song {
  if (song.sourceType !== 'midi' || !(pickupBeats > 0)) return song;
  if ((song.timeSignatureChanges ?? []).some(change => change.startBeat > 0)) return song;
  const nominal = 4 * song.timeSignature.numerator / song.timeSignature.denominator;
  const finish = end(song);
  if (pickupBeats >= nominal || finish <= pickupBeats) return song;
  const measures: NonNullable<Song['measures']> = [{ measure: 1, startBeat: 0, durationBeats: pickupBeats, label: '0' }];
  for (let start = pickupBeats; finish - start > 1e-9; start += nominal) {
    measures.push({
      measure: measures.length + 1, startBeat: start, durationBeats: Math.min(nominal, finish - start),
      label: String(measures.length),
    });
  }
  const measureAt = (beat: number) => {
    let low = 0;
    let high = measures.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (measures[mid].startBeat <= beat + 1e-9) low = mid;
      else high = mid - 1;
    }
    return low + 1;
  };
  const tracks = song.tracks.map((track): SongTrack => ({
    ...track,
    notes: track.notes.map(note => ({ ...note, measure: measureAt(note.startBeat) })),
    ...(track.rests ? { rests: track.rests.map(rest => ({ ...rest, measure: measureAt(rest.startBeat) })) } : {}),
  }));
  return { ...song, tracks, measures, totalMeasures: measures.length, pickupBeats };
}

export function arrangementSong(entry: CatalogueSong, arrangement: CatalogueArrangement, bytes: Uint8Array): Song {
  if (arrangement.songId !== entry.id) throw new Error('This arrangement belongs to a different song.');
  const parsed = parseMusicFile({ id: arrangement.id, name: fileName(arrangement), bytes });
  if (parsed.sourceType !== arrangement.sourceFormat) throw new Error('The score format does not match its catalogue record.');
  const known = arrangement.handsStatus !== 'unknown';
  const tracks = parsed.tracks.map(track => {
    const hand = known ? arrangement.trackHands[track.id] : undefined;
    // Unknown assignments keep only what the file itself states.
    return hand ? { ...track, hand } : track;
  });
  const { name } = licence(arrangement);
  const song = alignPickup({
    ...parsed,
    tracks,
    title: `${entry.title} — ${arrangement.title}`,
    composer: entry.composer ?? entry.artist,
    metadata: {
      ...parsed.metadata,
      difficulty: arrangement.legacyDifficulty,
      attribution: arrangement.attribution.slice(0, 512) || undefined,
      license: name.slice(0, 512),
      objective: levelAndHands(arrangement),
      explanation: explanations[arrangement.kind],
      skills: skills(arrangement),
    },
  }, arrangement.pickupBeats);
  // Estimate against the edition's actual barlines and hands, not the bare MIDI.
  if (song.sourceType === 'midi') return songSchema.parse(withMidiNotation(song));
  return performanceFromScore(song).song;
}

let bundle: Record<string, string> | undefined;

function scores(): Record<string, string> {
  // Loaded on first use so opening the library does not decode the starter collection.
  bundle ??= require('../../content/scores.json') as Record<string, string>;
  return bundle;
}

export function isBundled(arrangementId: string) {
  return Object.hasOwn(scores(), arrangementId);
}

export function bundledScore(arrangementId: string): Uint8Array | undefined {
  const encoded = scores()[arrangementId];
  return encoded === undefined ? undefined : decodeBase64(encoded);
}

export function loadBundledArrangement(arrangementId: string): Song {
  const found = findArrangement(arrangementId);
  const bytes = bundledScore(arrangementId);
  if (!found || !bytes) throw new Error('This arrangement is not in the starter collection.');
  if (!matchesRecord(found.arrangement, bytes)) {
    throw new Error('The bundled copy of this arrangement does not match its licensing record, so KeyFlow will not play it.');
  }
  return arrangementSong(found.song, found.arrangement, bytes);
}
