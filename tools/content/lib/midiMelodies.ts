import { isDeepStrictEqual } from 'node:util';
import type { Song } from '../../../src/contracts/music';
import { parseFile, readJson } from './derive';

interface Edition {
  kind: 'tagore-swaralipi' | 'keynata-commons';
  songId: string;
  retrievedAt: string;
  original: string;
  bytes: number;
  sha256: string;
  metadataSha256: string;
  track: number;
  attacks: number;
  melodySha256: string;
}

export const publishers = {
  'tagore-swaralipi': {
    repo: 'indranilbanerjee/tagore-swaralipi', revision: 'e50cc361e63a91979f4242effcd14511b4945756',
    terms: 'LICENSE', termsSha256: '0c81b19835316514b1346d32d388d915076af373ee197ec144ae599576498082',
    license: 'CC-BY-4.0', author: 'Indranil (Neel) Banerjee',
    changes: 'KeyFlow marked the right hand, changed the flute placeholder to piano and added a 6/4 study grid for Dadra (3+3 quarter-note matras).',
  },
  'keynata-commons': {
    repo: 'carf-coder/keynata-commons', revision: 'f4b3d0582c7a1ecb725634383ccd41379d2587a2',
    terms: 'release/LICENSE.txt', termsSha256: 'beb27a95b521946744829531b250eb02d494d332a7d3d997632f03153213e472',
    license: 'CC0-1.0', author: 'Keynata Commons (machine-composed)',
    changes: 'KeyFlow retained the conductor and piano guide (track 5) only and marked the guide for the right hand.',
  },
} as const;

export const melodies = readJson<{ editions: Edition[] }>('content/sources/midi-melodies.json').editions.map(pin => {
  const { kind, songId, original, track } = pin;
  const tagore = kind === 'tagore-swaralipi';
  const slug = songId.slice('keynata-'.length).replace('-', '_');
  if (tagore ? songId !== 'tagore-ekla-cholo-re' || original !== 'ekla-chalo-re.mid' || track !== 1
    : kind !== 'keynata-commons' || !/^keynata-karaoke-(12280|12716)$/.test(songId) || original !== `${slug}_guide.mid` || track !== 5) {
    throw new Error(`${songId}: not a reviewed MIDI melody`);
  }
  const p = publishers[kind];
  const base = `https://raw.githubusercontent.com/${p.repo}/${p.revision}/`;
  const directory = `release/tracks/${slug}/`;
  const metadata = tagore ? 'data/songs/ekla-chalo-re.json' : `${directory}metadata.json`;
  const arrangementId = `${songId}--melody`;
  const source = {
    kind, author: p.author, revision: p.revision, retrievedAt: pin.retrievedAt,
    file: `content/sources/raw/${original}`, bytes: pin.bytes, sha256: pin.sha256, track,
    pageUrl: `https://github.com/${p.repo}/blob/${p.revision}/${metadata}`,
    fileUrl: base + (tagore ? 'derived/midi/' : directory) + original,
    metadataUrl: base + metadata, metadataSha256: pin.metadataSha256,
    termsUrl: base + p.terms, termsSha256: p.termsSha256, license: p.license,
  };
  const credit = tagore
    ? 'Rabindranath Tagore, "Ekla Cholo Re". "Ten Songs of Tagore, In Data" (Swaralipi Corpus v0.1), Indranil (Neel) Banerjee, 2026. CC BY 4.0.'
    : `Keynata Commons, ${slug} (machine-composed J-pop, CC0 1.0). Model data credits: PDMX (Long et al.) and Groove MIDI Dataset (Magenta, Google), CC BY 4.0.`;
  return {
    arrangementId, songId, file: `content/arrangements/${songId}/${arrangementId}.mid`,
    source, changes: p.changes, sha256: pin.melodySha256, attacks: pin.attacks,
    attribution: `${credit} ${p.changes} Melody notes and timing unchanged.`,
    scope: tagore ? 'Tagore melody from the Swaralipi Corpus, not the Kahaani arrangement. Six beats per Dadra cycle.'
      : `Machine-composed J-pop study from ${slug}. Piano melody only, without the backing band.`,
  };
});

export type Melody = typeof melodies[number];

// Compare the chosen track, not the channel: Keynata puts two different piano parts on channel 2.
export function matchesMelody(pin: Melody, practice: Song): boolean {
  const original = parseFile(pin.source.file);
  const track = original.tracks.find(t => t.id === `t${pin.source.track}`);
  const a = original.metadata.midi;
  const b = practice.metadata.midi;
  const notes = practice.tracks.flatMap(t => t.notes);
  const tagore = pin.source.kind === 'tagore-swaralipi';
  return !!a && !!b && a.sha256 === pin.source.sha256 && b.sha256 === pin.sha256
    && a.ticksPerQuarterNote === b.ticksPerQuarterNote && a.durationTicks === b.durationTicks && isDeepStrictEqual(a.tempos, b.tempos)
    && (tagore ? !a.timeSignatures.length && practice.totalMeasures === 72 && practice.timeSignature.numerator === 6 && practice.timeSignature.denominator === 4
      : isDeepStrictEqual(a.timeSignatures, b.timeSignatures))
    && notes.length === pin.attacks && track?.notes.length === pin.attacks && track.notes.every((n, i) => {
      const p = notes[i];
      return n.program === (tagore ? 73 : 0) && p.program === 0 && n.midiNote === p.midiNote && n.channel === p.channel
        && n.startTick === p.startTick && n.endTick === p.endTick && n.velocity === p.velocity && n.releaseVelocity === p.releaseVelocity;
    });
}
