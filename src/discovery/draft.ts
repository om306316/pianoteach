import { DuplicateMidiError, type LibraryPiece, type Provenance, type Song } from '../contracts';
import { rightsDraft, type RightsDraft } from '../import/provenance';
import type { ReadyMidi } from './downloads';
import { isReviewedCanon, reviewedCanon } from './providers/mutopia';
import type { MidiSearchResult } from './types';

const short = (value: string | undefined, max = 512) => value?.trim().slice(0, max) || undefined;

// Saved pieces that already hold these exact original bytes (imports and private MIDI cards).
export function ownedPiece(library: readonly LibraryPiece[], sha256: string) {
  return library.find(piece => 'sha256' in piece ? piece.sha256 === sha256
    : piece.id.startsWith('import:') && piece.metadata.midi?.sha256 === sha256);
}

// The checked download as the same draft the file picker produces. Review, preview, track choice and saving
// all happen in ScoreReview; nothing here writes to the Library.
export function importDraft(result: MidiSearchResult, file: ReadyMidi, library: readonly LibraryPiece[]): {
  song: Song; originalMidi: Uint8Array; rights: RightsDraft;
} {
  if (ownedPiece(library, file.sha256)) throw new DuplicateMidiError();
  const song = JSON.parse(JSON.stringify(file.song)) as Song;
  const base = rightsDraft(song);
  const reviewed = isReviewedCanon(result, file.sha256);
  // Rights read from the file's own page at download time win over the search listing.
  const licence = short(file.rights?.licence) ?? short(result.licence);
  const restrictions = file.rights?.restrictions ?? result.usageRestrictions;
  const attribution = short(file.rights?.attribution) ?? short(result.attribution);
  const access = result.accessMethod === 'documented_api' || result.accessMethod === 'public_direct_url'
    || result.accessMethod === 'permitted_web_integration' ? result.accessMethod : undefined;
  const discovery: NonNullable<Provenance['discovery']> = {
    sourceUrl: (result.sourcePageUrl ?? file.finalUrl).slice(0, 2048), publisher: result.providerName.slice(0, 512),
    title: result.title.slice(0, 512), license: licence ?? 'No licence stated',
    verification: reviewed ? 'reviewed_hash' : 'source_statement',
    provider: result.providerId, fileName: short(file.fileName), downloadUrl: file.finalUrl.slice(0, 2048),
    retrievedAt: Math.max(0, Math.round(file.retrievedAt)), sha256: file.sha256, access,
    restrictions: restrictions?.map(line => line.slice(0, 512)).filter(Boolean).slice(0, 8),
  };
  return {
    song,
    // A private copy for the repository's duplicate check and original-byte storage.
    originalMidi: new Uint8Array(file.bytes),
    rights: {
      ...base,
      composer: short(result.composer) ?? base.composer,
      sourceUrl: discovery.sourceUrl,
      repository: result.providerName,
      license: licence ?? base.license,
      attribution: (reviewed ? reviewedCanon.credit : attribution) ?? base.attribution,
      discovery,
      ...(reviewed && { rights: 'purchased_or_licensed', commercialUse: 'yes', redistribution: 'yes', modification: 'yes' } as const),
    },
  };
}
