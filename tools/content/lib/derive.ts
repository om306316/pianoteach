import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Song } from '../../../src/contracts/music';
import { parseMusicFile } from '../../../src/music';
import { barLength } from './analyze';
import { keyFifths, writeMusicXml, type WNote, type WScore } from './musicxml';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const GRID = 24;

export interface HandRule {
  tracks: string[];
  // For one piano part written on two staves: only the notes of this staff (1 = upper, 2 = lower).
  staff?: number;
  rule: 'skyline' | 'lowest' | 'bass-per-bar';
  transpose?: number;
  // Source pitch (MIDI) below which notes are ignored, so accompaniment never turns into melody during a rest.
  minPitch?: number;
  // bass-per-bar: window length and how long each bass note is held, in beats.
  everyBeats?: number;
  holdBeats?: number;
}

export interface Recipe {
  id: string;
  songId: string;
  // Id of the Open Score Library arrangement (content/sources/osl-lock.json) to read instead of a Mutopia file.
  from?: string;
  level: number;
  title: string;
  handMode: 'right_hand' | 'left_hand' | 'both_hands';
  measures?: [number, number];
  // Keep only the first N beats of the final bar (for example to stop before the next section's lead-in).
  lastBarBeats?: number;
  tempo: number;
  transpose?: number;
  // Written key of the output, when the MIDI key signature is wrong or missing (for example "E minor").
  key?: string;
  right?: HandRule;
  left?: HandRule;
  note?: string;
}

export interface Derived {
  recipe: Recipe;
  xml: string;
  right: WNote[];
  left: WNote[];
  score: WScore;
  sourceSha256: string;
  quantizationErrors: number;
}

export const sha256 = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');

export function readJson<T>(relative: string): T {
  return JSON.parse(readFileSync(join(root, relative), 'utf8')) as T;
}

