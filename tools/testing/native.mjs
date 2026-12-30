import { spawnSync } from 'node:child_process';
import { existsSync, globSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..', '..');
const cache = join(homedir(), '.keyflow');
const windows = process.platform === 'win32';
const pathDirs = (process.env.PATH ?? '').split(delimiter).filter(Boolean);
const javaName = windows ? 'java.exe' : 'java';
const java = [
  process.env.JAVA_HOME && join(process.env.JAVA_HOME, 'bin'),
  join(cache, 'jdk', 'bin'), ...pathDirs,
].filter(Boolean).map(dir => join(dir, javaName)).find(path => existsSync(path));
const launcher = pathDirs.map(dir => join(dir, windows ? 'kotlinc.bat' : 'kotlinc')).find(path => existsSync(path));
const kotlin = [
  process.env.KOTLIN_HOME, join(cache, 'kotlinc'), launcher && dirname(dirname(realpathSync(launcher))),
].find(dir => dir && existsSync(join(dir, 'lib', 'kotlin-compiler.jar')));
const jar = join(root, 'test-results', 'native', 'keyflow-tests.jar');
const audio = join(root, 'modules', 'keyflow-audio');

function run(args, input) {
  if (!java) throw new Error('Install Java 21 or set JAVA_HOME.');
  const result = spawnSync(java, ['-Dfile.encoding=UTF-8', ...args], {
    cwd: root, input, encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.status !== 0) {
    if (result.stdout) process.stdout.write(result.stdout);
    throw new Error(`Java exited with ${result.signal ?? result.status}.`);
  }
  return result.stdout;
}

export function hostClass(name, input = '') {
  return run(['-cp', jar, `expo.modules.keyflowaudio.test.${name}Kt`], input);
}

function main(action) {
  if (action === 'midi' || action === 'pcm' || action === 'score') {
    const pipes = { midi: 'MidiPipe', pcm: 'PcmPipe', score: 'ScorePipe' };
    process.stdout.write(hostClass(pipes[action], readFileSync(0, 'utf8')));
    return;
  }
  if (action === 'acoustic') {
    process.stdout.write(run(['-cp', jar, 'expo.modules.keyflowaudio.test.AcousticPianoTest']));
    return;
  }
  if (!['build', 'all'].includes(action)) throw new Error('Usage: node tools/testing/native.mjs [build|all|midi|pcm|score|acoustic]');
  if (!java || !kotlin) {
    console.log('KEYFLOW_RESULT ' + JSON.stringify({
      name: 'Kotlin host tests', category: 'Native host', status: 'SKIP',
      method: 'Run the host Kotlin compiler', input: 'Production Kotlin and host adapters',
      expected: 'JDK and Kotlin CLI available', actual: `Missing ${!java ? 'Java (JAVA_HOME)' : 'Kotlin compiler (KOTLIN_HOME)'}.`,
    }));
    process.exitCode = 2;
    return;
  }
  const sources = globSync([
    'android/src/main/java/expo/modules/keyflowaudio/core/*.kt',
    'android/src/debug/java/expo/modules/keyflowaudio/core/*.kt', 'test/*.kt',
  ], { cwd: audio }).sort().map(path => join(audio, path));
  mkdirSync(dirname(jar), { recursive: true });
  // Invoke the compiler without a shell, including on Windows where kotlinc is a batch file.
  process.stdout.write(run([
    `-Dkotlin.home=${kotlin}`, '-cp', join(kotlin, 'lib', 'kotlin-compiler.jar'),
    'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler', '-version', '-Werror', ...sources, '-include-runtime', '-d', jar,
  ]));
  if (action === 'all') process.stdout.write(hostClass('AudioHostTest'));
}

if (import.meta.main) main(process.argv[2] ?? 'all');
