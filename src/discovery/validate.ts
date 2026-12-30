import { MAX_BYTES } from '../music/common';

export type MidiProblem = 'empty' | 'too_large' | 'web_page' | 'wrong_type' | 'not_midi';

const blockedTypes = /^(?:text\/|application\/(?:xhtml\+xml|json|xml|pdf|zip|gzip|x-gzip|javascript)|image\/|video\/)/i;
const ascii = (bytes: Uint8Array, at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));

// Cheap checks before the real parser: a 200 response, a .mid name or an audio/midi header proves nothing.
// Structure, tracks and events are left to parseMusicFile so there is one MIDI parser.
export function sniffMidi(bytes: Uint8Array, contentType?: string): { problem: MidiProblem; message: string } | undefined {
  if (!bytes.length) return { problem: 'empty', message: 'The download was empty.' };
  if (bytes.length > MAX_BYTES) return { problem: 'too_large', message: 'This MIDI is larger than 8 MiB.' };
  let start = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  while (start < Math.min(bytes.length, 64) && [0x09, 0x0a, 0x0d, 0x20].includes(bytes[start])) start++;
  if (bytes[start] === 0x3c) return { problem: 'web_page', message: 'The site returned a web page instead of a MIDI file.' };
  if (bytes[start] === 0x7b || bytes[start] === 0x5b) return { problem: 'web_page', message: 'The site returned an error message instead of a MIDI file.' };
  const type = contentType?.split(';')[0].trim() ?? '';
  if (blockedTypes.test(type)) return { problem: 'wrong_type', message: `The site sent ${type}, not a MIDI file.` };
  if (bytes.length >= 12 && ascii(bytes, 0) === 'RIFF' && ascii(bytes, 8) === 'RMID') {
    return { problem: 'not_midi', message: 'This is a RIFF MIDI (.rmi) wrapper. Only standard MIDI files can be imported.' };
  }
  if (bytes.length < 14 || ascii(bytes, 0) !== 'MThd') return { problem: 'not_midi', message: 'This file is not a standard MIDI file.' };
  return undefined;
}
