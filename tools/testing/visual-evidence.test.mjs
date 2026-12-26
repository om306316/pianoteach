import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { test } from 'node:test';
import { crc32, inflateSync } from 'node:zlib';
import {
  analyzeChord, analyzeFrames, analyzeImpact, analyzeRoll, captureReady, chordFrames, concertTransition, concertVisible,
  encodeFrames, flankHighlights, impactFrame, readCpu, readFrames, readPixels, readPss, responseBounds, rollFrames, runtimeSignals,
} from '../android/visual-evidence.mjs';

test('capture rejects null focus, a stale app, other users, keyguard and unfocused overlays', () => {
  const ready = `mCurrentFocus=Window{9aa u0 app.keyflow.piano/app.keyflow.piano.MainActivity}
    mFocusedApp=ActivityRecord{abc u0 app.keyflow.piano/.MainActivity t11}
    isKeyguardShowing=false
    Window #1 Window{dd u0 NavigationBar0}:
      mOwnerUid=10000 showForAllUsers=true package=com.android.systemui
      mHasSurface=true isVisible=true
    Window #2 Window{9aa u0 app.keyflow.piano/app.keyflow.piano.MainActivity}:
      mOwnerUid=10234 showForAllUsers=false package=app.keyflow.piano
      mHasSurface=true
      isVisible=true`;
  const overlay = '\n Window #3 Window{b1 u0 System Alert}:\n mHasSurface=true isVisible=true';
  const modal = ready.replace('Window{9aa u0 app.keyflow.piano/app.keyflow.piano.MainActivity}', 'Window{abc u0 ReactModalHostView}') +
    '\n Window #3 Window{abc u0 ReactModalHostView}:\n mOwnerUid=10234 package=app.keyflow.piano\n mAttrs={ty=APPLICATION}\n' +
    ' mActivityRecord=ActivityRecord{abc u0 app.keyflow.piano/.MainActivity t11}\n mHasSurface=true isVisible=true';
  const allow = dump => captureReady(dump, '10234');
  assert(allow(ready));
  assert(allow(modal));
  assert(allow(ready.replace('t11}', 't11 d0 state=RESUMED}')));
  assert(allow(ready + overlay.replace('isVisible=true', 'isVisible=false')));
  for (const invalid of [
    ready + overlay, ready + overlay.replace('isVisible=true', ''), ready + '\n mCurrentFocus=null',
    ready.replace(/mCurrentFocus=.*/, 'mCurrentFocus=null'), ready.replace('abc u0', 'abc u10'),
    ready.replace('KeyguardShowing=false', 'KeyguardShowing=true'), ready.replace('9aa', '8bb'),
    ready.replace('piano/.MainActivity', 'piano.beta/.MainActivity'), ready.replace('NavigationBar0', 'InputMethod'),
    ready.replace('10234', '10235'), ready.replace('com.android.systemui', 'other.app'), ready.replace('t11}', 't11 f}'),
    modal.replace('ty=APPLICATION', 'ty=APPLICATION_OVERLAY'), modal.replace('mActivityRecord=', 'mLastActivityRecord='),
  ]) assert(!allow(invalid));
});

test('screencaps are losslessly packed with real sample spacing and valid APNG sequencing', () => {
  const raw = Buffer.alloc(24);
  raw.writeUInt32LE(2);
  raw.writeUInt32LE(1, 4);
  raw.writeUInt32LE(2, 8);
  raw.set([50, 70, 90, 0, 40, 100, 90, 0], 16);
  const a = readPixels(raw);
  const b = readPixels(Buffer.from(raw));
  b.pixels[0]++;
  const rawFrames = [];
  const bytes = encodeFrames([{ ...a, at: 3, end: 6 }, { ...b, at: 168, end: 190 }], (_, png) => rawFrames.push(png));
  const chunks = [];
  for (let i = 8; i < bytes.length;) {
    const size = bytes.readUInt32BE(i);
    const end = i + 8 + size;
    assert.equal(bytes.readUInt32BE(end), crc32(bytes.subarray(i + 4, end)));
    chunks.push([bytes.toString('ascii', i + 4, i + 8), bytes.subarray(i + 8, end)]);
    i = end + 4;
  }
  assert.deepEqual(chunks.map(([type]) => type), ['IHDR', 'acTL', 'fcTL', 'IDAT', 'fcTL', 'fdAT', 'IEND']);
  assert.deepEqual([2, 4, 5].map(i => chunks[i][1].readUInt32BE(0)), [0, 1, 2]);
  assert.deepEqual([2, 4].map(i => chunks[i][1].readUInt16BE(20)), [165, 22]);
  assert.deepEqual([...inflateSync(chunks[3][1])], [1, 50, 70, 90, 255, 246, 30, 0, 0]);
  assert.equal(inflateSync(chunks[5][1].subarray(4))[1], 51);
  assert(!rawFrames[0].includes('acTL'));
  assert.deepEqual(rawFrames, [encodeFrames([a]), encodeFrames([b])]);
  assert.throws(() => readPixels(raw.subarray(0, -1)), /length/);
  assert.throws(() => encodeFrames([{ ...a, at: 0 }, { ...b, at: 20, width: 3 }]), /Display/);
});

