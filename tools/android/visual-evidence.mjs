import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFile, execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { crc32, deflateSync } from 'node:zlib';
import { adbPath, applicationId, findTestEmulator, requireReleaseContext } from './emulator.mjs';

export const gallery = 'realistic-piano-vfx';
export const stills = {
  'A-home': '01-home', 'A-learn': '02-learning-path', 'D-library': '03-library', 'B-details': '04-details',
  'E-instruments': '05-instruments', 'D-import-center': '06-import', 'E-target-C4': '07-portrait',
  'T-practice': '08-landscape', 'V-learn': '09-learn', 'V-concert': '10-concert',
  'V-stardust': '11-stardust', 'V-golden': '12-golden', 'V-crystal': '13-crystal',
  'E-complete': '14-completion', 'T-progress': '15-progress', 'T-midi-lab': '16-midi-lab',
  'T-midi-full': '17-midi-full', 'V-presets': '18-presets', 'V-notes': '19-material',
  'V-particles': '20-particles', 'V-scene': '21-scene', 'V-mixed': '22-custom',
  'P-seek': '23-seek', 'V-continuous': '24-continuous', 'V-minimal': '25-minimal',
  'V-classic': '32-classic', 'V-cinematic': '33-cinematic', 'V-cosmic': '34-cosmic',
  'V-performance': '35-performance', 'V-aurora': '36-aurora', 'V-quiet': '37-minimal', 'V-lights': '38-lights',
};
export const keyStudies = {
  '17-ivory': { rest: '26-c4-rest', down: '27-c4-down', up: '28-c4-up' },
  '18-ebony': { rest: '29-c-sharp-rest', down: '30-c-sharp-down', up: '31-c-sharp-up' },
};
export const recordings = {
  '01-falling-notes': 'Learn · Play through count-in to C4',
  '02-wait-for-me': 'Stardust · Play, count-in, wrong D4, C4 D4 E4 G4 through completion',
  '03-stardust': 'Stardust · C4 accepted',
  '04-golden-shatter': 'Golden Shatter · D4 accepted',
  '05-chord': 'Stardust · Fake MIDI C4 E4 G4 strict hold after timeout',
  '06-held-note': 'Stardust · Fake MIDI C4 two-beat strict hold',
  '07-background': 'Stardust · waiting for C4 without input',
  '08-learn-concert': 'Live Learn to Concert at the same C4 gate',
  '09-crystal': 'Crystal · E4 accepted',
  '10-plasma': 'Plasma · C4 accepted',
  '11-ember': 'Ember · D4 accepted',
  '12-fluid': 'Fluid Flow · E4 accepted',
  '13-learn-key': 'Learn · Touch C4 pressed and released',
  '14-learn-background': 'Learn · waiting for C4 without input',
  '15-preview': 'Silent custom preview · Plasma on Fluid Dream',
  '16-continuous': 'Continuous Play · no input, four misses',
  '17-ivory': 'Cinematic Concert · Fake MIDI C4 down, hold and release',
  '18-ebony': 'Cinematic Concert · Fake MIDI C#4 down, hold and release',
  '19-rapid': 'Stardust · Fake MIDI 50 attack/release pairs in one submission',
};
export const effectStudy = {
  '03-stardust': { look: 'Stardust', still: 'V-stardust' },
  '04-golden-shatter': { look: 'Golden Shatter', still: 'V-golden' },
  '09-crystal': { look: 'Crystal', still: 'V-crystal' },
  '10-plasma': { look: 'Plasma' },
  '11-ember': { look: 'Ember' },
  '12-fluid': { look: 'Fluid Flow' },
};
export const galleryFiles = [
  'debug.json', 'release.json',
  ...[...Object.values(stills), ...Object.values(keyStudies).flatMap(Object.values)].map(name => `screenshots/${name}.png`),
  ...Object.keys(recordings).map(name => `recordings/${name}.apng`),
].map(file => `test-results/${gallery}/${file}`);
const destination = join('test-results', gallery);
const execute = promisify(execFile);
const limit = { timeout: 12000, maxBuffer: 16 * 1024 * 1024 };
const ms = value => Math.round(value * 10) / 10;
const activity = /^app\.keyflow\.piano\/(?:app\.keyflow\.piano)?\.MainActivity$/;
const decoration = /^(?:StatusBar|NavigationBar\d*|Taskbar|ScreenDecor(?:Hwc)?Overlay(?:Top|Bottom|Left|Right)?)$/;

// Never use the launch-time null-window fallback for media, or accept an unobtrusive
// non-focusable overlay simply because MainActivity still owns input.
function blocker(dump, uid) {
  if (!/^\d+$/.test(uid) || /\b(?:isKeyguardShowing|mShowingLockscreen)=true\b/.test(dump)) return 'owner or lock';
  const single = field => {
    const lines = dump.split(/\r?\n/).map(line => line.trim()).filter(line => line.startsWith(field));
    return lines.length === 1 ? lines[0].slice(field.length) : '';
  };
  const focus = /^Window\{(\S+) u0 ([^}]+)\}$/.exec(single('mCurrentFocus='));
  const active = /^ActivityRecord\{(\S+) u0 (\S+) t\d+(?: (?:d0|displayId=0|rootTaskId=\d+|state=RESUMED))*\}(?: displayId=0)?$/
    .exec(single('mFocusedApp='));
  if (!focus) return 'missing or ambiguous window focus';
  if (!active || !activity.test(active[2])) return 'missing or ambiguous activity focus';
  let found = false;
  for (const block of dump.split(/^\s*Window #\d+ /m).slice(1)) {
    if (!/\bisVisible=true\b/.test(block)) {
      if (/\bmHasSurface=true\b/.test(block) && !/\bisVisible=false\b/.test(block)) return 'unknown visibility';
      continue;
    }
    const window = /^Window\{(\S+) u0 ([^\n}]+)\}/.exec(block);
    if (!window) return 'unknown visible window';
    const owner = /\bmOwnerUid=(\d+)\b/.exec(block)?.[1];
    const pkg = /\bpackage=([\w.]+)/.exec(block)?.[1];
    if (decoration.test(window[2]) && ['android', 'com.android.systemui', 'com.android.launcher3'].includes(pkg)) continue;
    if (owner !== uid || pkg !== applicationId) return 'foreign visible surface';
    // RN Modal can own a separate APPLICATION window. Check its ActivityRecord
    // token as well as its package and UID; a dialog-shaped overlay is not enough.
    const modal = /\bty=(?:APPLICATION|APPLICATION_ATTACHED_DIALOG)\b/.test(block) &&
      ['mActivityRecord', 'mToken'].some(key => block.includes(`${key}=ActivityRecord{${active[1]} u0 ${active[2]} `));
    if ((!activity.test(window[2]) && !modal) || /\bty=APPLICATION_OVERLAY\b/.test(block)) return 'unverified app surface';
    if (focus[1] === window[1] && focus[2] === window[2] && /\bmHasSurface=true\b/.test(block)) found = true;
  }
  return found ? null : 'focused surface not visible';
}

