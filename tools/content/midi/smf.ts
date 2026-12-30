// Structural Standard MIDI File check for downloaded or imported bytes. It decides whether
// the bytes are an SMF at all; whether KeyFlow can play them is decided afterwards by the
// production parser (src/music parseMusicFile), which is the only conversion to a Song.

export type MidiFileErrorCode = 'empty' | 'html' | 'not-midi' | 'invalid-smf';

export class MidiFileError extends Error {
  constructor(readonly code: MidiFileErrorCode, message: string) {
    super(message);
    this.name = 'MidiFileError';
  }
}

export interface SmfInfo {
  format: number;
  tracks: number;
  ticksPerQuarterNote: number | null;
  smpte: boolean;
  alienChunks: number;
}

const ascii = (bytes: Uint8Array) => String.fromCharCode(...bytes);

// Error pages and login walls are often served with a .mid name and a 200 status.
export function looksLikeMarkup(bytes: Uint8Array): boolean {
  let i = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  while (i < bytes.length && i < 4096 && (bytes[i] === 0x20 || bytes[i] === 0x09 || bytes[i] === 0x0a || bytes[i] === 0x0d)) i++;
  return bytes[i] === 0x3c;
}

export function inspectSmf(bytes: Uint8Array): SmfInfo {
  if (!bytes.length) throw new MidiFileError('empty', 'The file is empty.');
  if (looksLikeMarkup(bytes)) throw new MidiFileError('html', 'The file is an HTML or XML document, not MIDI.');
  const head = ascii(bytes.subarray(0, 4));
  if (head === 'RIFF' && ascii(bytes.subarray(8, 12)) === 'RMID') {
    throw new MidiFileError('not-midi', 'The file is a RIFF RMID wrapper; extract the Standard MIDI File first.');
  }
  if (head !== 'MThd') throw new MidiFileError('not-midi', 'The file does not start with a MIDI header (MThd).');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 14) throw new MidiFileError('invalid-smf', 'Truncated MIDI header.');
  const headerLength = view.getUint32(4);
  if (headerLength !== 6) throw new MidiFileError('invalid-smf', `Unsupported MIDI header length ${headerLength}.`);
  const format = view.getUint16(8);
  const tracks = view.getUint16(10);
  const division = view.getUint16(12);
  if (format > 2) throw new MidiFileError('invalid-smf', `Unknown MIDI format ${format}.`);
  if (!tracks || (format === 0 && tracks !== 1)) throw new MidiFileError('invalid-smf', 'Invalid MIDI track count.');
  const smpte = (division & 0x8000) !== 0;
  if (!smpte && !division) throw new MidiFileError('invalid-smf', 'Invalid MIDI division.');

  let offset = 14;
  let found = 0;
  let alienChunks = 0;
  while (found < tracks) {
    if (offset + 8 > bytes.length) {
      throw new MidiFileError('invalid-smf', `Truncated MIDI file: found ${found} of ${tracks} tracks.`);
    }
    const tag = ascii(bytes.subarray(offset, offset + 4));
    const length = view.getUint32(offset + 4);
    const end = offset + 8 + length;
    if (end > bytes.length) throw new MidiFileError('invalid-smf', `Truncated MIDI ${tag} chunk.`);
    if (tag === 'MTrk') {
      if (length < 3 || bytes[end - 3] !== 0xff || bytes[end - 2] !== 0x2f || bytes[end - 1] !== 0x00) {
        throw new MidiFileError('invalid-smf', `MIDI track ${found + 1} does not end with an end-of-track event.`);
      }
      found++;
    } else if (/^[\x20-\x7e]{4}$/.test(tag)) {
      alienChunks++;
    } else {
      throw new MidiFileError('invalid-smf', 'Corrupted MIDI chunk header.');
    }
    offset = end;
  }
  if (offset !== bytes.length) {
    throw new MidiFileError('invalid-smf', `Unexpected ${bytes.length - offset} trailing bytes after the last MIDI track.`);
  }
  return { format, tracks, ticksPerQuarterNote: smpte ? null : division, smpte, alienChunks };
}
