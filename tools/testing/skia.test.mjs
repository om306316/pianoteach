import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

// Load the same native entry Metro uses, not Skia's static headless container.
// Keep the visitor and recorder bindings real; stand in for the two runtimes and JSI.
function nativeCanvas(api, reanimated, scheduleOnUI) {
  const root = dirname(createRequire(import.meta.url).resolve('@shopify/react-native-skia/package.json'));
  const require = createRequire(join(root, 'lib', 'commonjs', 'sksg', 'Container.native.js'));
  const source = readFileSync(join(root, 'src', 'sksg', 'Container.native.ts'), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  runInNewContext(outputText, {
    exports, SkiaViewApi: api,
    require(name) {
      if (name === '../external/reanimated/ReanimatedProxy') return { __esModule: true, default: reanimated };
      if (name === '../external/reanimated/renderHelpers') return { HAS_REANIMATED_4: true };
      if (name === 'react-native-worklets') return { scheduleOnUI };
      if (name === '../skia/NativeSetup' || name === '../views/api') return {};
      return require(name);
    },
  });
  return exports.createContainer;
}

test('the first native frame of a new score recording uses the live pose, never its traversal snapshot', () => {
  const tasks = [], shown = [], retired = [];
  const schedule = fn => tasks.push(fn);
  const flush = () => { while (tasks.length) tasks.shift()(); };
  let current, mapper, serial = 0;
  const create = nativeCanvas({
    setJsiProperty(view, name, recording) {
      current = recording;
      shown.push(current.y);
    },
    applyUpdates(view, id, values) {
      if (current.id !== id) return;
      current.applyUpdates(values);
      shown.push(current.y);
    },
  }, {
    startMapper(fn) { schedule(() => { mapper = fn; fn(); }); return serial; },
    stopMapper() { schedule(() => { mapper = undefined; }); },
  }, schedule);
  const scene = create({
    Recorder: () => ({
      id: ++serial, getId() { return this.id; },
      saveGroup() {}, restoreGroup() {}, restoreCTM() {},
      saveCTM({ transform }) { this.y = transform.value; },
      applyUpdates([transform]) { if (transform) this.y = transform.value; },
      dispose() { retired.push(this.id); },
    }),
  }, 1);
  const shift = { _isReanimatedSharedValue: true, value: 48 };
  const track = { type: 'skGroup', props: { transform: shift }, children: [] };
  scene.root = [track];
  scene.redraw();
  flush();
  const oldMapper = mapper;
  // The old mapper is still drawing while JS walks the new cue and commits.
  scene.root = [track, { type: 'skGroup', children: [], get props() {
    if (shift.value === 48) { shift.value = 89; oldMapper(); }
    return {};
  } }];
  scene.redraw();
  shift.value = 98;
  flush();
  oldMapper();
  scene.redraw(); // The second redraw from SkiaSGRoot.render sees the same child set.
  flush();
  assert.ok(shown.includes(89));
  assert.deepEqual(shown, [...shown].sort((a, b) => a - b));
  assert.equal(shown.at(-1), 98);
  assert.deepEqual(retired, [1, 2]);

  // A paused, static replacement must not overtake a queued animated commit.
  scene.root = [track];
  scene.redraw();
  scene.root = [];
  scene.redraw();
  flush();
  assert.equal(current.id, 4);
  assert.equal(mapper, undefined);
  assert.deepEqual(retired, [1, 2, 3, 4]);
  scene.unmount();
  flush();
  assert.equal(mapper, undefined);
});
