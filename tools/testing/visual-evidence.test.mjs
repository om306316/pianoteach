import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { test } from 'node:test';
import { crc32, inflateSync } from 'node:zlib';
import {
  analyzeFrames, captureReady, encodeFrames, readCpu, readFrames, readPixels, readPss, responseBounds, runtimeSignals,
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