export function writeJson(relative: string, value: unknown): void {
  const path = join(root, relative);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 1)}\n`);
}

export interface LockPiece {
  mutopiaId: number;
  songId: string;
  role: 'playable' | 'derivation-source';
  infoUrl: string;
  midUrl: string;
  lyUrl: string;
  retrievedAt: string;
  file: string;
  bytes: number;
  sha256: string;
  ly: { bytes: number; sha256: string; partialBeats?: number; unfoldRepeats: boolean; repeats: number };
  listing: { title: string; opus: string; edition: string; licenseKey: string };
  header: Record<string, string>;
}

export function loadLock(): Record<string, LockPiece> {
  return readJson<{ pieces: Record<string, LockPiece> }>('content/sources/mutopia-lock.json').pieces;
}

export function parseFile(relative: string): Song {
  const bytes = new Uint8Array(readFileSync(join(root, relative)));
  return parseMusicFile({ id: relative, name: relative.split('/').pop()!, bytes });
}

const q = (beats: number) => Math.round(beats * GRID) / GRID;

interface Raw {
  start: number;
  end: number;
  pitch: number;
}

function collect(song: Song, tracks: string[], from: number, to: number, shift: number, transpose: number, staff?: number): Raw[] {
  const out: Raw[] = [];
  for (const t of song.tracks.filter(t => tracks.includes(t.id))) {
    for (const n of t.notes) {
      if (staff !== undefined && n.staff !== staff) continue;
      const end = n.startBeat + n.durationBeats;
      if (n.startBeat >= to - 1e-6 || end <= from + 1e-6) continue;
      if (n.startBeat < from - 1e-6) continue;
      out.push({ start: n.startBeat - shift, end: Math.min(end, to) - shift, pitch: n.midiNote + transpose });
    }
  }
  return out.sort((a, b) => a.start - b.start || b.pitch - a.pitch);
}

// One melodic line: a held note above (or below, for the bass) keeps sounding as the melody,
// so a moving inner voice never turns into a second "melody" note.
function line(notes: Raw[], top: boolean): Raw[] {
  const out: Raw[] = [];
  const byStart = new Map<number, Raw[]>();
  for (const n of notes) {
    const key = Math.round(n.start * 1000);
    (byStart.get(key) ?? byStart.set(key, []).get(key)!).push(n);
  }
  const pick = (a: Raw, b: Raw) => (top ? (a.pitch >= b.pitch ? a : b) : (a.pitch <= b.pitch ? a : b));
  for (const key of [...byStart.keys()].sort((a, b) => a - b)) {
    const group = byStart.get(key)!;
    const candidate = group.reduce(pick);
    const held = notes.filter(n => n.start < candidate.start - 1e-6 && n.end > candidate.start + 1e-6);
    const heldBest = held.length ? held.reduce(pick) : undefined;
    if (heldBest && pick(heldBest, candidate) === heldBest && heldBest.pitch !== candidate.pitch) continue;
    out.push({ ...candidate });
  }
  for (let i = 0; i + 1 < out.length; i++) out[i].end = Math.min(out[i].end, out[i + 1].start);
  return out.filter(n => n.end - n.start > 1e-6);
}

function bassPerBar(notes: Raw[], rule: HandRule, length: number, gridStart: number, bar: number): Raw[] {
  const every = rule.everyBeats ?? bar;
  const hold = rule.holdBeats ?? every;
  const out: Raw[] = [];
  for (let at = gridStart; at < length - 1e-6; at += every) {
    const sounding = notes.filter(n => n.start <= at + 1e-6 && n.end > at + 1e-6);
    const starting = notes.filter(n => n.start > at + 1e-6 && n.start < at + 1 - 1e-6);
    const pool = sounding.length ? sounding : starting;
    if (!pool.length) continue;
    const low = pool.reduce((a, b) => (a.pitch <= b.pitch ? a : b));
    out.push({ start: at, end: Math.min(at + hold, length), pitch: low.pitch });
  }
  return out;
}

function applyRule(song: Song, rule: HandRule, from: number, to: number, shift: number, transpose: number,
  gridStart: number, bar: number): Raw[] {
  const shiftBy = transpose + (rule.transpose ?? 0);
  if (rule.rule === 'bass-per-bar') {
    const sounding = song.tracks.filter(t => rule.tracks.includes(t.id)).flatMap(t => t.notes)
      .filter(n => rule.staff === undefined || n.staff === rule.staff)
      .map(n => ({ start: n.startBeat - shift, end: Math.min(n.startBeat + n.durationBeats, to) - shift, pitch: n.midiNote + shiftBy }))
      .filter(n => n.end > 0 && n.start < to - shift);
    return bassPerBar(sounding, rule, to - shift, gridStart, bar);
  }
  return line(collect(song, rule.tracks, from, to, shift, shiftBy, rule.staff)
    .filter(n => rule.minPitch === undefined || n.pitch - shiftBy >= rule.minPitch), rule.rule === 'skyline');
}

// What derive() needs to know about the file a recipe reads.
export interface DeriveSource {
  pickupBeats: number;
  // Sentence for the MusicXML <rights> element.
  rights: string;
  // "<file> (sha256 …)" for the MusicXML encoding note.
  from: string;
}

export const mutopiaSource = (lock: LockPiece): DeriveSource => ({
  pickupBeats: lock.ly.partialBeats ?? 0,
  rights: `KeyFlow simplified arrangement of a public-domain work. Derived from Mutopia Project piece ${lock.mutopiaId} (${lock.header.license ?? lock.header.mutopiacopyright}), see content/licensing-manifest.json.`,
  from: `${lock.file} (sha256 ${lock.sha256.slice(0, 16)})`,
});

export interface OslPiece {
  arrangementId: string;
  songId: string;
  slug: string;
  pageUrl: string;
  fileUrl: string;
  revision: string;
  retrievedAt: string;
  file: string;
  bytes: number;
  sha256: string;
  pageTitle: string;
  composerCredit: string;
  arranger: string;
  headerRights: string;
  pageLicense: string;
  pageSource: string;
  licenseUrl: string;
}

export function loadOslLock(): Record<string, OslPiece> {
  return readJson<{ pieces: Record<string, OslPiece> }>('content/sources/osl-lock.json').pieces;
}

export const oslSource = (piece: OslPiece, pickupBeats: number): DeriveSource => ({
  pickupBeats,
  rights: `KeyFlow simplified arrangement. Derived from the Open Score Library easy-piano arrangement ${piece.slug} (CC0 1.0), whose melody is in the public domain; see content/licensing-manifest.json.`,
  from: `${piece.file} (sha256 ${piece.sha256.slice(0, 16)})`,
});

export function derive(recipe: Recipe, song: Song, src: DeriveSource, sourceBytes: Uint8Array,
  songTitle: string, composer: string): Derived {
  const bar = barLength(song);
  const pickup = src.pickupBeats;
  const [a, b] = recipe.measures ?? [1, Math.ceil((Math.max(...song.tracks.flatMap(t => t.notes.map(n => n.startBeat + n.durationBeats))) - pickup) / bar - 1e-4)];
  const withPickup = a === 1 && pickup > 0;
  const from = withPickup ? 0 : pickup + (a - 1) * bar;
  const to = pickup + (b - 1) * bar + (recipe.lastBarBeats ?? bar);
  const shift = from;
  const transpose = recipe.transpose ?? 0;
  let errors = 0;
  const finish = (notes: Raw[]): WNote[] => notes.map(n => {
    const start = q(n.start);
    const end = q(n.end);
    if (Math.abs(start - n.start) > 0.02 || Math.abs(end - n.end) > 0.02) errors++;
    return { start, duration: end - start, pitch: n.pitch };
  }).filter(n => n.duration > 0);
  const gridStart = withPickup ? pickup : 0;
  const right = recipe.right ? finish(applyRule(song, recipe.right, from, to, shift, transpose, gridStart, bar)) : [];
  const left = recipe.left ? finish(applyRule(song, recipe.left, from, to, shift, transpose, gridStart, bar)) : [];
  const { fifths, mode } = keyFifths(recipe.key ?? song.keySignature);
  const parts: WScore['parts'] = [];
  if (recipe.right) parts.push({ id: 'P1', name: 'Right Hand', clef: 'G', notes: right });
  if (recipe.left) parts.push({ id: `P${parts.length + 1}`, name: 'Left Hand', clef: 'F', notes: left });
  const measures = b - a + 1;
  const score: WScore = {
    title: `${songTitle} (KeyFlow level ${recipe.level}: ${recipe.title})`, composer,
    rights: src.rights,
    encodingNote: `Generated by tools/content/derive.ts from ${src.from}; recipe ${recipe.id}.`,
    keyFifths: fifths, mode, beats: song.timeSignature.numerator, beatType: song.timeSignature.denominator,
    tempo: recipe.tempo, pickupBeats: withPickup ? pickup : 0, measures: withPickup ? measures : measures, parts,
  };
  if (withPickup) score.measures = measures;
  return { recipe, xml: writeMusicXml(score), right, left, score, sourceSha256: sha256(sourceBytes), quantizationErrors: errors };
}

export function writeDerived(d: Derived): string {
  const relative = `content/arrangements/${d.recipe.songId}/${d.recipe.id}.musicxml`;
  const path = join(root, relative);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, d.xml);
  return relative;
}

export function sourcePath(lock: LockPiece): string {
  return lock.file;
}

export function exists(relative: string): boolean {
  return existsSync(join(root, relative));
}
