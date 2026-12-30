import { songSchema, type ImportFile, type Song } from '../contracts/music';
import { check, MAX_BYTES, type Source } from './common';
import { readMidi } from './midi';
import { readMusicXml } from './musicxml';
import { readWave } from './wave';
import { readScore } from './xml';

export { projectMidi } from './midi';
export { analyzeMidi, type MidiAnalysis, type MidiMetrics, type MidiTrackAnalysis } from './midiAnalysis';

function validate(song: Song): Song {
  check(song.tracks.some(t => t.notes.length), 'No playable notes found. Check the score or try a different file.');
  const result = songSchema.safeParse(song);
  check(result.success, 'The music exceeds supported score limits or contains invalid events. Export a shorter, corrected score.');
  return result.data;
}

function checkBytes(bytes: Uint8Array): void {
  check(bytes instanceof Uint8Array && bytes.byteLength, 'The music file is empty.');
  check(bytes.byteLength <= MAX_BYTES, 'Choose a music file up to 8 MiB.');
}

export function parseMusicFile(file: ImportFile): Song {
  checkBytes(file.bytes);
  const ext = file.name.match(/\.([^.]+)$/)?.[1].toLowerCase();
  switch (ext) {
    case 'mid':
    case 'midi':
      return validate(readMidi(file));
    case 'musicxml':
    case 'xml':
    case 'mxl':
      return validate(readMusicXml(file, [{ root: readScore(file.bytes, ext === 'mxl') }]));
    case 'wav':
      return validate(readWave(file));
    case 'pdf':
      throw new Error('Select PDF pages for recognition or import a MusicXML export.');
    default:
      throw new Error('Choose a MIDI, MusicXML, MXL or single-melody PCM WAV file.');
  }
}

export function parseOmrPages(
  source: Source,
  pages: readonly { page: number; bytes: Uint8Array }[],
): Song {
  check(pages.length >= 1 && pages.length <= 8, 'Select one to eight pages for recognition.');
  let total = 0;
  for (const [i, { page, bytes }] of pages.entries()) {
    check(Number.isSafeInteger(page) && page > (pages[i - 1]?.page ?? 0),
      'Select distinct PDF pages in ascending order.');
    checkBytes(bytes);
    total += bytes.byteLength;
    check(total <= MAX_BYTES, 'Recognition results exceed 8 MiB. Select fewer pages.');
  }
  const budget = { remaining: MAX_BYTES };
  const scores = pages.map(({ page, bytes }) => {
    try {
      return { page, root: readScore(bytes, bytes[0] === 0x50 && bytes[1] === 0x4b, budget) };
    } catch {
      throw new Error(`Page ${page} did not return readable MusicXML. Retry or export it from Audiveris.`);
    }
  });
  return validate(readMusicXml(source, scores));
}
