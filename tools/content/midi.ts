import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { parseMusicFile } from '../../src/music';
import {
  AcquireError, acquire, importLocal, loadApprovals, loadCandidates, loadRegistry, type Registry,
} from './midi/acquire';
import { compareMido, midoPython, runMido, type CrossCheckReport } from './midi/crosscheck';
import { DownloadError, validateMidiBytes } from './midi/download';
import { assertStagingDir, PolicyError } from './midi/policy';
import { processMidi } from './midi/process';
import { authorizedEntrySchema, discoverAuthorized } from './midi/sources/authorized';
import { DiscoveryError, type SourceContext } from './midi/sources/common';
import { searchCommons } from './midi/sources/commons';
import { discoverGithub } from './midi/sources/github';
import { discoverLocal } from './midi/sources/local';
import { discoverMutopiaLock, inspectMutopiaPage } from './midi/sources/mutopia';
import { listManifests, loadStaged, REPO_ROOT, StoreError, type StageResult } from './midi/store';
import { candidateListSchema, type Candidate } from './midi/types';

const USAGE = `KeyFlow MIDI source discovery and safe staging (host-side; see docs/MIDI_SOURCES.md)

  npx tsx tools/content/midi.ts discover [--source all|mutopia|authorized|commons|github|local]
      [--query TEXT] [--online] [--github ID] [--collection ID|CATEGORY] [--path FILE_OR_DIR]
      [--research-only] [--authorized FILE] [--limit N] [--json] [--save FILE]
  npx tsx tools/content/midi.ts inspect-mutopia ID [--json]
  npx tsx tools/content/midi.ts fetch CANDIDATE_ID [--candidates FILE] [--approvals FILE]
      [--authorized FILE] [--out DIR] [--retries N] [--timeout MS] [--json]
  npx tsx tools/content/midi.ts import FILE_OR_DIR [--research-only] [--out DIR] [--json]
  npx tsx tools/content/midi.ts crosscheck SHA256|FILE [--out DIR] [--python PATH] [--json]
  npx tsx tools/content/midi.ts list [--out DIR] [--json]

Discovery is offline (Mutopia lock, authorized entries, local files) unless --online is given.
Only a reviewed lock, an authorized entry or an explicit approval permits a download. Staged files
are never admitted or redistributable; admission stays with content/sources and the register.`;

export interface CliDeps {
  fetch?: typeof fetch;
  signal?: AbortSignal;
  stdout?: (line: string) => void;
  stderr?: (line: string) => void;
  root?: string;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  now?: () => Date;
  githubToken?: string;
}

const OPTIONS = {
  source: { type: 'string', default: 'all' },
  query: { type: 'string' },
  online: { type: 'boolean', default: false },
  github: { type: 'string' },
  collection: { type: 'string' },
  path: { type: 'string' },
  'research-only': { type: 'boolean', default: false },
  authorized: { type: 'string' },
  limit: { type: 'string' },
  json: { type: 'boolean', default: false },
  save: { type: 'string' },
  candidates: { type: 'string' },
  approvals: { type: 'string' },
  out: { type: 'string' },
  retries: { type: 'string' },
  timeout: { type: 'string' },
  python: { type: 'string' },
  help: { type: 'boolean', default: false },
} as const;

function count(value: string | undefined, name: string, fallback: number): number {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) throw new PolicyError(`--${name} must be a whole number.`);
  return n;
}

function describe(c: Candidate): string[] {
  const licence = c.licence.name ?? c.licence.spdx ?? 'no licence stated';
  return [
    `${c.id}${c.kind === 'collection' ? ' [collection]' : ''}`,
    `  title: ${c.title} | composer: ${c.composer ?? 'unknown'} | arranger: ${c.arranger ?? 'not stated'} | format: ${c.format}`,
    `  rights: ${c.rightsClass} | licence: ${licence} (${c.licence.status}, ${c.licence.scope}; ${c.licence.statedBy})` +
      `${c.licence.conditions.length ? ` | conditions: ${c.licence.conditions.join(', ')}` : ''}`,
    `  verification: ${c.verification.status} | download: ${c.authority.download ? 'authorized' : 'lead only'} (${c.authority.basis})`,
    `  source: ${c.sourceUrl ?? c.localPath ?? 'none'}`,
    `  download: ${c.downloadUrl ?? 'none'}`,
    ...c.verification.notes.map(n => `  note: ${n}`),
    ...(c.related?.length ? [`  related: ${c.related.join(', ')}`] : []),
  ];
}