export function captureReady(dump, uid) {
  return blocker(dump, uid) === null;
}

export function readPixels(buffer) {
  assert(buffer.length >= 16, 'Incomplete Android screen buffer');
  const width = buffer.readUInt32LE(0), height = buffer.readUInt32LE(4);
  const format = buffer.readUInt32LE(8);
  assert(width && height && width * height <= 3_000_000 && [1, 2].includes(format),
    'Expected an RGBA/RGBX KeyFlow_Test display');
  const head = buffer.length - width * height * 4;
  assert(head === 16 || head === 12, 'Wrong Android screen buffer length');
  const pixels = buffer.subarray(head);
  if (format === 2) for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255;
  return { width, height, pixels };
}

// Losslessly encapsulate real screencaps, preserving irregular sample timing. No
// frame interpolation, compositing, screenrecord display stream or external codec.
function chunk(type, ...payload) {
  const bytes = Buffer.concat([Buffer.from(type), ...payload]);
  const header = Buffer.alloc(4), checksum = Buffer.alloc(4);
  header.writeUInt32BE(bytes.length - 4);
  checksum.writeUInt32BE(crc32(bytes));
  return Buffer.concat([header, bytes, checksum]);
}

function compress({ width, height, pixels }) {
  const stride = 4 * width;
  const data = Buffer.allocUnsafe((stride + 1) * height);
  let offset = 0;
  for (let row = 0; row < height; row++) {
    data[offset++] = 1; // PNG Sub
    const start = row * stride;
    for (let i = 0; i < stride; i++) {
      data[offset++] = pixels[start + i] - (i >= 4 ? pixels[start + i - 4] : 0);
    }
  }
  return deflateSync(data, { level: 4 });
}

export function encodeFrames(frames, saveFrame) {
  const { width, height } = frames[0];
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  const signature = Buffer.from('89504e470d0a1a0a', 'hex');
  const ihdr = chunk('IHDR', header), iend = chunk('IEND');
  const parts = [signature, ihdr];
  const animated = frames.length > 1;
  if (animated) {
    const animation = Buffer.alloc(8);
    animation.writeUInt32BE(frames.length);
    parts.push(chunk('acTL', animation));
  }
  let sequence = 0;
  for (const [index, frame] of frames.entries()) {
    assert(frame.width === width && frame.height === height, 'Display changed during capture');
    if (animated) {
      const interval = index + 1 < frames.length ? frames[index + 1].at - frame.at : frame.end - frame.at;
      assert(interval > 0 && interval < 65536, 'Invalid frame timestamps');
      const control = Buffer.alloc(26);
      control.writeUInt32BE(sequence++);
      control.writeUInt32BE(width, 4);
      control.writeUInt32BE(height, 8);
      control.writeUInt16BE(Math.max(1, Math.round(interval)), 20);
      control.writeUInt16BE(1000, 22);
      parts.push(chunk('fcTL', control));
    }
    const pixels = compress(frame);
    if (saveFrame) saveFrame(index, Buffer.concat([signature, ihdr, chunk('IDAT', pixels), iend]));
    if (!index) parts.push(chunk('IDAT', pixels));
    else {
      const id = Buffer.alloc(4);
      id.writeUInt32BE(sequence++);
      parts.push(chunk('fdAT', id, pixels));
    }
  }
  return Buffer.concat([...parts, iend]);
}

function changes(base, frame, left, top, right, bottom, step = 2) {
  let changed = 0, brightened = 0, samples = 0;
  for (let y = Math.max(0, Math.floor(top)); y < Math.min(base.height, bottom); y += step) {
    for (let x = Math.max(0, Math.floor(left)); x < Math.min(base.width, right); x += step) {
      const i = 4 * (base.width * y + x);
      const r = frame.pixels[i] - base.pixels[i];
      const g = frame.pixels[i + 1] - base.pixels[i + 1];
      const b = frame.pixels[i + 2] - base.pixels[i + 2];
      if (Math.max(Math.abs(r), Math.abs(g), Math.abs(b)) > 24) changed++;
      if (Math.max(r, g, b) > 45 && Math.max(...frame.pixels.subarray(i, i + 3)) > 150) brightened++;
      samples++;
    }
  }
  return { fraction: changed / samples, brightened };
}

export function analyzeFrames(frames, { keys, x, spacing }) {
  const base = frames[0];
  const h = keys.bottom - keys.top;
  let first = -1, peak = -1, highlights = 0;
  for (const [i, sample] of frames.entries()) {
    assert(sample.width === base.width && sample.height === base.height, 'Display changed during capture');
    if (!i) continue;
    const face = changes(base, sample, x - 0.27 * spacing, keys.top + 0.64 * h, x + 0.27 * spacing, keys.top + 0.86 * h);
    if (first < 0 && face.fraction > 0.1) first = i;
    const rail = changes(base, sample, x - spacing, keys.top - 1.75 * spacing, x + spacing, keys.top - 3, 1);
    if (rail.brightened > highlights) { highlights = rail.brightened; peak = i; }
  }
  return { first, peak, highlights };
}

// Only the exposed front wall below the resting cap. A changing target,
// printed label or highlight on top of a stationary key cannot prove travel.
export function wallChanges(frames, { left, top, right, bottom }) {
  const [base] = frames;
  assert(left >= 0 && top >= 0 && right <= base.width && bottom <= base.height && right - left > 3 && bottom - top > 3);
  return frames.map(f => changes(base, f, left, top, right, bottom, 1).fraction);
}

export function keyFrames(samples, stroke) {
  const { onset, changed } = stroke ?? {};
  if (!Array.isArray(onset) || onset.length !== 2 || !onset.every(Number.isFinite) ||
    onset[0] > onset[1] || !Array.isArray(changed) || changed.length !== samples.length ||
    samples.length < 3 || changed[0] !== 0 || changed.at(-1) > 0.1 ||
    !changed.every(n => Number.isFinite(n) && n >= 0 && n <= 1) ||
    samples[0][1] >= onset[0] || samples.at(-1)[0] <= onset[1] + 3000 ||
    !samples.every(([start, end], i) => start < end && (!i || samples[i - 1][1] <= start))) return null;
  const down = samples.findLastIndex(([a, b], i) => a > onset[1] + 200 && b < onset[0] + 2700 && changed[i] >= 0.45);
  if (down < 1) return null;
  return { rest: frameName(samples, 0), down: frameName(samples, down), up: frameName(samples, samples.length - 1) };
}

