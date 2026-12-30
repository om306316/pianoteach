// Fits the weights of the difficulty model to the curated anchor levels in
// content/sources/difficulty-references.json and writes content/sources/difficulty-model.json.
// Non-negative ridge regression, so every feature can only make a piece harder.
import { analyze, assignHands, features, type DifficultyModel, type Metrics } from './lib/analyze';
import { loadLock, parseFile, readJson, writeJson } from './lib/derive';

const refs = readJson<{ basis: string; levels: Record<string, number> }>('content/sources/difficulty-references.json');
const lock = loadLock();
const neutral: DifficultyModel = { intercept: 1, weights: {} };
const LAMBDA = 0.02;

const rows: { id: string; x: Record<string, number>; y: number }[] = [];
for (const piece of Object.values(lock)) {
  const y = refs.levels[piece.songId];
  if (y === undefined) continue;
  const song = parseFile(piece.file);
  const m: Metrics = analyze(song, assignHands(song), piece.ly.partialBeats ?? 0, neutral);
  rows.push({ id: piece.songId, x: features(m), y });
}
const names = Object.keys(rows[0].x);

function fit(data: typeof rows): DifficultyModel {
  const w = Object.fromEntries(names.map(n => [n, 0]));
  let b = data.reduce((s, r) => s + r.y, 0) / data.length;
  for (let iter = 0; iter < 4000; iter++) {
    for (const n of names) {
      let num = 0;
      let den = LAMBDA * data.length;
      for (const r of data) {
        const pred = b + names.reduce((s, k) => s + w[k] * r.x[k], 0) - w[n] * r.x[n];
        num += r.x[n] * (r.y - pred);
        den += r.x[n] ** 2;
      }
      w[n] = Math.max(0, num / den);
    }
    b = data.reduce((s, r) => s + r.y - names.reduce((t, k) => t + w[k] * r.x[k], 0), 0) / data.length;
  }
  return { intercept: b, weights: w };
}

const predict = (m: DifficultyModel, x: Record<string, number>) =>
  Math.min(6, Math.max(1, m.intercept + names.reduce((s, k) => s + m.weights[k] * x[k], 0)));

const model = fit(rows);
const fitted = rows.map(r => ({ id: r.id, y: r.y, p: predict(model, r.x) }));
const loo = rows.map(r => ({ id: r.id, y: r.y, p: predict(fit(rows.filter(o => o !== r)), r.x) }));
const exact = (list: typeof fitted) => list.filter(r => Math.round(r.p) === r.y).length;
const within1 = (list: typeof fitted) => list.filter(r => Math.abs(Math.round(r.p) - r.y) <= 1).length;
const mae = (list: typeof fitted) => list.reduce((s, r) => s + Math.abs(r.p - r.y), 0) / list.length;

const round = (n: number, d = 3) => Math.round(n * 10 ** d) / 10 ** d;
const stats = {
  anchors: rows.length, lambda: LAMBDA,
  fit: { exact: exact(fitted), withinOne: within1(fitted), meanAbsError: round(mae(fitted)) },
  leaveOneOut: { exact: exact(loo), withinOne: within1(loo), meanAbsError: round(mae(loo)) },
};
writeJson('content/sources/difficulty-model.json', {
  schemaVersion: 1,
  description: 'Linear difficulty model: index = intercept + sum(weight * feature), clamped to 1..6, level = round(index). Features are defined in tools/content/lib/analyze.ts (features()). Fitted by tools/content/calibrate.ts.',
  referenceBasis: refs.basis,
  model: { intercept: round(model.intercept), weights: Object.fromEntries(names.map(n => [n, round(model.weights[n])])) },
  stats,
  anchorsFitted: fitted.map(r => ({ songId: r.id, anchor: r.y, fittedIndex: round(r.p, 2), leaveOneOutIndex: round(loo.find(l => l.id === r.id)!.p, 2) })),
});
console.log(JSON.stringify(stats));
for (const r of loo.filter(r => Math.abs(Math.round(r.p) - r.y) >= 1)) console.log('off', r.id, 'anchor', r.y, 'loo', round(r.p, 2));
console.log(JSON.stringify(model.weights));