function summarize(result: StageResult): string[] {
  const { manifest: m, status, paths } = result;
  return [
    `${status}: ${m.sha256} (${m.bytes} bytes, SMF format ${m.original.smf.format}, ${m.original.smf.tracks} tracks)`,
    `  original:  ${paths.original}`,
    `  processed: ${paths.processed} (${m.processed.noteCount} notes, ${m.processed.playableTrackCount} playable of ${m.processed.trackCount} tracks, sha256 ${m.processed.sha256})`,
    `  analysis:  ${paths.analysis} (difficulty ${m.processed.analysis.difficultyEstimate}, ${m.processed.analysis.difficultyBasis})`,
    `  manifest:  ${paths.manifest}`,
    `  sources:   ${m.sources.map(s => `${s.candidateId} [${s.verification.status}, ${s.rightsClass}]`).join('; ')}`,
    `  rights:    ${m.rights.effectiveClass} from ${m.rights.basis.join(', ')}` +
      `${m.rights.conditions.length ? ` | conditions: ${m.rights.conditions.join(', ')}` : ''}`,
    ...m.rights.conflicts.map(c => `  CONFLICT:  ${c}`),
    `  admission: ${m.admission.status}, redistribution ${m.admission.redistribution}`,
  ];
}

function authorizedEntries(registry: Registry, file: string | undefined): unknown[] {
  const extra = file ? JSON.parse(readFileSync(file, 'utf8')) as unknown : [];
  const entries = [...registry.authorized, ...(Array.isArray(extra) ? extra : [extra])];
  return entries.map(e => authorizedEntrySchema.parse(e));
}

