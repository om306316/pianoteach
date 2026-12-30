// Builds KeyFlow's own simplified arrangements from content/sources/derivations.json.
// Usage: npx tsx tools/content/derive.ts
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadLock, loadOslLock, mutopiaSource, oslSource, parseFile, readJson, root, sha256, derive, writeDerived, writeJson, type Recipe } from './lib/derive';

interface Seeds {
  composers: Record<string, { name: string }>;
  songs: { id: string; title: string; composer: string }[];
}

const recipes = readJson<{ recipes: Recipe[] }>('content/sources/derivations.json').recipes;
const seeds = readJson<Seeds>('content/sources/songs.public-domain.json');
const lock = Object.values(loadLock());
const osl = loadOslLock();
const outputs: Record<string, unknown>[] = [];
let failures = 0;

for (const recipe of recipes) {
  const song = seeds.songs.find(s => s.id === recipe.songId);
  if (!song) throw new Error(`Recipe ${recipe.id}: unknown song ${recipe.songId}`);
  let file: string;
  let origin: { kind: 'mutopia' | 'osl'; mutopiaId?: number; arrangementId?: string };
  let source: ReturnType<typeof mutopiaSource>;
  const parsed = (() => {
    if (recipe.from) {
      const piece = osl[recipe.from];
      if (!piece || piece.songId !== recipe.songId) throw new Error(`Recipe ${recipe.id}: unknown Open Score Library source ${recipe.from}`);
      if (!/CC0 1\.0/.test(piece.headerRights) || !/^CC0/.test(piece.pageLicense)) throw new Error(`Recipe ${recipe.id}: ${recipe.from} is not CC0`);
      file = piece.file;
      origin = { kind: 'osl', arrangementId: piece.arrangementId };
      const result = parseFile(piece.file);
      source = oslSource(piece, result.pickupBeats ?? 0);
      return result;
    }
    const piece = lock.find(p => p.songId === recipe.songId);
    if (!piece) throw new Error(`Recipe ${recipe.id}: unknown source ${recipe.songId}`);
    if (!/^(Public Domain)$/i.test(piece.header.license ?? piece.header.mutopiacopyright ?? piece.header.copyright ?? '')) {
      throw new Error(`Recipe ${recipe.id}: source ${piece.mutopiaId} is not public domain, so it cannot be adapted.`);
    }
    file = piece.file;
    origin = { kind: 'mutopia', mutopiaId: piece.mutopiaId };
    source = mutopiaSource(piece);
    return parseFile(piece.file);
  })();
  const bytes = new Uint8Array(readFileSync(join(root, file!)));
  const d = derive(recipe, parsed, source!, bytes, song.title, seeds.composers[song.composer].name);
  const out = writeDerived(d);

  // Round trip through the app parser: the file must contain exactly the notes that were derived.
  const back = parseFile(out);
  const tuple = (hand: string) => back.tracks.filter(t => t.hand === hand).flatMap(t => t.notes)
    .map(n => `${Math.round(n.startBeat * 24)}:${Math.round(n.durationBeats * 24)}:${n.midiNote}`).sort();
  const want = (notes: typeof d.right) => notes.map(n => `${Math.round(n.start * 24)}:${Math.round(n.duration * 24)}:${n.pitch}`).sort();
  const sameRight = JSON.stringify(tuple('right')) === JSON.stringify(want(d.right));
  const sameLeft = JSON.stringify(tuple('left')) === JSON.stringify(want(d.left));
  const ok = sameRight && sameLeft && d.quantizationErrors === 0;
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${recipe.id} right=${d.right.length} left=${d.left.length} quantErr=${d.quantizationErrors} roundTrip=${sameRight && sameLeft}`);
  outputs.push({
    id: recipe.id, songId: recipe.songId, file: out, bytes: Buffer.byteLength(d.xml),
    sha256: sha256(d.xml), sourceMutopiaId: origin!.mutopiaId ?? null, sourceKind: origin!.kind, sourceArrangementId: origin!.arrangementId ?? null,
    sourceFile: file!, sourceSha256: d.sourceSha256,
    noteCounts: { right: d.right.length, left: d.left.length },
    pickupBeats: d.score.pickupBeats, fullMeasures: d.score.measures, recipe,
  });
}
writeJson('content/sources/derivations-lock.json', { schemaVersion: 1, outputs });
if (failures) process.exitCode = 1;
