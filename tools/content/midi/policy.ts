import { lstatSync, realpathSync, type Stats } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

// Every download URL and every redirect hop must match an approved rule. Rules come from the
// adapter of a reviewed source; an approval adds an exact URL, never a wildcard.
export type UrlRule =
  | { kind: 'prefix'; prefix: string }
  | { kind: 'exact'; url: string }
  | { kind: 'github-raw'; owner: string; repo: string; commit: string };

export class PolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PolicyError';
  }
}

const COMMIT = /^[0-9a-f]{40}$/;

// URL parsing silently resolves "..", so inspect the text exactly as it was supplied.
function checkRawPath(input: string) {
  const path = input.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i, '').split(/[?#]/)[0];
  if (/[\\\0]/.test(path) || /%(2e|2f|5c|00)/i.test(path)) {
    throw new PolicyError('Encoded dots, separators or backslashes are not allowed in download paths.');
  }
  if (path.split('/').some(segment => segment === '.' || segment === '..')) {
    throw new PolicyError('Path traversal is not allowed in download URLs.');
  }
  try {
    decodeURIComponent(path);
  } catch {
    throw new PolicyError('The download path is not valid percent-encoding.');
  }
}

function matches(rule: UrlRule, url: URL): boolean {
  switch (rule.kind) {
    case 'prefix': {
      const prefix = new URL(rule.prefix);
      if (prefix.protocol !== 'https:' || !prefix.pathname.endsWith('/')) throw new PolicyError(`Invalid prefix rule ${rule.prefix}`);
      return !url.search && `${url.origin}${url.pathname}`.startsWith(`${prefix.origin}${prefix.pathname}`);
    }
    case 'exact':
      return url.href === new URL(rule.url).href;
    case 'github-raw': {
      if (!COMMIT.test(rule.commit)) throw new PolicyError(`GitHub sources must be pinned to a 40-character commit, not "${rule.commit}".`);
      const [owner, repo, ref, ...path] = url.pathname.split('/').slice(1);
      return url.hostname === 'raw.githubusercontent.com' && !url.search && path.length > 0 &&
        owner?.toLowerCase() === rule.owner.toLowerCase() && repo?.toLowerCase() === rule.repo.toLowerCase() &&
        ref === rule.commit;
    }
  }
}

export function checkDownloadUrl(input: string, rules: readonly UrlRule[]): URL {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new PolicyError(`Not a valid URL: ${input}`);
  }
  if (url.protocol !== 'https:') throw new PolicyError(`Only HTTPS downloads are allowed: ${input}`);
  if (url.username || url.password) throw new PolicyError('Credentials in download URLs are not allowed.');
  if (url.port && url.port !== '443') throw new PolicyError('Non-standard ports are not allowed.');
  if (url.hash) throw new PolicyError('Fragments (for example ZIP members) cannot be downloaded directly.');
  checkRawPath(input);
  if (!/\.midi?$/i.test(url.pathname)) throw new PolicyError(`Only .mid or .midi files can be downloaded: ${input}`);
  if (!rules.some(rule => matches(rule, url))) {
    throw new PolicyError(`The URL is not covered by an approved source rule: ${url.href}`);
  }
  return url;
}

// Repository paths read from third-party indexes, before they become URLs.
export function safeRelativePath(path: string): string {
  if (!path || path.length > 1024 || /[\\\0:%]/.test(path) || path.startsWith('/') ||
    path.split('/').some(segment => !segment || segment === '.' || segment === '..')) {
    throw new PolicyError(`Unsafe repository path: ${JSON.stringify(path)}`);
  }
  return path;
}

export function githubRawUrl(owner: string, repo: string, commit: string, path: string): string {
  if (!COMMIT.test(commit)) throw new PolicyError(`GitHub sources must be pinned to a 40-character commit, not "${commit}".`);
  if (![owner, repo].every(part => /^[A-Za-z0-9_.-]+$/.test(part) && part !== '.' && part !== '..')) {
    throw new PolicyError(`Invalid GitHub repository ${owner}/${repo}.`);
  }
  const encoded = safeRelativePath(path).split('/').map(encodeURIComponent).join('/');
  return `https://raw.githubusercontent.com/${owner}/${repo}/${commit}/${encoded}`;
}

// Filesystem errors other than an expected missing path are real failures and are reported.
export function statIfExists(path: string): Stats | null {
  try {
    return lstatSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

// Where a path really leads, following links and junctions in every existing ancestor.
export function realLocation(path: string): string {
  const missing: string[] = [];
  let current = resolve(path);
  while (!statIfExists(current)) {
    const parent = dirname(current);
    if (parent === current) break;
    missing.unshift(basename(current));
    current = parent;
  }
  return join(realpathSync.native(current), ...missing);
}

function contains(base: string, path: string): boolean {
  const rel = relative(base, path);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

function stagingProblem(root: string, path: string): boolean {
  if (!contains(root, path)) return false;
  const rel = relative(root, path);
  return !(rel === '.keyflow-local' || rel.startsWith(`.keyflow-local${sep}`));
}

// New acquisitions are staged outside tracked content: in the ignored .keyflow-local/ area of
// the repository, or anywhere outside the repository (for example a temporary test directory).
// Both the written path and its real location are checked, so a link or junction (for example
// .keyflow-local pointing at content/) cannot redirect writes into tracked files.
export function assertStagingDir(dir: string, root: string): string {
  const out = resolve(dir);
  if (stagingProblem(resolve(root), out)) {
    throw new PolicyError(`Stage MIDI only under .keyflow-local/ or outside the repository, not ${out}.`);
  }
  if (statIfExists(out)?.isSymbolicLink()) throw new PolicyError(`The staging directory must not be a link: ${out}`);
  const real = realLocation(out);
  if (stagingProblem(realLocation(root), real)) {
    throw new PolicyError(`${out} resolves to ${real}, inside the repository but outside .keyflow-local/.`);
  }
  return out;
}