// X is measured on the rail. Invert the projected scanline before masking
// neighbouring notes or comparing vertical travel in musical space.
function laneX(x, row, { roll, tiles }) {
  if (!roll) return x;
  const middle = (tiles.left + tiles.right) / 2;
  return middle + (x - middle) * (1 - roll[7] * (row - tiles.top)) / roll[8];
}

// A descending neighbour can outshine the effect in the broad rail count.
// Look for isolated points, chips and strands above the light pool, masking
// every tile column of the validation phrase, not just the struck note.
export function analyzeImpact(frames, region) {
  const { keys, x, spacing, columns } = region;
  const { pixels: base, width, height } = frames[0];
  const band = [keys.top - 214, keys.top - 30];
  assert(columns.includes(x) && spacing > 0 && x >= 72 && x + 72 < width && band[0] >= 3 && keys.top < height,
    'Expected a measurable validation phrase on the tablet runway');
  const counts = frames.map(({ pixels }) => {
    let count = 0;
    for (let y = band[0]; y <= band[1]; y++) {
      const lanes = columns.map(center => laneX(center, y + 0.5, region));
      for (let col = Math.floor(x - 68); col <= x + 68; col++) {
        if (lanes.some(center => Math.abs(col + 0.5 - center) <= 0.26 * spacing + 1)) continue;
        const i = 4 * (y * width + col);
        const brightest = Math.max(pixels[i], pixels[i + 1], pixels[i + 2]);
        const c = brightest === pixels[i] ? i : brightest === pixels[i + 1] ? i + 1 : i + 2;
        if (brightest < 158 || brightest - base[c] < 80) continue;
        if (Math.max(pixels[c - 12], pixels[c + 12]) < brightest - 30 ||
          Math.max(pixels[c - 12 * width], pixels[c + 12 * width]) < brightest - 30) count++;
      }
    }
    return count;
  });
  return { center: x, columns, band, counts };
}

export function impactFrame(samples, counts) {
  if (!Array.isArray(counts) || counts.length !== samples.length || counts[0] !== 0 ||
    !counts.every(value => Number.isSafeInteger(value) && value >= 0)) return null;
  const highlights = Math.max(...counts);
  if (highlights < 6) return null;
  const peak = counts.indexOf(highlights);
  return { peak, frame: frameName(samples, peak), highlights };
}

// A toolbar change, a few sparks or an empty surface must not count as
// switching from Learn to the warm Ember Studio background at the C4 gate.
export function concertTransition(frames, { left, right, top, bottom }) {
  const { pixels: base, width } = frames[0];
  const { pixels } = frames.at(-1);
  let changed = 0, warm = 0, samples = 0;
  for (let y = top; y < bottom; y += 2) {
    for (let x = left; x < right; x += 2) {
      samples++;
      const i = 4 * (y * width + x);
      if (Math.max(Math.abs(pixels[i] - base[i]), Math.abs(pixels[i + 1] - base[i + 1]),
        Math.abs(pixels[i + 2] - base[i + 2])) <= 24) continue;
      changed++;
      if (pixels[i] > pixels[i + 2] + 24) warm++;
    }
  }
  return { changed, warm, samples };
}

export function concertVisible(measurement) {
  const { changed, warm, samples } = measurement ?? {};
  return [changed, warm, samples].every(Number.isSafeInteger) && warm <= changed && changed <= samples &&
    changed > samples * 0.2 && warm > samples * 0.02;
}

// Both outer wings of the 61-key validation piece are clear of notes, contact
// light and touch targets. Look for long aligned edges, not isolated points.
export function measureSky(frames, { left, right, top, bottom }) {
  const width = Math.floor((right - left) * 0.28);
  const height = bottom - top - 32;
  assert(width >= 40 && height >= 40);
  const base = frames[0].pixels;
  return frames.map(({ pixels, width: stride }) => {
    let rules = 0, glints = 0;
    for (const start of [left + 4, right - width - 4]) {
      const columns = new Uint16Array(width);
      for (let row = 0; row < height; row++) {
        let edge = 0;
        for (let col = 0; col < width; col++) {
          const i = 4 * ((row + top + 8) * stride + start + col);
          const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
          const up = i - 4 * stride;
          if (Math.max(Math.abs(r - pixels[up]), Math.abs(g - pixels[up + 1]), Math.abs(b - pixels[up + 2])) >= 8) edge++;
          if (Math.max(Math.abs(r - pixels[i - 4]), Math.abs(g - pixels[i - 3]), Math.abs(b - pixels[i - 2])) >= 8) columns[col]++;
          if (Math.max(r - base[i], g - base[i + 1], b - base[i + 2]) >= 25 &&
            (r - Math.max(pixels[i - 12], pixels[i + 12]) >= 25 || b - Math.max(pixels[i - 10], pixels[i + 14]) >= 25)) glints++;
        }
        if (edge >= width * 0.65) rules++;
      }
      for (const n of columns) if (n >= height * 0.65) rules++;
    }
    return { rules, glints };
  });
}

export function clearSky(samples, sky) {
  return Array.isArray(sky) && sky.length === samples.length && sky[0]?.glints === 0 &&
    sky.every(s => s?.rules === 0 && Number.isSafeInteger(s.glints) && s.glints >= 0) && sky.some(s => s.glints >= 6);
}

// The hosted Stardust study has a warm sky. Count new cool, locally bright grains
// in the dark flanks, not the key light, rail, tile body or the approaching D4.
export function flankHighlights(base, frame, center, region) {
  const { keys, x, spacing } = region;
  const { width, pixels } = frame;
  let count = 0;
  for (let y = keys.top - 137; y <= keys.top - 30; y++) {
    const focus = laneX(center, y + 0.5, region);
    const next = laneX(x + spacing, y + 0.5, region);
    for (let col = Math.floor(focus - 21); col <= focus + 21; col++) {
      const distance = Math.abs(col + 0.5 - focus);
      if (distance < 10 || distance > 21 || Math.abs(col + 0.5 - next) <= spacing * 0.26 + 1) continue;
      const i = 4 * (y * width + col);
      const green = pixels[i + 1], blue = pixels[i + 2];
      if (green < 160 || blue < 165 || pixels[i] > blue + 8 ||
        green - base.pixels[i + 1] < 80 || blue - base.pixels[i + 2] < 80 ||
        Math.max(base.pixels[i], base.pixels[i + 1], base.pixels[i + 2]) >= 140) continue;
      // Reject a wash of light or a translating gradient.
      if (Math.max(pixels[i + 1 - 12], pixels[i + 1 + 12]) < green - 35 ||
        Math.max(pixels[i + 1 - 12 * width], pixels[i + 1 + 12 * width]) < green - 35) count++;
    }
  }
  return count;
}

