import { zipSync } from 'fflate';

// Raw MTrk bytes in file order. Deliberately no writer-side event repair.
export function smf(...tracks: ArrayLike<number>[]) {
  const bytes = new Uint8Array(14 + tracks.reduce((n, track) => n + 8 + track.length, 0));
  bytes.set([77, 84, 104, 100, 0, 0, 0, 6, 0, tracks.length === 1 ? 0 : 1, 0, tracks.length, 0, 96]);
  const header = new DataView(bytes.buffer);
  let offset = 14;
  for (const track of tracks) {
    bytes.set([77, 84, 114, 107], offset);
    header.setUint32(offset + 4, track.length);
    bytes.set(track, offset + 8);
    offset += 8 + track.length;
  }
  return bytes;
}

// RH C/E/G and a shorter LH unison G, pedalled until beat 3. The A
// crosses the change from 120 to 60 BPM and the first measure boundary.
export const layeredMidi = smf([
  0, 0xff, 3, 2, 82, 72,
  0, 0x90, 60, 90, 0, 64, 89, 0, 67, 88,
  12, 60, 0, 84, 64, 0, 96, 67, 0,
  0, 69, 86, 0x82, 32, 69, 0, 0, 71, 85, 96, 71, 0, 0, 0xff, 0x2f, 0,
], [
  0, 0xff, 3, 2, 76, 72,
  0, 0xb1, 64, 127, 0, 0x91, 67, 73, 96, 67, 0, 0x81, 64, 0xb1, 64, 0, 0, 0xff, 0x2f, 0,
], [
  0, 0xff, 0x51, 3, 7, 0xa1, 0x20, 0x82, 32, 0xff, 0x51, 3, 0x0f, 0x42, 0x40, 0, 0xff, 0x2f, 0,
]);

// A conductor spanning both limits of the three-byte SMF tempo field.
// Even the notes crossing the one-microsecond beat have playable lengths.
export const extremeTempoMidi = smf([
  0, 0xff, 0x51, 3, 0, 0, 1,
  96, 0xff, 0x51, 3, 7, 0xa1, 0x20,
  96, 0xff, 0x51, 3, 0, 0x41, 0x1b,
  96, 0xff, 0x51, 3, 0xff, 0xff, 0xff,
  96, 0xff, 0x51, 3, 0, 0x82, 0x35,
  96, 0xff, 0x2f, 0,
], [
  0, 0x90, 60, 75, 96, 64, 80, 0x81, 16, 64, 0, 48, 60, 0,
  0, 67, 85, 96, 72, 90, 48, 67, 0, 48, 72, 0, 0, 0xff, 0x2f, 0,
]);

// Instant taps before and after CC64 at the same tick, a held re-strike
// of that same pitch, and an unpedalled pair exactly at end-of-track.
export const sameTickMidi = smf([
  0, 0x90, 60, 110, 0, 60, 0,
  48, 0xb0, 64, 127, 0, 0x90, 64, 71, 0, 0x80, 64, 45,
  48, 0xb0, 64, 0, 0, 0x90, 64, 72, 0, 64, 0,
  0, 0xb0, 64, 127, 0, 0x90, 64, 73, 0, 64, 0, 0, 64, 90, 48, 64, 0,
  48, 0xb0, 64, 0, 0, 0x90, 67, 80, 0, 67, 0, 0, 0xff, 0x2f, 0,
]);

// Format 0, 96 ticks per quarter. Channel 2 uses running status and velocity-zero releases.
const track = [
  0, 0xff, 0x51, 3, 0x0f, 0x42, 0x40,
  0, 0xff, 0x58, 4, 4, 2, 24, 8,
  0, 0x92, 60, 75, 96, 60, 0,
  0, 62, 85, 96, 62, 0,
  0, 64, 95, 96, 64, 0,
  0, 67, 105, 96, 67, 0,
  0, 60, 80, 0, 64, 80, 0, 67, 80,
  96, 0x82, 60, 64, 0, 64, 64, 0, 67, 64,
  0, 0x92, 69, 100, 0x81, 0x40, 0x82, 69, 64,
  96, 0xff, 0x2f, 0,
];
export const midi = Uint8Array.of(
  0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96,
  0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, track.length, ...track,
);

const utf8 = new TextEncoder();
function partwise(...measures: string[]) {
  const setup = `<attributes><divisions>2</divisions>
    <time><beats>4</beats><beat-type>4</beat-type></time></attributes>
    <direction><direction-type><words>Steady</words></direction-type><sound tempo="60"/></direction>`;
  return utf8.encode(`<?xml version="1.0" encoding="UTF-8"?>
    <score-partwise version="4.0">
      <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
      <part id="P1">${measures.map((notes, i) =>
        `<measure number="${i + 1}">${i === 0 ? setup : ''}${notes}</measure>`).join('')}
      </part>
    </score-partwise>`);
}

export const xml = partwise(`
  <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration></note>
  <note><pitch><step>D</step><octave>4</octave></pitch><duration>2</duration></note>
  <note><pitch><step>E</step><octave>4</octave></pitch><duration>2</duration></note>
  <note><pitch><step>G</step><octave>4</octave></pitch><duration>2</duration></note>`, `
  <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration></note>
  <note><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>2</duration></note>
  <note><chord/><pitch><step>G</step><octave>4</octave></pitch><duration>2</duration></note>
  <note><pitch><step>A</step><octave>4</octave></pitch><duration>2</duration><tie type="start"/></note>
  <note><pitch><step>A</step><octave>4</octave></pitch><duration>2</duration><tie type="stop"/></note>
  <note><rest/><duration>2</duration></note>`);
export const mxl = zipSync({
  'META-INF/container.xml': utf8.encode(`<container><rootfiles>
    <rootfile full-path="music/study.xml" media-type="application/vnd.recordare.musicxml+xml"/>
  </rootfiles></container>`),
  'music/study.xml': xml,
});

export const pdf = { id: 'selected-page', name: 'original.pdf' };
export const page = { page: 5, bytes: partwise(`
  <note><pitch><step>F</step><alter>1</alter><octave>4</octave></pitch><duration>2</duration></note>
  <note><rest/><duration>2</duration></note>
  <note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration></note>`) };

// The first page of clean.pdf with one deliberate export error: F#4 instead of G4.
function bar(...notes: [step: string, octave: number, beats?: number, alter?: number][]) {
  return notes.map(([step, octave, beats = 1, alter = 0]) =>
    `<note><pitch><step>${step}</step><alter>${alter}</alter><octave>${octave}</octave></pitch>` +
    `<duration>${beats * 2}</duration></note>`).join('');
}
export const printDraft = partwise(
  bar(['F', 4, 1, 1], ['A', 4], ['C', 5], ['B', 4]),
  bar(['D', 5, 2], ['C', 5], ['A', 4]),
  bar(['F', 4], ['G', 4], ['B', 4], ['D', 5]),
  bar(['C', 5, 2], ['G', 4, 2]),
);

export const overfullPage = partwise(`
  <note><pitch><step>C</step><octave>4</octave></pitch><duration>10</duration></note>`, `
  <note><pitch><step>G</step><octave>4</octave></pitch><duration>8</duration></note>`);
