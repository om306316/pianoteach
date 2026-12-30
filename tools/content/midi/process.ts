import { createHash } from 'node:crypto';
import { songSchema, type Song } from '../../../src/contracts/music';
import { analyzeMidi, parseMusicFile, type MidiAnalysis } from '../../../src/music';

export interface Processed {
  song: Song;
  json: string;
  sha256: string;
  analysis: MidiAnalysis;
  analysisJson: string;
  analysisSha256: string;
}

export const DIFFICULTY_BASIS = 'automatic-estimate';
const sha = (text: string) => createHash('sha256').update(text).digest('hex');

// The production parser is KeyFlow's only MIDI-to-Song conversion. Rights are deliberately
// left out of the processed Song: they live in the per-file manifest, so a processed file can
// never be mistaken for a cleared one.
export function processMidi(bytes: Uint8Array, sha256: string, hints: {
  fileName: string; title?: string | null; composer?: string | null;
}): Processed {
  const name = /\.midi?$/i.test(hints.fileName) ? hints.fileName : `${sha256}.mid`;
  const parsed = parseMusicFile({ id: `midi-${sha256}`, name, bytes });
  const song = songSchema.parse({
    ...parsed,
    title: hints.title?.trim() || parsed.title,
    ...(hints.composer?.trim() ? { composer: hints.composer.trim() } : {}),
  });
  const json = `${JSON.stringify(song, null, 2)}\n`;
  // The shared analyzer's per-track piano, hand and evidence findings are kept verbatim;
  // its difficulty is an automatic estimate, never a curated KeyFlow level.
  const analysis = analyzeMidi(song);
  const analysisJson = `${JSON.stringify({
    schemaVersion: 1,
    sha256,
    songId: song.id,
    analyzer: 'src/music analyzeMidi',
    difficulty: { estimate: analysis.difficulty, basis: DIFFICULTY_BASIS },
    tracks: analysis.tracks,
    metrics: analysis.metrics,
  }, null, 2)}\n`;
  return { song, json, sha256: sha(json), analysis, analysisJson, analysisSha256: sha(analysisJson) };
}