function frameName(samples, index) {
  return `${String(index).padStart(3, '0')}-${samples[index].join('-')}.png`;
}

// G4 is the last note of the validation phrase. Its lane is clear of the
// earlier strikes. Stop before its own press, not when its pixels disappear.
export function analyzeRoll(frames, region, commands) {
  const { tiles, trackX, roll } = region;
  const inputs = commands.map(c => c.start);
  const rail = tiles.bottom - 2;
  const height = tiles.bottom - tiles.top;
  const beatPx = height / Math.max(2, Math.min(8, Math.round(height / 50)));
  const depth = row => roll ? tiles.top + (row - tiles.top) * roll[8] / (1 - roll[7] * (row - tiles.top)) : row;
  const centers = frames.filter(f => inputs.length === 1 || ms(f.end) < inputs.at(-1)).map(({ width, pixels }) => {
    let first, last, run = 0, rows = 0;
    for (let y = tiles.top; y < rail; y++) {
      const x = Math.floor(laneX(trackX, y + 0.5, region));
      let cyan = 0;
      for (let col = x - 5; col <= x + 5; col++) {
        const i = 4 * (y * width + col);
        const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
        // Right-hand ink (#57D9FF) through the two translucent finishes.
        if (g > 115 && b > 140 && g > r + 48 && b > g + 10 && b > r + 72) cyan++;
      }
      // Require broad, contiguous ink above and below the text. A label,
      // spark, short glow or a neighbouring note cannot establish a center.
      run = cyan >= 6 ? run + 1 : 0;
      if (run >= 5) {
        first ??= y - 4;
        last = y;
        rows += run === 5 ? 5 : 1;
      }
    }
    const start = depth(first), end = depth(last + 1);
    const span = end - start;
    return rows >= beatPx * 0.4 && span >= beatPx * 0.8 && span <= beatPx * 1.1 ? (start + end) / 2 : null;
  });
  const proof = { x: trackX, rail, beatPx, inputs, centers };
  if (inputs.length === 6) {
    const before = frames.findLastIndex(f => ms(f.end) < inputs[1]);
    const end = frames.findLastIndex(f => ms(f.end) < inputs[2]);
    const lanes = [region.x, region.x + region.spacing];
    if (before >= 0) proof.wrongFlanks = frames.slice(before, end + 1).map(frame =>
      lanes.map(center => flankHighlights(frames[before], frame, center, region)));
  }
  return proof;
}

export function rollFrames(name, samples, proof) {
  const { rail, beatPx, inputs, centers } = proof ?? {};
  const wait = name === '02-wait-for-me';
  if (![rail, beatPx].every(Number.isFinite) || beatPx <= 0 ||
    !Array.isArray(inputs) || inputs.length !== (wait ? 6 : 1) || !inputs.every(Number.isFinite) ||
    !Array.isArray(centers) || !centers.every(Number.isFinite) ||
    samples.length < 3 || samples[0][1] >= inputs[0] || samples.at(-1)[0] < inputs.at(-1) ||
    !samples.every(([start, end], i) => start < end && (!i || samples[i - 1][1] <= start))) return null;
  // Last complete capture before wrong D4, C4, D4, E4, G4: gates C, C, D, E, G.
  const gates = wait ? inputs.slice(1).map(t => samples.findLastIndex(([, end]) => end < t)) : [samples.length - 1];
  const idle = rail - 3.5 * beatPx;
  if (centers.length !== gates.at(-1) + 1 || Math.abs(centers[0] - idle) > 3 ||
    gates.some((index, i) => index < 1 || samples[index][0] < inputs[i] ||
      Math.abs(centers[index] - (idle + Math.max(0, i - 1) * beatPx)) > 3)) return null;
  if (wait) {
    const counts = proof.wrongFlanks;
    if (!Array.isArray(counts) || counts.length < 2 || counts.length !== gates[1] - gates[0] + 1 ||
      !counts.every((pair, i) => Array.isArray(pair) && pair.length === 2 &&
        pair.every(n => Number.isSafeInteger(n) && n >= 0 && n < (i ? 6 : 1)))) return null;
  }
  // Play intentionally rewinds the preview for count-in. From the first
  // displaced body onward, even a single reverse step fails the recording.
  const from = centers.findIndex(y => Math.abs(y - centers[0]) > 2);
  if (from < 1 || from >= gates[0] || samples[from][0] < inputs[0] || centers[0] - centers[from] < 6) return null;
  let furthest = centers[from];
  for (const y of centers.slice(from + 1)) {
    if (y < furthest - 2) return null;
    furthest = Math.max(furthest, y);
  }
  return { from: frameName(samples, from), gates: gates.map(i => frameName(samples, i)) };
}

// Run again in the report against the actual timestamped filenames. A receipt,
// three independent maxima or a single peak with no later decay cannot pass.
export function chordFrames(samples, proof, voices = 3) {
  const { acceptedMs, flanks, before } = proof ?? {};
  if (!Array.isArray(acceptedMs) || acceptedMs.length !== 2 || !acceptedMs.every(Number.isFinite) ||
    acceptedMs[0] > acceptedMs[1] || !Array.isArray(flanks) || flanks.length !== samples.length ||
    !flanks.every(lanes => Array.isArray(lanes) && lanes.length === voices &&
      lanes.every(n => Number.isSafeInteger(n) && n >= 0)) ||
    !samples.every(([start, end], i) => start < end && (!i || samples[i - 1][1] <= start)) ||
    before < 0 || before !== samples.findLastIndex(([, end]) => end < acceptedMs[0]) ||
    flanks[before].some(n => n !== 0)) return null;
  if (voices === 1 && !(proof.firstKeyChanges?.[0] > 0 && proof.firstKeyChanges[0] <= before)) return null;
  let peak = -1;
  for (const [i, counts] of flanks.entries()) {
    if (samples[i][0] <= acceptedMs[1] || Math.min(...counts) < 6) continue;
    if (peak < 0 || Math.min(...counts) > Math.min(...flanks[peak])) peak = i;
  }
  const decay = samples.length - 1;
  if (peak < 0 || peak === decay || !flanks[decay].every((n, lane) => 4 * n <= flanks[peak][lane])) return null;
  return {
    before: frameName(samples, before), peak: frameName(samples, peak), decay: frameName(samples, decay),
    counts: flanks[peak],
  };
}

