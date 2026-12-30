import { unzlibSync } from 'fflate';
import { privateMidiSchema, type Hand, type LibraryPiece, type MidiCategory, type PrivateMidi, type Song } from '../contracts/music';
import { statedHandMode, tempoMap } from '../engine/timeline';
import { parseMusicFile } from '../music';
import { decodeBase64 } from '../repertoire/bytes';
import { describeSong } from '../screens/model';

export const midiCategories: Record<MidiCategory, string> = {
  anime: 'Anime', bollywood: 'Bollywood', classical: 'Classical', pop: 'Modern Pop',
  cinematic: 'Film & TV', games: 'Video Games', contemporary: 'Contemporary Piano', instrumental: 'Piano Instrumentals',
  practice: 'Scales & Exercises', ragtime: 'Ragtime', rock: 'Rock & Classic Pop',
  christmas: 'Christmas', hymns: 'Hymns & Gospel', folk: 'Folk & Celtic', children: "Children's Songs", latin: 'Latin Dance',
};

export function primaryLabel({ metadata }: LibraryPiece) {
  if (!metadata.primaryCategory) return;
  const title = midiCategories[metadata.primaryCategory];
  return metadata.categorySuggested ? `${title} (suggested)` : title;
}

// Older packs wrote [] for an unfiled item. The filing editor removes the key on explicit clear.
export function withPackCategory(saved: PrivateMidi, source: PrivateMidi | undefined): PrivateMidi {
  if (saved.metadata.primaryCategory || !source?.metadata.primaryCategory || saved.sha256 !== source.sha256) return saved;
  const { primaryCategory, categorySuggested, libraryShelves } = source.metadata;
  return { ...saved, metadata: {
    ...saved.metadata, primaryCategory, categorySuggested,
    ...(saved.metadata.libraryShelves?.length === 0 && libraryShelves?.length ? { libraryShelves } : {}),
  } };
}

// Metro substitutes these empty inputs only in an explicitly selected private build.
export function privateIndex(): readonly PrivateMidi[] {
  return require('./private-index.json');
}

export function privateOriginal(hash: string) {
  const data: Record<string, string> = require('./private-originals.json');
  if (!Object.hasOwn(data, hash)) throw new Error('Original MIDI missing from the private pack.');
  return unzlibSync(decodeBase64(data[hash]));
}

export function libraryHands(song: LibraryPiece) {
  return 'sha256' in song ? song.metadata.provenance?.handMode : statedHandMode(song);
}

export function pianoPart(bytes: Uint8Array, sha256: string, name: string) {
  const song = parseMusicFile({ id: `import:private:${sha256}`, name, bytes });
  if (song.metadata.midi?.sha256 !== sha256) throw new Error('Private MIDI does not match its original file.');
  // Preserve all raw channels and controllers, but never turn GM drums into piano targets.
  for (const track of song.tracks) track.notes = track.notes.filter(n => n.channel !== 9);
  if (!song.tracks.some(t => t.notes.length)) throw new Error('No pitched notes after excluding channel 10.');
  return song;
}

export function privateCard(song: Song): PrivateMidi {
  const { midi, ...metadata } = song.metadata;
  if (!midi) throw new Error('Private MIDI source missing.');
  const info = describeSong(song);
  if (metadata.provenance) metadata.provenance = { ...metadata.provenance, handMode: statedHandMode(song) };
  const trackHands: Record<string, Hand> = {};
  for (const t of song.tracks) if (t.hand === 'left' || t.hand === 'right') trackHands[t.id] = t.hand;
  return privateMidiSchema.parse({
    id: song.id, title: song.title, composer: song.composer, sourceType: song.sourceType, tempo: song.tempo,
    sha256: midi.sha256, metadata, trackHands, range: info.range, hands: [...info.hands], unassigned: info.unassigned,
    durationMs: tempoMap(song).millisecondsAt(info.end), defaultTempo: !midi.tempos.some(t => t.tick === 0),
  });
}

export function openPrivateMidi(entry: PrivateMidi, bytes: Uint8Array): Song {
  const parsed = pianoPart(bytes, entry.sha256, entry.metadata.sourceFileName ?? `${entry.title}.mid`);
  return applyPrivateSettings(entry, parsed);
}

export function applyPrivateSettings(entry: PrivateMidi, parsed: Song): Song {
  return {
    ...parsed, title: entry.title, composer: entry.composer,
    tracks: parsed.tracks.map(track => ({ ...track, hand: entry.trackHands?.[track.id] })),
    metadata: { ...entry.metadata, midi: parsed.metadata.midi },
  };
}