export async function run(argv: string[], deps: CliDeps = {}): Promise<number> {
  const out = deps.stdout ?? ((line: string) => { process.stdout.write(`${line}\n`); });
  const err = deps.stderr ?? ((line: string) => { process.stderr.write(`${line}\n`); });
  const root = deps.root ?? REPO_ROOT;
  const [command, ...rest] = argv;
  if (command === 'help' || command === '--help' || command === '-h') {
    out(USAGE);
    return 0;
  }
  let parsed;
  try {
    parsed = parseArgs({ args: rest, allowPositionals: true, options: OPTIONS, strict: true });
  } catch (error) {
    err((error as Error).message);
    err(USAGE);
    return 1;
  }
  const { values, positionals } = parsed;
  if (!command || values.help) {
    out(USAGE);
    return command ? 0 : 1;
  }
  const outDir = resolve(values.out ?? join(root, '.keyflow-local', 'midi'));
  const ctx: SourceContext = {
    fetch: deps.fetch, signal: deps.signal, sleep: deps.sleep,
    githubToken: deps.githubToken ?? process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN,
    notice: message => err(`note: ${message}`),
  };

  try {
    switch (command) {
      case 'discover': {
        const registry = loadRegistry(root);
        const limit = count(values.limit, 'limit', 10);
        const wanted = values.source === 'all'
          ? ['mutopia', 'authorized', ...(values.online ? ['commons', 'github'] : []), ...(values.path ? ['local'] : [])]
          : [values.source];
        const candidates: Candidate[] = [];
        let failure: 'transient' | 'permanent' | null = null;
        for (const source of wanted) {
          try {
            if ((source === 'commons' || source === 'github') && !values.online) {
              throw new PolicyError(`${source} discovery is online; add --online.`);
            }
            switch (source) {
              case 'mutopia': candidates.push(...discoverMutopiaLock(values.query, root)); break;
              case 'authorized': candidates.push(...discoverAuthorized(authorizedEntries(registry, values.authorized), values.query)); break;
              case 'commons':
                if (!values.query) throw new PolicyError('Commons search needs --query.');
                candidates.push(...await searchCommons(values.query, ctx, limit));
                break;
              case 'github': {
                const sources = registry.github.filter(s => !values.github || s.id === values.github);
                if (!sources.length) throw new PolicyError(`No pinned GitHub source ${values.github}.`);
                for (const src of sources) {
                  candidates.push(...await discoverGithub(src, ctx, { query: values.query, limit, collection: values.collection, root }));
                }
                break;
              }
              case 'local':
                if (!values.path) throw new PolicyError('Local discovery needs --path.');
                candidates.push(...discoverLocal(values.path, { researchOnly: values['research-only'], query: values.query }));
                break;
              default: throw new PolicyError(`Unknown source ${source}.`);
            }
          } catch (error) {
            const transient = error instanceof DiscoveryError && error.transient;
            failure = failure === 'permanent' || !transient ? 'permanent' : 'transient';
            err(`${source}: ${transient ? 'transient discovery: ' : ''}${(error as Error).message}`);
          }
        }
        const list = candidateListSchema.parse({
          schemaVersion: 1, generatedAt: (deps.now ?? (() => new Date()))().toISOString(), candidates,
        });
        if (values.save) {
          const target = resolve(values.save);
          assertStagingDir(dirname(target), root);
          mkdirSync(dirname(target), { recursive: true });
          writeFileSync(target, `${JSON.stringify(list, null, 2)}\n`);
          err(`Saved ${candidates.length} candidates to ${target}`);
        }
        if (values.json) out(JSON.stringify(list, null, 2));
        else {
          for (const c of candidates) out(describe(c).join('\n'));
          out(`${candidates.length} candidate(s); ${candidates.filter(c => c.authority.download).length} with download authority.`);
        }
        // Other sources still report; the exit code says whether a failed source is worth retrying.
        return failure === 'permanent' ? 2 : failure === 'transient' ? 3 : 0;
      }

      case 'inspect-mutopia': {
        const id = Number(positionals[0]);
        const result = await inspectMutopiaPage(id, ctx, root);
        if (values.json) out(JSON.stringify(result, null, 2));
        else {
          out(describe(result.candidate).join('\n'));
          out(result.locked ? `Already locked as ${result.locked.related?.join(', ')}; fetch ${result.locked.id}.`
            : 'Not in content/sources/mutopia-lock.json. After review, add this pick and run node tools/content/fetch-mutopia.mjs:');
          if (!result.locked && result.pick) out(JSON.stringify(result.pick, null, 2));
        }
        return 0;
      }

      case 'fetch': {
        const candidateId = positionals[0];
        if (!candidateId) throw new PolicyError('fetch needs a candidate id.');
        const registry = loadRegistry(root);
        let candidate: Candidate | undefined;
        if (candidateId.startsWith('mutopia:')) {
          candidate = discoverMutopiaLock(undefined, root).find(c => c.id === candidateId);
          if (!candidate) throw new AcquireError('no-approval', `${candidateId} is not a reviewed pick; use inspect-mutopia and fetch-mutopia.`);
        } else if (candidateId.startsWith('authorized:')) {
          candidate = discoverAuthorized(authorizedEntries(registry, values.authorized)).find(c => c.id === candidateId);
        } else if (values.candidates) {
          candidate = loadCandidates(values.candidates).find(c => c.id === candidateId);
        }
        if (!candidate) throw new AcquireError('invalid-input', `Unknown candidate ${candidateId}; save discovery with --save and pass --candidates.`);
        const result = await acquire(candidate, {
          registry, outDir, root, approvals: values.approvals ? loadApprovals(values.approvals) : [],
          fetch: deps.fetch, signal: deps.signal, sleep: deps.sleep, now: deps.now,
          retries: count(values.retries, 'retries', 3), timeoutMs: count(values.timeout, 'timeout', 30_000),
          onEvent: e => err(`${e.type} #${e.attempt} ${e.url}${e.detail ? ` (${e.detail})` : ''}${e.delayMs !== undefined ? ` in ${e.delayMs} ms` : ''}`),
        });
        if (values.json) out(JSON.stringify({ status: result.status, manifest: result.manifest, paths: result.paths }, null, 2));
        else out([...summarize(result), `  integrity: ${result.download.matched.join(', ')} matched after ${result.download.attempts} attempt(s)`].join('\n'));
        return 0;
      }

      case 'import': {
        const target = positionals[0];
        if (!target) throw new PolicyError('import needs a file or directory.');
        let failures = 0;
        const results = [];
        for (const candidate of discoverLocal(target, { researchOnly: values['research-only'], query: values.query })) {
          try {
            const result = importLocal(candidate, { outDir, root, now: deps.now });
            results.push(result);
            if (!values.json) out(summarize(result).join('\n'));
          } catch (error) {
            failures++;
            err(`${candidate.localPath}: ${(error as Error).message}`);
          }
        }
        if (values.json) out(JSON.stringify(results.map(r => ({ status: r.status, manifest: r.manifest, paths: r.paths })), null, 2));
        return failures ? 2 : 0;
      }

      case 'crosscheck': {
        const target = positionals[0];
        if (!target) throw new PolicyError('crosscheck needs a staged SHA-256 or a MIDI file.');
        const python = midoPython(values.python, root);
        let report: CrossCheckReport;
        if (/^[0-9a-f]{64}$/.test(target)) {
          // The staged Song is what review sees, so it is the one compared; it must still match the
          // manifest, and re-parsing the original must reproduce it.
          const staged = loadStaged(outDir, target, root);
          const first = staged.manifest.sources[0];
          const processed = processMidi(staged.original, target, { fileName: first.fileName, title: first.title, composer: first.composer });
          report = compareMido(staged.song, runMido(staged.paths.original, python));
          report.checks.unshift({
            name: 'processed.reproducible', ok: processed.sha256 === staged.manifest.processed.sha256,
            detail: `Current parser output ${processed.sha256} / staged ${staged.manifest.processed.sha256}`,
          }, {
            name: 'staged.integrity', ok: true,
            detail: 'Original, processed Song and analysis match the manifest hashes and paths',
          });
          report.ok = report.checks.every(c => c.ok);
          const reports = join(staged.paths.dir, 'crosscheck');
          mkdirSync(reports, { recursive: true });
          assertStagingDir(reports, root);
          writeFileSync(join(reports, `${target}.report.json`), `${JSON.stringify(report, null, 2)}\n`);
        } else {
          const path = resolve(target);
          const bytes = readFileSync(path);
          validateMidiBytes(bytes);
          const song = parseMusicFile({ id: 'crosscheck', name: basename(path), bytes });
          report = compareMido(song, runMido(path, python));
        }
        if (values.json) out(JSON.stringify(report, null, 2));
        else {
          for (const c of report.checks) out(`${c.ok ? 'ok  ' : 'FAIL'} ${c.name}: ${c.detail}`);
          out(`${report.ok ? 'MATCH' : 'MISMATCH'} ${report.sha256}: KeyFlow ${report.counts.keyflowNotes} notes, Mido ${report.counts.midoNotes} notes, ${report.counts.tracks} tracks.`);
        }
        return report.ok ? 0 : 2;
      }

      case 'list': {
        const manifests = listManifests(outDir, root);
        if (values.json) out(JSON.stringify(manifests, null, 2));
        else {
          for (const m of manifests) {
            out(`${m.sha256} ${m.processed.title} | ${m.rights.effectiveClass}${m.rights.conflict ? ' (conflict)' : ''} | ${m.sources.length} source(s) | ${m.admission.status}`);
          }
          out(`${manifests.length} staged file(s) in ${outDir}`);
        }
        return 0;
      }

      default:
        err(`Unknown command ${command}.`);
        err(USAGE);
        return 1;
    }
  } catch (error) {
    if (error instanceof DownloadError) {
      err(`${error.kind} ${error.code}: ${error.message} (${error.attempts} attempt(s))`);
      return error.kind === 'cancelled' ? 130 : error.kind === 'transient' ? 3 : 2;
    }
    if (error instanceof DiscoveryError) {
      err(`${error.transient ? 'transient' : 'permanent'} discovery: ${error.message}`);
      return error.transient ? 3 : 2;
    }
    err(error instanceof AcquireError || error instanceof StoreError ? `${error.code}: ${error.message}` : (error as Error).message);
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const controller = new AbortController();
  process.once('SIGINT', () => controller.abort(new Error('Interrupted')));
  run(process.argv.slice(2), { signal: controller.signal }).then(code => { process.exitCode = code; });
}