test('key-response intervals include command and sample uncertainty, not earlier runway motion', () => {
  const sample = (start, end) => ({ start, end, width: 50, height: 100, pixels: Buffer.alloc(50 * 100 * 4) });
  const frames = [sample(0, 5), sample(80, 95), sample(160, 188)];
  frames[1].pixels.fill(255, 4 * 50 * 25, 4 * 50 * 34);
  frames[2].pixels.fill(255, 4 * 50 * 80);
  const region = { keys: { top: 50, bottom: 100 }, spacing: 18, x: 25 };
  const { first, peak } = analyzeFrames(frames, region);
  assert.equal(peak, 1);
  assert.equal(first, 2);
  assert.deepEqual(responseBounds(frames, first, 10, 20), [60, 178]);
  assert.deepEqual(responseBounds(frames, first, 10, 100), [0, 178]);
  assert.equal(responseBounds(frames, first, 200, 220), null);
  assert.equal(responseBounds(frames, analyzeFrames(frames.slice(0, 2), region).first, 10, 20), null);
});

test('838ba7f Learn 003-005: measure the future G4 body through its label, not stray sparks or the C4 strike', () => {
  const samples = [[22.2, 169.4], [235.5, 408.6], [458.1, 895.9], [1021, 1339.7], [1420.3, 1770.7], [1846.1, 2010.1]];
  const region = { tiles: { top: 196, bottom: 558 }, trackX: 30 };
  const body = (center, i) => {
    const width = 48, pixels = Buffer.alloc(4 * width * 560);
    const draw = (x, y) => pixels.set([64, 225, 196], 4 * (width * y + x));
    for (let y = 220; y < 556; y++) {
      if (Math.abs(y + 0.5 - center) <= 25 && Math.abs(y - center) > 7) {
        for (let x = 22; x <= 38; x++) draw(x, y);
      }
      if (y % 8 === i) draw(31, y);
      if (y > 390 + i * 13) for (let x = 0; x < 17; x++) draw(x, y);
    }
    return { width, pixels, end: samples[i][1] };
  };
  const trace = [375, 375, 375, 343, 323.5, 375];
  const measure = () => analyzeRoll(trace.map(body), region, [{ start: 233.4 }]);
  const travel = () => rollFrames('01-falling-notes', samples, measure());
  assert.deepEqual(measure().centers, trace);
  assert.equal(travel(), null);
  trace[4] = 358;
  assert.deepEqual(travel(), { from: '003-1021-1339.7.png', gates: ['005-1846.1-2010.1.png'] });
  trace[4] = NaN;
  assert.equal(travel(), null);
});

test('the effect still comes from the plume, not the brighter descending D4 or its label', () => {
  const spacing = 1280 / 36;
  const columns = [14.5, 15.5, 16.5, 18.5].map(k => k * spacing);
  const region = { keys: { top: 558, bottom: 744 }, x: columns[0], spacing, columns };
  const samples = [[34.1, 315.2], [410.3, 1021], [1133, 1868.2], [2002.6, 2402.7]];
  const frames = samples.map(([start, end]) => ({
    width: 1280, height: 800, start, end, at: (start + end) / 2, pixels: Buffer.alloc(1280 * 800 * 4),
  }));
  const draw = (i, x, y) => frames[i].pixels.set([166, 242, 255], 4 * (y * 1280 + x));
  for (const center of columns) {
    for (let y = 503; y < 550; y++) {
      for (let x = Math.round(center) - 9; x < center + 9; x++) {
        if (x !== Math.round(center) || y % 4) draw(3, x, y);
      }
    }
  }
  for (let y = 530; y < 558; y++) draw(1, 500, y);
  const select = () => impactFrame(samples, analyzeImpact(frames, region).counts);
  assert.equal(select(), null);
  for (let y = 418; y < 490; y += 6) draw(2, 500, y);
  assert.equal(analyzeFrames(frames, region).peak, 3);
  assert.deepEqual(select(), { peak: 2, highlights: 12, frame: '002-1133-1868.2.png' });
  const raw = [];
  encodeFrames(frames, (i, bytes) => raw.push(bytes));
  assert.deepEqual(raw[select().peak], encodeFrames([frames[2]]));
});