export function analyzeChord(frames, region, acceptedMs, voices = 3) {
  const before = frames.findLastIndex(f => ms(f.end) < acceptedMs[0]);
  if (before < 0) return null;
  const { x, spacing, keys } = region;
  const centers = [x, x + 2 * spacing, x + 4 * spacing].slice(0, voices);
  const flanks = frames.map(frame => centers.map(center => flankHighlights(frames[before], frame, center, region)));
  const firstKeyChanges = centers.map(center => analyzeFrames(frames, { ...region, x: center }).first);
  return { acceptedMs, before, centers, band: [keys.top - 137, keys.top - 30], flanks, firstKeyChanges };
}

// The key response is a sampled proxy, not the onset of an individual particle.
// Both ends include ADB time; a long gap should widen the estimate, not become a fast response.
export function responseBounds(frames, first, earliest, latest) {
  if (!frames[first] || first < 1 || !Number.isFinite(earliest + latest) || earliest > latest ||
    frames[first].end < earliest) return null;
  return [ms(Math.max(0, frames[first - 1].start - latest)), ms(frames[first].end - earliest)];
}

export function readCpu(sample) {
  const [uptime, stat] = sample.split(/\r?\n/);
  if (!stat?.includes(') ')) return null;
  const fields = stat.slice(stat.lastIndexOf(') ') + 2).split(/\s+/);
  const seconds = parseFloat(uptime), ticks = Number(fields[11]) + Number(fields[12]);
  return Number.isFinite(seconds + ticks) && fields[19] ? { seconds, ticks, start: fields[19] } : null;
}

export function readPss(meminfo) {
  const text = /\bTOTAL PSS:\s*(\d+)/.exec(meminfo) ?? /^\s*TOTAL\s+(\d+)\s/m.exec(meminfo);
  return text ? Number(text[1]) : null;
}

function distribution(times) {
  if (!times.length) return null;
  const ordered = [...times].sort((a, b) => a - b);
  const mean = times.reduce((sum, value) => sum + value, 0) / times.length;
  const variance = times.reduce((sum, value) => sum + (value - mean) ** 2, 0) / times.length;
  const percentile = p => ms(ordered[Math.ceil(times.length * p) - 1]);
  return {
    count: times.length, meanMs: ms(mean), p50Ms: percentile(0.5), p95Ms: percentile(0.95),
    maxMs: percentile(1), varianceMs2: ms(variance), stdDevMs: ms(Math.sqrt(variance)),
  };
}

