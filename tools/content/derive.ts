// Builds KeyFlow's own simplified arrangements from content/sources/derivations.json.
// Usage: npx tsx tools/content/derive.ts
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadLock, parseFile, readJson, root, sha256, derive, writeDerived, writeJson, type Recipe } from './lib/derive';

interface Seeds {
  composers: Record<string, { name: string }>;
  songs: { id: string; title: string; composer: string }[];
}

const recipes = readJson<{ recipes: Recipe[] }>('content/sources/derivations.json').recipes;
const seeds = readJson<Seeds>('content/sources/songs.public-domain.json');
const lock = Object.values(loadLock());
const outputs: Record<string, unknown>[] = [];
let failures = 0;

for (const recipe of recipes) {
  const piece = lock.find(p => p.songId === recipe.songId);
  const song = seeds.songs.find(s => s.id === recipe.songId);
  if (!piece || !song) throw new Error(`Recipe ${recipe.id}: unknown song or source ${recipe.songId}`);
  if (!/^(Public Domain)$/i.test(piece.header.license ?? piece.header.mutopiacopyright ?? piece.header.copyright ?? '')) {
    throw new Error(`Recipe ${recipe.id}: source ${piece.mutopiaId} is not public domain, so it cannot be adapted.`);
  }
  const bytes = new Uint8Array(readFileSync(join(root, piece.file)));
  const parsed = parseFile(piece.file);
  const d = derive(recipe, parsed, piece, bytes, song.title, seeds.composers[song.composer].name);
  const file = writeDerived(d);

  // Round trip through the app parser: the file must contain exactly the notes that were derived.
  const back = parseFile(file);
  const tuple = (hand: string) => back.tracks.filter(t => t.hand === hand).flatMap(t => t.notes)
    .map(n => `${Math.round(n.startBeat * 24)}:${Math.round(n.durationBeats * 24)}:${n.midiNote}`).sort();
  const want = (notes: typeof d.right) => notes.map(n => `${Math.round(n.start * 24)}:${Math.round(n.duration * 24)}:${n.pitch}`).sort();
  const sameRight = JSON.stringify(tuple('right')) === JSON.stringify(want(d.right));
  const sameLeft = JSON.stringify(tuple('left')) === JSON.stringify(want(d.left));
  const ok = sameRight && sameLeft && d.quantizationErrors === 0;
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${recipe.id} right=${d.right.length} left=${d.left.length} quantErr=${d.quantizationErrors} roundTrip=${sameRight && sameLeft}`);
  outputs.push({
    id: recipe.id, songId: recipe.songId, file, bytes: Buffer.byteLength(d.xml),
    sha256: sha256(d.xml), sourceMutopiaId: piece.mutopiaId, sourceFile: piece.file, sourceSha256: d.sourceSha256,
    noteCounts: { right: d.right.length, left: d.left.length },
    pickupBeats: d.score.pickupBeats, fullMeasures: d.score.measures, recipe,
  });
}
writeJson('content/sources/derivations-lock.json', { schemaVersion: 1, outputs });
if (failures) process.exitCode = 1;