test('Learn-to-Concert requires a changed, warm runway, not a toolbar, stray dust or blank surface', () => {
  const width = 160, height = 100;
  const rect = { left: 0, right: width, top: 20, bottom: 80 };
  const sample = () => ({ width, height, pixels: Buffer.alloc(4 * width * height, 46) });
  const base = sample(), next = sample();
  const switched = () => concertVisible(concertTransition([base, next], rect));
  next.pixels.fill(255, 0, 4 * width * rect.top);
  assert.equal(switched(), false);
  next.pixels.fill(0, 4 * width * rect.top, 4 * width * rect.bottom);
  next.pixels.set([167, 120, 50], 4 * width * 40);
  assert.equal(switched(), false);
  next.pixels.fill(Buffer.from([98, 55, 23, 255]), 4 * width * 35, 4 * width * 52);
  assert.equal(switched(), true);
});

test('Stardust needs new grains on all three flanks at once, after acceptance and before decay', () => {
  const region = { x: 351.22, spacing: 872 / 36, keys: { top: 552, bottom: 744 } };
  const centers = [351, 400, 448];
  const width = 1280, height = 800;
  const samples = [[31, 312.3], [434.1, 884.6], [989.4, 1401.3], [1527.6, 1950.3], [2054.9, 2326.1], [2372, 2936.9]];
  const accepted = [1736.2, 1772.5];
  const frames = samples.map(([start, end], i) => {
    const pixels = Buffer.alloc(width * height * 4);
    const draw = (x, y, color) => pixels.set(color, 4 * (y * width + x));
    for (const cx of centers) {
      for (let y = 421; y < 485; y += 4) {
        draw(cx + 11 + i, y, [255, 190, 91]); // drifting orange dust
        draw(cx - 13, y, [242, 255, 255]); // persistent bright background
        if (i >= 3) {
          draw(cx + 4, y, [240, 255, 255]); // tile core
          draw(371, y, [60, 234, 210]); // D4 crosses C4's right flank
          draw(cx + 13, 541, [203, 253, 255]); // rail
        }
      }
    }
    if (i) pixels.fill(215, 4 * width * 676, 4 * width * 714);
    return { start, end, pixels, width, height };
  });
  const measure = () => analyzeChord(frames, region, accepted);
  const motion = measure();
  assert.deepEqual(motion.firstKeyChanges, [1, 1, 1]);
  assert.deepEqual(motion.flanks, samples.map(() => [0, 0, 0]));
  assert.equal(chordFrames(samples, motion), null);
  const emit = (index, center) => {
    for (let y = 436; y < 496; y += 5) frames[index].pixels.set([190, 246, 252], 4 * (y * width + center + 13));
  };
  emit(4, centers[0]);
  // Three of the twelve positions were already bright in the last pre-acceptance frame.
  assert.equal(flankHighlights(frames[2], frames[4], region.x, region), 9);
  emit(3, centers[1]);
  emit(3, centers[2]);
  assert.equal(chordFrames(samples, measure()), null); // separate lanes and a bracket crossing acceptance
  emit(4, centers[1]);
  emit(4, centers[2]);
  assert.deepEqual(chordFrames(samples, measure()), {
    before: '002-989.4-1401.3.png', peak: '004-2054.9-2326.1.png', decay: '005-2372-2936.9.png', counts: [9, 9, 9],
  });
  emit(5, centers[0]);
  assert.equal(chordFrames(samples, measure()), null);
});

test('workload samples use task ticks, total PSS and one HWUI summary, never a sum of duplicate windows', () => {
  const cpu = '33.4 21.3\n99 (piano render) S 1 2 3 4 5 6 7 8 9 10 40 5 0 0 0 0 0 0 901 12345';
  assert.deepEqual(readCpu(cpu), { seconds: 33.4, ticks: 45, start: '901' });
  assert.equal(readCpu('33.4 21.3'), null);
  assert.equal(readPss('TOTAL PSS: 123456 TOTAL RSS: 654321'), 123456);
  const hwui = '\nTotal frames rendered: 33\nJanky frames: 12 (36%)\n50th percentile: 24ms\n95th percentile: 105ms\n';
  assert.deepEqual(readFrames(hwui.repeat(2)), { rendered: 33, janky: 12, p50Ms: 24, p95Ms: 105, p99Ms: null });
  assert.equal(readFrames('Total frames rendered: 0'), null);
});

test('runtime diagnostics count shader fallback and runtime error lines without retaining their contents', () => {
  const output = runtimeSignals(`W/ReactNativeJS: [KeyFlow/Impacts] SkSL unavailable; using clipped erosion strips.
    W/ReactNativeJS: unrelated
E/AndroidRuntime: FATAL EXCEPTION: render thread
E/AndroidRuntime: details not for export`);
  assert.deepEqual(output, { shaderFallbacks: 1, androidRuntimeErrors: 2, fatalExceptions: 1 });
});