// Both the keyboard and the runway are opaque Skia SurfaceViews. Match the exact
// foreground crop, not the busiest layer, a parent window or the first BLAST id.
export function runwayLayer(dump, tiles, list, diagnostics) {
  const lines = dump.split(/\r?\n/);
  const names = new Map();
  for (const line of list.split(/\r?\n/).map(s => s.trim())) {
    // Android 17 --list prints RequestedLayerState::getDebugString().
    // --latency still takes only the exact layer name, not its parent or Z order.
    const wrapped = /^RequestedLayerState\{(.+?)(?: (?:parentId|relativeParentId|z|layerStack)=-?\d+)*\}$/.exec(line);
    const name = wrapped?.[1] ?? line;
    if (!/^(?:[\da-f]+ )?SurfaceView\[app\.keyflow\.piano\/(?:app\.keyflow\.piano)?\.MainActivity\] ?\(BLAST\)#\d+$/.test(name)) continue;
    // AOSP shortens long HWC debug names. --latency needs the full --list name.
    names.set(name, name);
    names.set(`${name.slice(0, 36)}[...]${name.slice(-36)}`, name);
  }
  const candidates = [];
  if (diagnostics) {
    diagnostics.surfaces = [...new Set(names.values())];
    diagnostics.composition = [];
  }
  for (const [i, line] of lines.entries()) {
    const name = names.get(line.trim());
    if (!name) continue;
    const fields = lines[i + 1]?.split('|');
    if (!fields || fields.length < 6) continue;
    const bounds = fields[4].trim().split(/\s+/).map(Number);
    const crop = fields[5].trim().split(/\s+/).map(Number);
    if (diagnostics) diagnostics.composition.push({ name, bounds, crop });
    const matches = (actual, expected) => actual.length === 4 && actual.every((n, j) => Math.abs(n - expected[j]) <= 1);
    if (bounds.length === 4 && bounds.every(Number.isFinite) && bounds[2] > bounds[0] && bounds[3] > bounds[1] &&
      matches(crop, [0, 0, tiles.right - tiles.left, tiles.bottom - tiles.top])) {
      candidates.push({ name, bounds, crop });
    }
  }
  return candidates.length === 1 ? candidates[0] : null;
}

// SurfaceFlinger --latency: desired, actual presentation fence, buffer ready (ns).
// A pending fence or missing frame cannot be substituted with a desired vsync.
export function presentationTimes(dump, window) {
  const [period, ...rows] = dump.trim().split(/\r?\n/);
  if (!Number.isSafeInteger(Number(period)) || Number(period) <= 0) return null;
  const times = [];
  let pending = 0;
  for (const row of rows) {
    const cells = row.trim().split(/\s+/);
    if (cells.length !== 3 || !cells.every(value => /^-?\d+$/.test(value))) return null;
    const time = Number(cells[1]);
    if (!Number.isSafeInteger(time) || time <= 0) {
      if (time !== 0) pending++;
      continue;
    }
    // Only retain this run, not old buffers if the device ignored --latency-clear.
    if (window && (time < window.startNs || time > window.endNs)) continue;
    if (time < times.at(-1)) return null;
    if (time !== times.at(-1)) times.push(time);
  }
  if (times.length < 3) return null;
  const intervals = times.slice(1).map((value, i) => (value - times[i]) / 1e6);
  return {
    vsyncNs: Number(period), pending, presentNs: times,
    intervals: distribution(intervals), spanMs: ms((times.at(-1) - times[0]) / 1e6),
  };
}

export function readFrames(dump) {
  // gfxinfo repeats the process summary for each window. Do not sum those counters.
  const block = dump.split(/^\s*Total frames rendered:\s*/m)[1];
  if (!block || !(parseInt(block, 10) > 0)) return null;
  const value = pattern => {
    const found = pattern.exec(block);
    return found ? Number(found[1]) : null;
  };
  const samples = new Map();
  for (const section of dump.split('---PROFILEDATA---').filter((_, i) => i % 2)) {
    const [header, ...rows] = section.trim().split(/\r?\n/);
    const fields = header.split(',');
    const start = fields.indexOf('IntendedVsync'), end = fields.indexOf('FrameCompleted');
    if (fields[0] !== 'Flags' || start < 1 || end < 1) continue;
    for (const row of rows) {
      const frame = row.split(',').map(Number);
      if (!frame[0] && frame[start] > 0 && frame[end] > frame[start] &&
        Number.isSafeInteger(frame[start]) && Number.isSafeInteger(frame[end])) {
        samples.set(`${frame[start]}:${frame[end]}`, (frame[end] - frame[start]) / 1e6);
      }
    }
  }
  return {
    rendered: parseInt(block, 10), janky: value(/^\s*Janky frames:\s*(\d+)/m),
    p50Ms: value(/50th percentile:\s*(\d+)ms/), p95Ms: value(/95th percentile:\s*(\d+)ms/),
    p99Ms: value(/99th percentile:\s*(\d+)ms/), completion: distribution([...samples.values()]),
    gpuP95Ms: value(/95th gpu percentile:\s*(\d+)ms/i),
  };
}

export function runtimeSignals(log) {
  return {
    shaderFallbacks: log.match(/\[KeyFlow\/(?:Impacts|Fluid)\] SkSL unavailable/g)?.length ?? 0,
    androidRuntimeErrors: log.match(/^[EF]\/AndroidRuntime\s*:/gm)?.length ?? 0,
    fatalExceptions: log.match(/FATAL EXCEPTION:/g)?.length ?? 0,
  };
}

export function requireVisualJob() {
  requireReleaseContext(process.env);
  assert(process.env.KEYFLOW_HOSTED_VISUALS === '1' && process.platform === 'linux' && process.arch === 'x64',
    'Visual QA requires a GitHub-hosted Linux x86_64 runner');
}

export function hostedVisuals(serial, variant) {
  assert(['debug', 'release'].includes(variant));
  const env = process.env;
  let appUid;
  let studyPid;
  function target() {
    requireVisualJob();
    assert(serial === 'emulator-5554' && findTestEmulator() === serial, 'Visual QA requires the hosted KeyFlow_Test AVD');
    assert.equal(shell('getprop ro.product.cpu.abi'), 'x86_64');
    assert.equal(shell('am get-current-user'), '0');
    const pkg = shell(`dumpsys package ${applicationId}`);
    assert(pkg.includes(`Package [${applicationId}]`), 'Missing KeyFlow app');
    assert.equal(/\bDEBUGGABLE\b/.test(pkg), variant === 'debug');
    const ids = shell(`cmd package list packages -U --user 0 ${applicationId}`).split(/\r?\n/);
    const uid = /^package:app\.keyflow\.piano uid:(\d+)$/.exec(ids[0])?.[1];
    assert(ids.length === 1 && uid && (!appUid || uid === appUid), 'Expected a single unchanged KeyFlow UID');
    appUid = uid;
  }
  function shell(command) {
    return execFileSync(adbPath, ['-s', serial, 'shell', command], { ...limit, encoding: 'utf8', stdio: 'pipe' }).trim();
  }
  target();
  mkdirSync(join(destination, 'screenshots'), { recursive: true });
  mkdirSync(join(destination, 'recordings'), { recursive: true });
  const details = {
    run: env.GITHUB_RUN_ID, revision: env.GITHUB_SHA, variant, guest: 'KeyFlow_Test x86_64 · SwiftShader',
    method: 'Foreground-bracketed screencaps on the AVD, transferred after the burst. APNG delay = capture midpoint spacing; no audio. ' +
      'Unmodified PNG frames named index-start-end in ms; samples are command brackets in clip-relative ms.',
    timing: 'Samples bracket capture, not display presentation. Key-face change is not particle onset. ' +
      'Command bounds include injection; event bounds map native attack time via guest clock queries. ' +
      'Strict acceptance includes the required hold. Null means not measurable. No physical timing.',
    pacing: 'Unrecorded Release: distinct actual-present timestamps for the exact runway SurfaceView crop. ' +
      'The finite layer history may only cover the tail. HWUI completion times are separate, not Skia frame intervals.',
    quality: 'Medium except where noted; motion requires manual pixel inspection.',
    clips: [], workloads: [], runtime: null,
  };
  function save() {
    writeFileSync(join(destination, `${variant}.json`), `${JSON.stringify(details, null, 2)}\n`);
  }
  function foreground(retries = 0) {
    let reason;
    for (let i = 0; i <= retries; i++) {
      reason = blocker(shell('dumpsys window'), appUid);
      if (!reason) return;
    }
    throw new Error(`Capture refused: ${reason}`);
  }
  function scopedProcess() {
    target();
    const pid = shell(`pidof -s ${applicationId}`);
    assert(/^\d+$/.test(pid) && (!studyPid || pid === studyPid), 'Missing or changed KeyFlow study process');
    studyPid = pid;
    return pid;
  }
  function sampleRuntime() {
    // Retain only counts, never raw exception text, logcat or a dump from another PID.
    try {
      assert(studyPid);
      const log = shell(`logcat -d -b main -b crash --pid=${studyPid} --uid=${appUid} ` +
        `-v tag ReactNativeJS:W ReactNative:W AndroidRuntime:E '*:S'`);
      assert(!/unknown option|invalid argument|permission denied|usage: logcat/i.test(log));
      const sample = runtimeSignals(log);
      // A previous warning may have rolled off the ring. Re-reading isn't another occurrence.
      for (const key of Object.keys(sample)) sample[key] = Math.max(details.runtime?.[key] ?? 0, sample[key]);
      details.runtime = sample;
    } catch {
      // Never retry with a broader log filter.
    }
  }
  function runtime() {
    target();
    sampleRuntime();
    save();
    const result = details.runtime;
    console.log('KEYFLOW_RESULT ' + JSON.stringify({
      name: `${variant} runtime diagnostics`, category: 'Android UI', input: 'Current KeyFlow study process',
      method: 'Maximum counts in UID + PID scoped logcat samples. No warning does not establish shader support.',
      expected: 'Count impact and Fluid SkSL fallback warnings and AndroidRuntime errors',
      actual: result ?? 'Scoped log unavailable', status: !result ? 'NOT RUN' :
        result.androidRuntimeErrors || result.fatalExceptions ? 'FAIL' : 'PASS',
    }));
  }
  function still(name, file) {
    target();
    foreground(3);
    const data = execFileSync(adbPath, ['-s', serial, 'exec-out', 'screencap', '-p'], { ...limit, stdio: 'pipe' });
    foreground();
    assert(data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' &&
      data.subarray(-8).toString('hex') === '49454e44ae426082', 'Incomplete Android PNG');
    writeFileSync(file, data);
    if (Object.hasOwn(stills, name)) writeFileSync(join(destination, 'screenshots', `${stills[name]}.png`), data);
  }
  function guestClock() {
    const start = performance.now();
    const stamp = shell('date +%s%N 2>/dev/null || true');
    const end = performance.now();
    if (!/^\d{19}$/.test(stamp)) return null;
    const wall = Number(stamp) / 1e6;
    return [wall - end - 1, wall - start + 1];
  }
  async function capture(steps, folder, files) {
    const frames = [], commands = [];
    const offset = guestClock();
    const origin = performance.now();
    const now = () => performance.now() - origin;
    async function frame() {
      const file = `${folder}/${frames.length}`;
      files.push(file);
      const start = now();
      await execute(adbPath, ['-s', serial, 'shell', `screencap > ${file}`], limit);
      const end = now();
      foreground();
      frames.push({ start, end, at: (start + end) / 2 });
    }
    foreground(3);
    await frame();
    for (const { input, duration } of steps) {
      if (input) {
        assert(['swipe', 'tap'].includes(input[0]) && input.slice(1).every(Number.isSafeInteger));
        foreground();
      }
      const start = now();
      const command = { start: ms(start) };
      const pending = input && execute(adbPath, ['-s', serial, 'shell', 'input', ...input.map(String)], limit)
        .then(() => { command.end = ms(now()); }, () => { command.failed = true; });
      if (pending) commands.push(command);
      try {
        // The preceding post-check is also the next frame's pre-check. Never poll
        // UI Automator during a burst: waiting for idle can consume an entire effect.
        const maxFrames = steps.length > 2 ? 20 : 32;
        for (let i = 0; i < maxFrames && (i < 2 || now() - start < duration); i++) {
          await frame();
        }
        if (now() - start < duration) {
          await sleep(duration - (now() - start));
          foreground();
          await frame();
        }
      } finally {
        await pending;
      }
      assert(!command.failed, 'Visual input did not complete');
    }
    const after = guestClock();
    scopedProcess();
    sampleRuntime();
    // Pull only after every post-check passes. A four-megabyte ADB transfer
    // between samples can otherwise consume an entire visible impact.
    for (const [i, file] of files.entries()) {
      const raw = execFileSync(adbPath, ['-s', serial, 'exec-out', 'cat', file], { ...limit, stdio: 'pipe' });
      const capture = readPixels(raw);
      assert(capture.width === 1280 && capture.height === 800, 'Expected the scoped tablet display');
      Object.assign(frames[i], capture);
    }
    return { frames, commands, offset, origin, after };
  }
  async function record(name, steps, region) {
    assert(Object.hasOwn(recordings, name));
    const effect = effectStudy[name];
    assert(!effect || (region.columns && (!effect.still || Object.hasOwn(stills, effect.still))));
    assert(steps.length > 0 && steps.length <= 6 && steps.every(step => step.duration > 0 && step.duration <= 4000));
    scopedProcess();
    const spool = shell('mktemp -d /data/local/tmp/keyflow-frames.XXXXXX');
    assert(/^\/data\/local\/tmp\/keyflow-frames\.[a-zA-Z0-9]{6}$/.test(spool), 'Unverified AVD capture directory');
    const files = [];
    const { frames, commands, offset, origin, after } = await capture(steps, spool, files).finally(() => {
      if (files.length) shell(`rm -f ${files.join(' ')}`);
      shell(`rmdir ${spool}`);
    });
    const keyStudy = keyStudies[name];
    const changed = keyStudy && wallChanges(frames, region.wall);
    const face = region.x !== undefined ? analyzeFrames(frames, region) : {};
    const { peak, highlights } = face;
    const first = changed ? changed.findIndex(fraction => fraction >= 0.45) : face.first;
    const samples = frames.map(f => [ms(f.start), ms(f.end)]);
    const roll = region.trackX !== undefined ? analyzeRoll(frames, region, commands) : undefined;
    const travel = roll && rollFrames(name, samples, roll);
    const impact = effect && analyzeImpact(frames, region);
    if (impact) impact.selection = impactFrame(samples, impact.counts);
    const transition = name === '08-learn-concert' ? concertTransition(frames, region.tiles) : undefined;
    const sky = name.endsWith('-background') ? measureSky(frames, region.tiles) : undefined;
    const { left, top, right, bottom } = region.tiles;
    const clip = {
      name, scene: recordings[name], commands, width: frames[0].width, height: frames[0].height,
      bounds: { left, top, right, bottom },
      samples, projection: region.roll, roll, travel, impact, transition, sky,
      firstKeyChange: first, mostNewRailHighlights: peak, highlights,
      commandToKeyMs: region.x !== undefined && commands.length === 1 ?
        responseBounds(frames, first, commands.at(-1).start, commands.at(-1).end) : null,
      commandToPlumeMs: impact ? responseBounds(frames, impact.counts.findIndex(n => n >= 6),
        commands[0].start, commands[0].end) : undefined,
    };
    details.clips.push(clip);
    const { tiles } = region;
    const moving = frames.some(f => {
      assert(f.width === frames[0].width && f.height === frames[0].height);
      for (let y = tiles.top; y < tiles.bottom; y += 3) {
        const start = 4 * (f.width * y + tiles.left);
        const end = start + 4 * (tiles.right - tiles.left);
        if (!f.pixels.subarray(start, end).equals(frames[0].pixels.subarray(start, end))) return true;
      }
      return false;
    });
    const folder = join(destination, 'frames', name);
    mkdirSync(folder, { recursive: true });
    const apng = encodeFrames(frames, (index, png) => {
      writeFileSync(join(folder, frameName(clip.samples, index)), png);
      if (effect?.still && impact.selection?.peak === index) {
        writeFileSync(join(destination, 'screenshots', `${stills[effect.still]}.png`), png);
      }
    });
    if (moving) writeFileSync(join(destination, 'recordings', `${name}.apng`), apng);
    clip.recorded = moving;
    save();
    const voices = name === '05-chord' ? 3 : name === '06-held-note' ? 1 : 0;
    function reportSamples() {
      const selection = clip.chordFrames;
      const error = roll && !travel ? 'Missing, reversed or misaligned G4 or a burst at the wrong D4.' :
        keyStudy && !clip.keyFrames ? 'No measured front-wall travel during the MIDI hold or no return after release.' :
        voices && !selection ? 'Missing a strict post-acceptance burst, decay or pre-acceptance held key.' :
          sky && !clearSky(samples, sky) ? 'Long grid lines or missing particle drift in the outer runway.' :
          impact && !impact.selection ? 'No isolated highlights outside the validation tile columns.' :
            transition && !concertVisible(transition) ? 'Did not capture the Concert runway after the switch.' : undefined;
      console.log('KEYFLOW_RESULT ' + JSON.stringify({
        name: `Screen samples: ${name}`, category: 'Android UI', method: details.method, input: variant,
        expected: roll ? 'Forward G4 body, aligned Wait gates, no success plume on a wrong note' :
          keyStudy ? 'Front wall changes during the received hold and returns to rest on release' :
          voices ? 'Strict Stardust flank highlights after acceptance in all played lanes, then decay' :
            sky ? 'No long grid edges and moving isolated particles outside the notes' :
            impact ? 'New local highlights outside all note bodies; inspect the effect' :
              transition ? 'Learn runway changes to Ember Studio' : 'Distinct real samples; inspect the effect',
        actual: travel ?? roll ?? clip.keyFrames ?? selection ?? sky ?? impact ?? transition ??
          `${frames.length} samples in ${ms(frames.at(-1).end)} ms; ${moving ? 'review APNG' : 'static, no clip'}`,
        status: error ? 'FAIL' : moving ? 'PASS' : 'NOT RUN', frameCount: frames.length, roll, chord: clip.chord, stroke: clip.stroke, error,
      }));
    }
    if (!voices && !keyStudy) reportSamples();
    return (onset, measured) => {
      clip.study = measured;
      // Bound clock mapping by the outer envelope of guest clock queries around this clip.
      const mapped = offset && after ? [
        onset[0] - Math.max(offset[1], after[1]) - origin, onset[1] - Math.min(offset[0], after[0]) - origin,
      ] : null;
      clip.eventBracketMs = mapped?.map(ms) ?? null;
      clip.eventToKeyMs = mapped ? responseBounds(frames, first, ...mapped) : null;
      const acceptedMs = mapped?.map(t => ms(t + measured.attackToAcceptanceMs));
      if (keyStudy) {
        clip.stroke = { wall: region.wall, onset: clip.eventBracketMs, changed };
        clip.keyFrames = keyFrames(samples, clip.stroke);
        if (clip.keyFrames) for (const [state, file] of Object.entries(clip.keyFrames)) {
          copyFileSync(join(folder, file), join(destination, 'screenshots', `${keyStudy[state]}.png`));
        }
        reportSamples();
      }
      if (voices) {
        clip.chord = acceptedMs && measured.accepted === (voices === 3 ? '3' : '3+1')
          ? analyzeChord(frames, region, acceptedMs, voices) : null;
        clip.chordFrames = chordFrames(clip.samples, clip.chord, voices);
        if (clip.chord) {
          const plume = clip.chord.flanks.findIndex((counts, i) => samples[i][1] >= acceptedMs[0] && Math.min(...counts) >= 6);
          clip.eventToPlumeMs = responseBounds(frames, plume, ...mapped);
          clip.acceptanceToPlumeMs = responseBounds(frames, plume, ...acceptedMs);
        }
        reportSamples();
      }
      save();
    };
  }
  async function profile(quality, steps, tiles) {
    const pid = scopedProcess();
    foreground();
    const ticksPerSecond = Number(shell('getconf CLK_TCK 2>/dev/null || true')) || null;
    const cpu = () => readCpu(shell(`cat /proc/uptime; cat /proc/${pid}/stat 2>/dev/null || true`));
    const pss = () => readPss(shell(`dumpsys meminfo ${pid}`));
    // An HWC display frame can be rotated and scaled. Keep only app-owned
    // surface names and numeric bounds for independent crop verification.
    const layers = {};
    const layer = diagnostics => runwayLayer(shell('dumpsys SurfaceFlinger --hwclayers'), tiles,
      shell('dumpsys SurfaceFlinger --list'), diagnostics);
    const surface = variant === 'release' ? layer(layers) : null;
    const before = pss();
    shell(`dumpsys gfxinfo ${applicationId} reset`);
    if (surface) shell(`dumpsys SurfaceFlinger --latency-clear '${surface.name}'`);
    const begin = cpu();
    const start = performance.now();
    for await (const { input, duration } of steps) {
      assert(['swipe', 'tap'].includes(input[0]) && input.slice(1).every(Number.isSafeInteger));
      foreground();
      const at = performance.now();
      shell(`input ${input.join(' ')}`);
      await sleep(Math.max(1, duration - (performance.now() - at)));
    }
    const wallMs = ms(performance.now() - start);
    const end = cpu();
    const window = begin && end ? { startNs: begin.seconds * 1e9, endNs: (end.seconds + 0.01) * 1e9 } : null;
    const latency = surface && window && presentationTimes(shell(`dumpsys SurfaceFlinger --latency '${surface.name}'`), window);
    const runway = latency && layer()?.name === surface.name ? { ...surface, ...latency } : null;
    const hwui = readFrames(shell(`dumpsys gfxinfo ${applicationId} framestats`));
    const after = pss();
    foreground();
    assert.equal(shell(`pidof -s ${applicationId}`), pid, 'KeyFlow process changed');
    const ticks = begin && end && end.start === begin.start && end.ticks >= begin.ticks ? end.ticks - begin.ticks : null;
    const cpuWindowMs = begin && end && end.seconds > begin.seconds ? ms(1000 * (end.seconds - begin.seconds)) : null;
    const oneCorePercent = ticks !== null && ticksPerSecond && cpuWindowMs ?
      ms(100 * (ticks / ticksPerSecond) / (cpuWindowMs / 1000)) : null;
    const measured = {
      quality, wallMs, cpuWindowMs, ticks, ticksPerSecond, oneCorePercent, hwui, runway,
      layerStudy: variant === 'release' ? {
        ...layers, window, expectedCrop: [tiles.right - tiles.left, tiles.bottom - tiles.top],
      } : undefined,
      runwayUnavailable: variant === 'release' && !runway ? !surface ? 'No unique KeyFlow runway SurfaceView crop' :
        !latency ? 'Insufficient actual-present fences' : 'Surface changed' : undefined,
      pssKiB: { before, after, delta: before && after ? after - before : null },
    };
    details.workloads.push(measured);
    save();
    console.log('KEYFLOW_RESULT ' + JSON.stringify({
      name: `Unrecorded workload: ${quality}`, category: 'Android UI',
      method: 'Same PID; /proc ticks, meminfo and reset HWUI; release runway separately via SurfaceFlinger when identifiable' +
        (variant === 'debug' ? '; includes UI receipt checks between sends' : ''), input: variant,
      expected: 'Collect scoped diagnostics, not a performance threshold',
      actual: measured, status: ticks !== null && hwui && before && after ? 'PASS' : 'NOT RUN',
    }));
    return data => {
      measured.study = data;
      save();
    };
  }
  return { still, record, profile, runtime };
}
